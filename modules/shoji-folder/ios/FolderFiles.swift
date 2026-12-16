// File work of the Shoji folder module (r13-sic1, architecture „iCloud-Ordner“ layer 1): deadline lanes, folder roots, path
// checks, the state check before any coordination and the coordinated access. Nothing here runs on the main thread.
// Apple: Q1 „Providing access to directories“, Q2 UIDocumentPickerViewController („Always use file coordinators“), Q3
// FileManager.startDownloadingUbiquitousItem(at:), Q4 NSFileVersion.unresolvedConflictVersionsOfItem(at:). „From knowledge“ =
// in neither Q1–Q4 nor the installed Expo sources; the probe build P1 compiles it, the device probe checks it.

import ExpoModulesCore
import Foundation

/** Every call ends within this many seconds of the call (P-SIC1-4). */
let limitSeconds = 10.0

/** An error with a fixed code (P-SIC1-1): waiting, denied, notFound, timeout, notInICloud, conflict, invalidPath, io, busy. */
func folderError(_ code: String, _ message: String) -> Exception {
  return Exception(name: code, description: message, code: code)
}

/** Any error as a coded one: ours as it is, a Cocoa error by its code. */
func classify(_ error: Error) -> Exception {
  if let own = error as? Exception { return own }
  let e = error as NSError
  if e.domain == NSCocoaErrorDomain {
    switch e.code {
    case CocoaError.Code.userCancelled.rawValue:
      return folderError("timeout", "cancelled after \(Int(limitSeconds)) s")
    case CocoaError.Code.fileNoSuchFile.rawValue, CocoaError.Code.fileReadNoSuchFile.rawValue:
      return folderError("notFound", e.localizedDescription)
    case CocoaError.Code.fileReadNoPermission.rawValue, CocoaError.Code.fileWriteNoPermission.rawValue:
      return folderError("denied", e.localizedDescription)
    default:
      break
    }
  }
  return folderError("io", "\(e.domain) \(e.code): \(e.localizedDescription)")
}

/** Settles a promise once: the work's answer or the deadline, whichever comes first. */
final class Once {
  private let lock = NSLock()
  private var settled = false

  var done: Bool {
    lock.lock(); defer { lock.unlock() }
    return settled
  }

  func claim() -> Bool {
    lock.lock(); defer { lock.unlock() }
    if settled { return false }
    settled = true
    return true
  }
}

/**
 R13-SIC1-B6: whether a call has already answered „timeout“. A write or delete whose coordinated access comes through only after
 its deadline (cancel() without effect, or a block still running on a queue the lane has renewed) must not change the folder any
 more – the caller has moved on and may have written a newer state („always“ mode). Checked in the accessor, right before the
 change; what is left is the gap between that check and the write itself.
 */
final class Expiry {
  private let once: Once

  init(_ once: Once) {
    self.once = once
  }

  func check() throws {
    if once.done { throw folderError("timeout", "no answer within \(Int(limitSeconds)) s, nothing changed") }
  }
}

/**
 A serial queue whose every call ends within `limitSeconds` of the call, counted from the call, not from its start in the queue.
 Built as if NSFileCoordinator.cancel() did not end a hanging coordinated access (P-SIC1-4): the deadline runs on its own timer;
 when it fires first, the coordinator is cancelled, the answer is „timeout“, the late result is dropped, and every later call gets
 a fresh queue (the old one may stay blocked). A call that ran out while still waiting is never run; one that changes the folder
 checks its Expiry before the change (runGuarded, R13-SIC1-B6).
 */
final class Lane {
  private let label: String
  private let lock = NSLock()
  private var queue: DispatchQueue
  private var generation = 0

  init(_ label: String) {
    self.label = label
    self.queue = DispatchQueue(label: label, qos: .userInitiated)
  }

  func run(_ promise: Promise, _ work: @escaping (NSFileCoordinator) throws -> Any?) {
    runGuarded(promise) { coordinator, _ in try work(coordinator) }
  }

  /** As run(), with the call's Expiry for work that writes or deletes. */
  func runGuarded(_ promise: Promise, _ work: @escaping (NSFileCoordinator, Expiry) throws -> Any?) {
    let coordinator = NSFileCoordinator(filePresenter: nil)
    let once = Once()
    let expiry = Expiry(once)
    lock.lock()
    let current = queue
    let started = generation
    lock.unlock()
    DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + limitSeconds) { [weak self] in
      guard once.claim() else { return }
      coordinator.cancel()
      self?.renew(after: started)
      promise.reject(folderError("timeout", "no answer within \(Int(limitSeconds)) s"))
    }
    current.async {
      guard !once.done else { return }
      do {
        let value = try work(coordinator, expiry)
        if once.claim() { promise.resolve(value) }
      } catch {
        let coded = classify(error)
        if once.claim() { promise.reject(coded) }
      }
    }
  }

  private func renew(after started: Int) {
    lock.lock(); defer { lock.unlock() }
    guard generation == started else { return }
    generation += 1
    queue = DispatchQueue(label: "\(label).\(generation)", qos: .userInitiated)
  }
}

/** A picked folder; `scoped` = startAccessingSecurityScopedResource() said yes and needs its stop (as FileSystemScopedAccess). */
struct Root {
  let url: URL
  let scoped: Bool
}

/** The folders in use by handle („sync“ = the remembered one; others from a pick without remembering, P-SIC1-5). */
final class Roots {
  private let lock = NSLock()
  private var roots: [String: Root] = [:]

  func get(_ handle: String) -> Root? {
    lock.lock(); defer { lock.unlock() }
    return roots[handle]
  }

  /** Sets or (nil) drops a handle; the access of the folder it held ends (Q1: stop after use). */
  func set(_ handle: String, _ root: Root?) {
    lock.lock()
    let old = roots[handle]
    roots[handle] = root
    lock.unlock()
    if let old, old.scoped { old.url.stopAccessingSecurityScopedResource() }
  }

  func clear() {
    lock.lock()
    let all = Array(roots.values)
    roots = [:]
    lock.unlock()
    for root in all where root.scoped { root.url.stopAccessingSecurityScopedResource() }
  }
}

/** The URL without cached resource values (URL caches them per instance). */
func fresh(_ url: URL) -> URL {
  var copy = url
  copy.removeAllCachedResourceValues()
  return copy
}

/** iCloud's placeholder „.<name>.icloud“ of a file not downloaded (from knowledge; newer systems may keep the plain name). */
func placeholderURL(_ url: URL) -> URL {
  return url.deletingLastPathComponent().appendingPathComponent(".\(url.lastPathComponent).icloud")
}

/** The name a placeholder entry stands for; nil for any other name. */
func placeholderName(_ raw: String) -> String? {
  guard raw.hasPrefix("."), raw.hasSuffix(".icloud"), raw.count > 8 else { return nil }
  return String(raw.dropFirst().dropLast(7))
}

/** Is `url` – or, where it does not exist yet, its nearest existing parent – inside `root` with symlinks resolved (G2)? */
func inside(_ url: URL, _ root: URL) -> Bool {
  let top = root.standardizedFileURL.path
  var probe = url
  while probe.standardizedFileURL.path != top, !FileManager.default.fileExists(atPath: probe.path) {
    probe.deleteLastPathComponent()
  }
  let base = root.resolvingSymlinksInPath().standardizedFileURL.path
  let real = probe.resolvingSymlinksInPath().standardizedFileURL.path
  return real == base || real.hasPrefix(base + "/")
}

enum Presence {
  case missing, directory, notLoaded, loaded
}

/**
 The state of `url` from its resource values, without coordination (architecture: check before coordinating). A file in iCloud
 whose download status is not „current“, or only its placeholder, is not loaded – it is never read coordinated.
 */
func presence(_ url: URL) -> Presence {
  var isDirectory: ObjCBool = false
  if FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) {
    if isDirectory.boolValue { return .directory }
    let values = try? fresh(url).resourceValues(forKeys: [.isUbiquitousItemKey, .ubiquitousItemDownloadingStatusKey])
    if values?.isUbiquitousItem == true, let status = values?.ubiquitousItemDownloadingStatus, status != .current { return .notLoaded }
    return .loaded
  }
  return FileManager.default.fileExists(atPath: placeholderURL(url).path) ? .notLoaded : .missing
}

/** Content on this device, else „waiting“ (download started), „notFound“ or „invalidPath“ – before any coordination (G5). */
func requireLoaded(_ url: URL, _ path: String) throws {
  switch presence(url) {
  case .loaded:
    return
  case .missing:
    throw folderError("notFound", "\(path) is not there")
  case .directory:
    throw folderError("invalidPath", "\(path) is a folder")
  case .notLoaded:
    startDownload(url)
    throw folderError("waiting", "\(path) is not on this device yet")
  }
}

/** Asks iCloud to fetch the file (Q3); for an old-style placeholder its own URL too (from knowledge). Never waits. */
func startDownload(_ url: URL) {
  do {
    try FileManager.default.startDownloadingUbiquitousItem(at: url)
  } catch {
    try? FileManager.default.startDownloadingUbiquitousItem(at: placeholderURL(url))
  }
}

/** Version of a file: modification time (µs) and size, plus iOS' generation identifier where it is a plain value (P-SIC1-2, from knowledge). */
func versionOf(_ url: URL) -> String {
  let values = try? fresh(url).resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey, .generationIdentifierKey])
  let micros = Int64(((values?.contentModificationDate?.timeIntervalSince1970) ?? 0) * 1_000_000)
  let tag = "\(micros)-\(values?.fileSize ?? -1)"
  guard let generation = values?.allValues[.generationIdentifierKey] else { return tag }
  switch generation {
  case let data as Data: return tag + "-" + data.base64EncodedString()
  case let text as String: return tag + "-" + text
  case let number as NSNumber: return tag + "-" + number.stringValue
  default: return tag // an opaque object: its description may not be stable, so time and size alone
  }
}

/** Reads coordinated (Q1, Q2); errors come back coded. `body` is escaping only so the accessor may capture it either way. */
func coordinatedRead(_ coordinator: NSFileCoordinator, _ url: URL, _ options: NSFileCoordinator.ReadingOptions, _ body: @escaping (URL) throws -> Any?) throws -> Any? {
  var failure: NSError?
  var outcome: Result<Any?, Error> = .success(nil)
  coordinator.coordinate(readingItemAt: url, options: options, error: &failure) { at in outcome = Result { try body(at) } }
  if let failure { throw classify(failure) }
  return try outcome.mapError(classify).get()
}

/** Writes coordinated; errors come back coded. */
func coordinatedWrite(_ coordinator: NSFileCoordinator, _ url: URL, _ options: NSFileCoordinator.WritingOptions, _ body: @escaping (URL) throws -> Any?) throws -> Any? {
  var failure: NSError?
  var outcome: Result<Any?, Error> = .success(nil)
  coordinator.coordinate(writingItemAt: url, options: options, error: &failure) { at in outcome = Result { try body(at) } }
  if let failure { throw classify(failure) }
  return try outcome.mapError(classify).get()
}

let listKeys: Set<URLResourceKey> = [
  .isDirectoryKey, .fileSizeKey, .contentModificationDateKey, .isUbiquitousItemKey, .ubiquitousItemDownloadingStatusKey,
  .ubiquitousItemIsDownloadingKey, .ubiquitousItemIsUploadedKey, .ubiquitousItemIsUploadingKey, .ubiquitousItemUploadingErrorKey,
  .ubiquitousItemHasUnresolvedConflictsKey,
]

/** Upload state and, for an error, its kind; „unknown“ when iOS gives no values (then never „aktuell“, architecture). */
func uploadState(_ values: URLResourceValues?) -> (String, String?) {
  guard values?.isUbiquitousItem == true else { return ("unknown", nil) }
  if let error = values?.ubiquitousItemUploadingError {
    switch error.code {
    case CocoaError.Code.ubiquitousFileNotUploadedDueToQuota.rawValue: return ("error", "quota")
    case CocoaError.Code.ubiquitousFileUbiquityServerNotAvailable.rawValue: return ("error", "server")
    case CocoaError.Code.ubiquitousFileUnavailable.rawValue: return ("error", "unavailable")
    default: return ("error", "other")
    }
  }
  if values?.ubiquitousItemIsUploaded == true { return ("uploaded", nil) }
  if values?.ubiquitousItemIsUploading == true || values?.ubiquitousItemIsUploaded == false { return ("uploading", nil) } // or queued
  return ("unknown", nil)
}

/** One entry of a listing: metadata only (state, conflicts, upload), never content. */
func entry(_ item: URL) -> [String: Any] {
  let values = try? item.resourceValues(forKeys: listKeys)
  let ubiquitous = values?.isUbiquitousItem ?? false
  let status = values?.ubiquitousItemDownloadingStatus
  let loaded = !ubiquitous || status == nil || status == .current
  let conflicts = values?.ubiquitousItemHasUnresolvedConflicts == true ? (NSFileVersion.unresolvedConflictVersionsOfItem(at: item)?.count ?? 1) : 0
  let (upload, problem) = uploadState(values)
  var out: [String: Any] = [
    "name": item.lastPathComponent, "dir": values?.isDirectory ?? false, "size": values?.fileSize ?? 0,
    "modified": (values?.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1000, "version": loaded ? versionOf(item) : "",
    "state": loaded ? "local" : (values?.ubiquitousItemIsDownloading == true ? "loading" : "cloud"),
    "ubiquitous": ubiquitous, "conflicts": conflicts, "upload": upload,
  ]
  if let problem { out["uploadError"] = problem }
  return out
}

/** An old-style placeholder „.<name>.icloud“, listed under the name it stands for: in iCloud, content not here. */
func placeholderEntry(_ name: String) -> [String: Any] {
  return ["name": name, "dir": false, "size": 0, "modified": 0, "version": "", "state": "cloud", "ubiquitous": true, "conflicts": 0, "upload": "uploaded"]
}

/** Id of a conflict version for JS: its modification time in µs (Q4 names no stable id). */
func conflictId(_ version: NSFileVersion) -> String {
  return "\(Int64((version.modificationDate?.timeIntervalSince1970 ?? 0) * 1_000_000))"
}
