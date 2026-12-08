# The Shoji folder module (r13-sic1), local to the app: found by Expo autolinking in ./modules (nativeModulesDir); no package.json,
# so the values stand here. Shape as ExpoDocumentPicker.podspec and ExpoFileSystem.podspec (iOS 16.4, Swift 5.9, ExpoModulesCore).
Pod::Spec.new do |s|
  s.name           = 'ShojiFolder'
  s.version        = '1.0.0'
  s.summary        = 'Sync folder of Shoji: folder picker, bookmark and coordinated file access'
  s.description    = 'Sync folder of Shoji: folder picker, bookmark and coordinated file access (iCloud Drive or on this device)'
  s.license        = 'UNLICENSED'
  s.author         = 'Shoji'
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
