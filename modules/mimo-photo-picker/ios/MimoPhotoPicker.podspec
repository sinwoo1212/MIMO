Pod::Spec.new do |s|
  s.name = 'MimoPhotoPicker'
  s.version = '1.0.0'
  s.summary = 'MIMO system photo picker'
  s.description = s.summary
  s.homepage = 'https://expo.dev'
  s.license = { :type => 'MIT' }
  s.author = 'mimo.'
  s.platforms = { :ios => '15.1' }
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,swift}'
end