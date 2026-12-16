// Shoji folder module (r13-sic1): the sync folder the person picks in the Files app (iCloud Drive or on this device), kept across
// restarts by a bookmark, read and written with file coordination – no CloudKit, no own iCloud container, no entitlement (ICL-21,
// ICL-22). Contract and error codes: FolderPort in src/core/sync/folderStore.ts; JS side: modules/shoji-folder/index.ts. Patterns
// from the installed Expo sources: expo-document-picker (DocumentPickingDelegate, currentViewController, iPad popover,
// .runOnQueue(.main)), expo-file-system (createDirectoryPicker: [UTType.folder], asCopy false; FileSystemScopedAccess),
// expo-dev-launcher (Application Support, isExcludedFromBackup), expo-keep-awake (UIApplication on the main queue).
// Queues: reads (list, read, prefetch, versions) and writes (write, remove, resolve) on two serial lanes, bookmarks and the marker
// on a third; a write never waits behind a read, the background grace hangs on none (FolderFiles.swift, Lane).

import ExpoModulesCore
import Foundation
import UIKit
import UniformTypeIdentifiers

private let syncHandle = "sync"
private let bookmarkName = "shoji-folder.bookmark"

public final class ShojiFolderModule: Module {
  private let reads = Lane("shoji.folder.read")
  private let writes = Lane("shoji.folder.write")
  private let access = Lane("shoji.folder.access")
  private let roots = Roots()
  private var picking: (promise: Promise, remember: Bool, delegate: FolderPickingDelegate)?
  private var graceTask: UIBackgroundTaskIdentifier = .invalid

  public func definition() -> ModuleDefinition {
    Name("ShojiFolder")

    OnDestroy {
      self.roots.clear()
    }

    // Q1, Q2: the folder picker „open“ (not a copy), from any Files provider, iCloud Drive included.
    AsyncFunction("pickFolder") { (remember: Bool, promise: Promise) -> Void in
      guard self.picking == nil else { throw folderError("busy", "a folder picker is open already") }
      guard let current = self.appContext?.utilities?.currentViewController() else { throw folderError("io", "no view controller for the picker") }
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: [UTType.folder], asCopy: false)
      let delegate = FolderPickingDelegate { [weak self] url in self?.picked(url) }
      self.picking = (promise, remember, delegate)
      picker.delegate = delegate
      picker.presentationController?.delegate = delegate
      if UIDevice.current.userInterfaceIdiom == .pad {
        let frame = current.view.frame
        picker.popoverPresentationController?.sourceRect = CGRect(x: frame.midX, y: frame.maxY, width: 0, height: 0)
        picker.popoverPresentationController?.sourceView = current.view
        picker.modalPresentationStyle = .pageSheet
      }
      current.present(picker, animated: true)
    }.runOnQueue(.main)

    // Q1: resolve the bookmark at every start, start the access, renew a stale bookmark; an error or a withdrawn right → „denied“,
    // a deleted folder → „notFound“ (never created again).
    AsyncFunction("restoreFolder") { (promise: Promise) -> Void in
      self.access.run(promise) { _ in
        guard let file = try? supportFile(bookmarkName), let data = try? Data(contentsOf: file) else { return nil }
        var stale = false
        let url: URL
        do {
          url = try URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
        } catch {
          let coded = classify(error)
          throw coded.code == "notFound" ? coded : folderError("denied", "bookmark not resolvable: \(coded.reason)")
        }
        let scoped = url.startAccessingSecurityScopedResource()
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory), isDirectory.boolValue else {
          if scoped { url.stopAccessingSecurityScopedResource() }
          throw folderError(scoped ? "notFound" : "denied", "the folder is not there")
        }
        if stale { try? saveBookmark(url) }
        self.roots.set(syncHandle, Root(url: url, scoped: scoped))
        return describe(syncHandle, url, same: true)
      }
    }

    AsyncFunction("forgetFolder") { (promise: Promise) -> Void in
      self.access.run(promise) { _ in
        self.roots.set(syncHandle, nil)
        if let file = try? supportFile(bookmarkName) { try? FileManager.default.removeItem(at: file) }
        return nil
      }
    }

    // P-SIC1-5: a folder picked without remembering keeps its access until release(); the sync folder stays untouched.
    AsyncFunction("release") { (handle: String) -> Void in
      if handle != syncHandle { self.roots.set(handle, nil) }
    }

    // SIC1 requirement 4: the marker of this installation in Application Support, out of the backup – it goes with the app.
    AsyncFunction("installMarker") { (create: Bool, promise: Promise) -> Void in
      self.access.run(promise) { _ in
        let file = try supportFile("shoji-installation")
        let existed = FileManager.default.fileExists(atPath: file.path)
        if create, !existed { try writeExcluded(Data(UUID().uuidString.utf8), to: file) }
        return existed
      }
    }

    // Metadata only (immediatelyAvailableMetadataOnly, from knowledge): never downloads, never waits for content.
    AsyncFunction("list") { (handle: String, dir: String, promise: Promise) -> Void in
      self.reads.run(promise) { coordinator in
        let url = try self.locate(handle, dir, allowRoot: true).url
        guard presence(url) == .directory else { return [Any]() }
        return try coordinatedRead(coordinator, url, .immediatelyAvailableMetadataOnly) { at in
          var entries: [String: [String: Any]] = [:]
          for item in try FileManager.default.contentsOfDirectory(at: at, includingPropertiesForKeys: Array(listKeys)) {
            if let name = placeholderName(item.lastPathComponent) {
              if entries[name] == nil { entries[name] = placeholderEntry(name) }
            } else {
              entries[item.lastPathComponent] = entry(item)
            }
          }
          return entries.keys.sorted().compactMap { entries[$0] }
        }
      }
    }

    // State first, without coordination: not loaded → start the download and answer „waiting“ at once (never read coordinated);
    // only no file and no placeholder is missing (null).
    AsyncFunction("read") { (handle: String, path: String, promise: Promise) -> Void in
      self.reads.run(promise) { coordinator in
        let url = try self.locate(handle, path).url
        switch presence(url) {
        case .missing:
          return nil
        case .directory:
          throw folderError("invalidPath", "\(path) is a folder")
        case .notLoaded:
          startDownload(url)
          throw folderError("waiting", "\(path) is not on this device yet")
        case .loaded:
          do {
            return try coordinatedRead(coordinator, url, .withoutChanges) { at in
              let data = try Data(contentsOf: at)
              return ["text": String(decoding: data, as: UTF8.self), "version": versionOf(at)]
            }
          } catch let coded as Exception where coded.code == "notFound" {
            // R13-SIC1-B5: the state again – only a file that is really gone is missing; one evicted between the check and the
            // read (old placeholder) waits, never „empty“ (G1)
            switch presence(url) {
            case .missing:
              return nil
            case .directory:
              throw folderError("invalidPath", "\(path) is a folder")
            case .notLoaded:
              startDownload(url)
              throw folderError("waiting", "\(path) was evicted while being read")
            case .loaded:
              throw folderError("waiting", "\(path) changed while being read")
            }
          }
        }
      }
    }

    // mode „new“ (only when missing: check and create in the same coordinated write), „version“ (only at that version), „always“.
    AsyncFunction("write") { (handle: String, path: String, text: String, mode: String, version: String, promise: Promise) -> Void in
      self.writes.runGuarded(promise) { coordinator, expiry in
        let (root, url) = try self.locate(handle, path)
        switch presence(url) {
        case .directory:
          throw folderError("invalidPath", "\(path) is a folder")
        case .notLoaded:
          if mode == "new" { throw folderError("conflict", "\(path) exists (not on this device yet)") }
          startDownload(url)
          throw folderError("waiting", "\(path) is not on this device yet")
        case .missing, .loaded:
          break
        }
        return try coordinatedWrite(coordinator, url, .forReplacing) { at in
          try expiry.check() // R13-SIC1-B6: answered „timeout“ already – no late write
          let exists = FileManager.default.fileExists(atPath: at.path) || FileManager.default.fileExists(atPath: placeholderURL(at).path)
          if mode == "new" && exists { throw folderError("conflict", "\(path) exists") }
          if mode == "version" && (!exists || versionOf(at) != version) { throw folderError("conflict", "\(path) changed") }
          _ = try root.checkResourceIsReachable() // a deleted folder is never created again
          try FileManager.default.createDirectory(at: at.deletingLastPathComponent(), withIntermediateDirectories: true)
          try Data(text.utf8).write(to: at, options: .atomic)
          return ["version": versionOf(at)]
        }
      }
    }

    AsyncFunction("remove") { (handle: String, path: String, promise: Promise) -> Void in
      self.writes.runGuarded(promise) { coordinator, expiry in
        let url = try self.locate(handle, path).url
        let target = FileManager.default.fileExists(atPath: url.path) ? url : placeholderURL(url)
        guard FileManager.default.fileExists(atPath: target.path) else { return nil }
        return try coordinatedWrite(coordinator, target, .forDeleting) { at in
          try expiry.check()
          try FileManager.default.removeItem(at: at)
          return nil
        }
      }
    }

    // Q4: the versions in conflict; ids are their modification times.
    AsyncFunction("conflictVersions") { (handle: String, path: String, promise: Promise) -> Void in
      self.reads.run(promise) { coordinator in
        let url = try self.locate(handle, path).url
        return try coordinatedRead(coordinator, url, .immediatelyAvailableMetadataOnly) { at in
          (NSFileVersion.unresolvedConflictVersionsOfItem(at: at) ?? []).map { version -> [String: Any] in
            ["id": conflictId(version), "modified": (version.modificationDate?.timeIntervalSince1970 ?? 0) * 1000, "device": version.localizedNameOfSavingComputer ?? ""]
          }
        }
      }
    }

    // R13-SIC1-B1: the state first, as in read() – a placeholder is never read coordinated.
    AsyncFunction("readVersion") { (handle: String, path: String, id: String, promise: Promise) -> Void in
      self.reads.run(promise) { coordinator in
        let url = try self.locate(handle, path).url
        try requireLoaded(url, path)
        return try coordinatedRead(coordinator, url, .withoutChanges) { at in
          let versions = NSFileVersion.unresolvedConflictVersionsOfItem(at: at) ?? []
          guard let version = versions.first(where: { conflictId($0) == id }) else { throw folderError("notFound", "no conflict version \(id) of \(path)") }
          let data = try Data(contentsOf: version.url)
          return String(decoding: data, as: UTF8.self)
        }
      }
    }

    // Resolving (isResolved, removeOtherVersionsOfItem) from knowledge – Q4 says nothing about it. A missing file has nothing to
    // resolve; a placeholder waits (R13-SIC1-B1).
    AsyncFunction("resolveConflicts") { (handle: String, path: String, promise: Promise) -> Void in
      self.writes.runGuarded(promise) { coordinator, expiry in
        let url = try self.locate(handle, path).url
        guard presence(url) != .missing else { return nil }
        try requireLoaded(url, path)
        return try coordinatedWrite(coordinator, url, []) { at in
          try expiry.check()
          for version in NSFileVersion.unresolvedConflictVersionsOfItem(at: at) ?? [] { version.isResolved = true }
          try NSFileVersion.removeOtherVersionsOfItem(at: at)
          return nil
        }
      }
    }

    // After a listing the core names the sync files not here yet; media only when read (architecture, „Platzhalter“).
    AsyncFunction("prefetch") { (handle: String, paths: [String], promise: Promise) -> Void in
      self.reads.run(promise) { _ in
        for path in paths {
          if let url = try? self.locate(handle, path).url, presence(url) == .notLoaded { startDownload(url) }
        }
        return nil
      }
    }

    // A last run when the app leaves the foreground (beginBackgroundTask, from knowledge); on no lane.
    AsyncFunction("backgroundGrace") { (start: Bool) -> Void in
      guard start else { return self.endGrace() }
      guard self.graceTask == .invalid else { return }
      self.graceTask = UIApplication.shared.beginBackgroundTask(withName: "ShojiSync") { [weak self] in self?.endGrace() }
    }.runOnQueue(.main)
  }

  private func endGrace() {
    guard graceTask != .invalid else { return }
    UIApplication.shared.endBackgroundTask(graceTask)
    graceTask = .invalid
  }

  /** On the main queue (delegate): hands the picked folder to the access lane – the bookmark is file work. */
  private func picked(_ url: URL?) {
    guard let context = picking else { return }
    picking = nil
    guard let url else { return context.promise.resolve() }
    access.run(context.promise) { _ in try self.adopt(url, remember: context.remember) }
  }

  /** Q1, Q2: start the access, then (remember) a minimal bookmark; the old sync folder's access ends. */
  private func adopt(_ url: URL, remember: Bool) throws -> Any? {
    let scoped = url.startAccessingSecurityScopedResource()
    do {
      _ = try url.checkResourceIsReachable()
      let same = (roots.get(syncHandle)?.url ?? rememberedURL()).map { samePlace($0, url) } ?? false
      let handle = remember ? syncHandle : UUID().uuidString
      if remember { try saveBookmark(url) }
      roots.set(handle, Root(url: url, scoped: scoped))
      return describe(handle, url, same: same)
    } catch {
      if scoped { url.stopAccessingSecurityScopedResource() }
      throw classify(error).code == "notFound" ? folderError("notFound", "the folder is not there") : folderError("denied", "no access to the folder")
    }
  }

  /** The remembered folder without starting its access (only to compare). */
  private func rememberedURL() -> URL? {
    guard let file = try? supportFile(bookmarkName), let data = try? Data(contentsOf: file) else { return nil }
    var stale = false
    return try? URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
  }

  /**
   The file of `path` below the folder of `handle`: relative, no empty, „.“, „..“ or hidden part, inside the folder with symlinks
   resolved (G2). The folder itself must be there: gone → „notFound“, no right → „denied“ – never an empty folder.
   */
  private func locate(_ handle: String, _ path: String, allowRoot: Bool = false) throws -> (root: URL, url: URL) {
    guard let root = roots.get(handle)?.url else { throw folderError("denied", "no folder for this handle – pick or restore it first") }
    do {
      _ = try root.checkResourceIsReachable()
    } catch {
      let coded = classify(error)
      throw coded.code == "denied" ? coded : folderError("notFound", "the folder is not there")
    }
    if path.isEmpty {
      guard allowRoot else { throw folderError("invalidPath", "empty path") }
      return (root, root)
    }
    let parts = path.split(separator: "/", omittingEmptySubsequences: false)
    guard parts.allSatisfy({ !$0.isEmpty && !$0.hasPrefix(".") }) else { throw folderError("invalidPath", "not a path inside the folder: \(path)") }
    let url = parts.reduce(root) { $0.appendingPathComponent(String($1)) }
    guard inside(url, root) else { throw folderError("invalidPath", "leads outside the folder: \(path)") }
    return (root, url)
  }
}

/** Name, handle and whether the folder is in iCloud (isUbiquitousItem) – what pickFolder and restoreFolder answer. */
private func describe(_ handle: String, _ url: URL, same: Bool) -> [String: Any] {
  return ["handle": handle, "name": url.lastPathComponent, "inICloud": FileManager.default.isUbiquitousItem(at: url), "sameAsRemembered": same]
}

private func samePlace(_ a: URL, _ b: URL) -> Bool {
  return a.resolvingSymlinksInPath().standardizedFileURL.path == b.resolvingSymlinksInPath().standardizedFileURL.path
}

/** A file in Application Support (the folder created if missing), as expo-dev-launcher's installation id. */
private func supportFile(_ name: String) throws -> URL {
  return try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent(name)
}

private func writeExcluded(_ data: Data, to file: URL) throws {
  try data.write(to: file, options: .atomic)
  var values = URLResourceValues()
  values.isExcludedFromBackup = true
  var target = file
  try target.setResourceValues(values)
}

/** Q1: the bookmark only after the access started, as a minimal bookmark; kept out of the backup. */
private func saveBookmark(_ url: URL) throws {
  let data = try url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
  try writeExcluded(data, to: try supportFile(bookmarkName))
}

/** The picker's answers, as DocumentPickingDelegate in expo-document-picker. */
final class FolderPickingDelegate: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
  private let done: (URL?) -> Void

  init(_ done: @escaping (URL?) -> Void) {
    self.done = done
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    done(urls.first)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    done(nil)
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    done(nil)
  }
}
