const { withSettingsGradle } = require('@expo/config-plugins');

// Keep the public app name "mimo." while using a valid Gradle project name.
// Expo's name sanitizer does not remove a trailing period.
module.exports = function withAndroidProjectName(config) {
  return withSettingsGradle(config, mod => {
    mod.modResults.contents = mod.modResults.contents.replace(
      /^rootProject\.name\s*=\s*(['"]).*?\1\s*$/m,
      "rootProject.name = 'mimo'",
    );
    return mod;
  });
};
