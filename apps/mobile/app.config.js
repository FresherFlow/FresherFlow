const { withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');

// Ship only arm64 + armeabi native libs in the sideloaded APK.
// A universal APK packs x86/x86_64 .so sets that no real phone uses;
// dropping them roughly halves the native payload. Guarded: if the
// generated build.gradle has no recognisable anchor this is a no-op.
const withAbiFilters = (config) =>
  withDangerousMod(config, [
    'android',
    async (config) => {
      const fs = require('fs');
      const path = require('path');
      const gradlePath = path.join(config.modRequest.platformProjectRoot, 'app', 'build.gradle');
      let gradle = fs.readFileSync(gradlePath, 'utf8');
      // abiFilters alone does not filter prebuilt .so from dependency AARs;
      // an ABI splits block is required for that (verified: first 1.3.0 APK
      // still contained x86/x86_64 despite abiFilters).
      if (!gradle.includes('universalApk') && gradle.includes('defaultConfig {')) {
        const splitsBlock =
          'splits {\n        abi {\n            enable true\n            reset()\n            include "armeabi-v7a", "arm64-v8a"\n            universalApk true\n        }\n    }\n    ';
        gradle = gradle.replace('defaultConfig {', splitsBlock + 'defaultConfig {');
      }
      if (gradle.includes('abiFilters')) {
        gradle = gradle.replace(/abiFilters[^\n]*/, 'abiFilters "arm64-v8a", "armeabi-v7a"');
      } else if (gradle.includes('defaultConfig {')) {
        gradle = gradle.replace('defaultConfig {', 'defaultConfig {\n        ndk { abiFilters "arm64-v8a", "armeabi-v7a" }');
      }
      fs.writeFileSync(gradlePath, gradle);
      return config;
    },
  ]);

const withFixManifestMerger = (config) => {
  return withAndroidManifest(config, async (config) => {
    const androidManifest = config.modResults;
    const application = androidManifest.manifest.application[0];
    
    const metaData = application['meta-data'] || [];
    const colorNode = metaData.find(
      (node) => node.$['android:name'] === 'com.google.firebase.messaging.default_notification_color'
    );

    if (colorNode) {
      colorNode.$['tools:replace'] = 'android:resource';
      if (!androidManifest.manifest.$['xmlns:tools']) {
        androidManifest.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
      }
    }
    return config;
  });
};

module.exports = ({ config }) => {
  const appEnv = process.env.APP_ENV || process.env.EXPO_PUBLIC_APP_ENV || 'development';
  
  const isProd = appEnv === 'production';
  const isStaging = appEnv === 'staging';
  const isDev = appEnv === 'development';

  // Determine app name, package/bundle identifier, and scheme based on environment
  let appName = config.name;
  let bundleIdentifier = config.ios?.bundleIdentifier || "in.fresherflow.app";
  let androidPackage = config.android?.package || "in.fresherflow.app";
  let scheme = config.scheme || "fresherflow";

  // Select the appropriate google-services.json file
  // Production gets the main google-services.json
  // Staging and Development get the google-services.dev.json
  const googleServicesFile = isProd ? "./google-services.json" : "./google-services.dev.json";

  if (isStaging) {
    appName = "FresherFlow (Staging)";
    bundleIdentifier = "in.fresherflow.app.staging";
    androidPackage = "in.fresherflow.app.staging";
    scheme = "fresherflow-staging";
  } else if (isDev) {
    appName = "FresherFlow (Dev)";
    bundleIdentifier = "in.fresherflow.app.dev";
    androidPackage = "in.fresherflow.app.dev";
    scheme = "fresherflow-dev";
  }

  // Base configuration updates
  const updatedConfig = {
    ...config,
    name: appName,
    scheme: scheme,
    updates: {
      ...(config.updates || {}),
      enabled: !isDev,
      checkAutomatically: isDev ? "NEVER" : "ON_LOAD",
      fallbackToCacheTimeout: 30000,
    },
    ios: {
      ...config.ios,
      bundleIdentifier: bundleIdentifier,
      googleServicesFile: "./GoogleService-Info.plist",
      associatedDomains: [
        "applinks:fresherflow.in",
        "applinks:staging.fresherflow.in",
        "applinks:fresherflow-3604b.firebaseapp.com",
        "applinks:fresherflow-3604b.web.app"
      ]
    },
    android: {
      ...config.android,
      package: androidPackage,
      googleServicesFile: googleServicesFile,
    },
    extra: {
      ...(config.extra || {}),
      appEnv: appEnv,
      firebaseRtdbUrl: process.env.EXPO_PUBLIC_FIREBASE_RTDB_URL || '',
      // CDN signature secret. Baked into the binary at build time on purpose:
      // an EXPO_PUBLIC_ variable would be inlined into the JS bundle and
      // trivially extractable. Set CDN_SIGNATURE_SECRET in the EAS build
      // environment. Without it the app requests the public CDN feed
      // unsigned (see src/utils/cdnSignature.ts).
      cdnSignatureSecret: process.env.CDN_SIGNATURE_SECRET || '',
    },
  };

  // Rewrite deep link hosts to staging.fresherflow.in for staging build
  if (isStaging && updatedConfig.android && updatedConfig.android.intentFilters) {
    updatedConfig.android.intentFilters = updatedConfig.android.intentFilters.map(filter => {
      if (filter.data) {
        const mappedData = (Array.isArray(filter.data) ? filter.data : [filter.data]).map(d => {
          if (d.host === 'fresherflow.in') {
            return { ...d, host: 'staging.fresherflow.in' };
          }
          return d;
        });
        return { ...filter, data: mappedData };
      }
      return filter;
    });
  }

  return withFixManifestMerger(withAbiFilters(updatedConfig));
};
