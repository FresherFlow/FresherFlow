const { getDefaultConfig } = require('expo/metro-config');
const fs = require('fs');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);
config.projectRoot = projectRoot;




// 1. Prefer platform/native files before generic TS/JS.
const platformExts = ['android.ts', 'android.tsx', 'native.ts', 'native.tsx', 'android.js', 'android.jsx', 'native.js', 'native.jsx'];
config.resolver.sourceExts = [
  ...platformExts,
  ...config.resolver.sourceExts.filter((ext) => !platformExts.includes(ext)),
  'mjs',
  'cjs',
];

// 2. Watch all files within the monorepo that mobile depends on
config.watchFolders = [
  ...(config.watchFolders || []),
  path.resolve(workspaceRoot, 'packages'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// 3. Resolve modules from both project and workspace node_modules
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// 4. Disable experimental Package Exports to prevent resolution conflicts in Firebase and other third-party native modules
config.resolver.unstable_enablePackageExports = false;

// 5. Prioritize React Native entry points
config.resolver.resolverMainFields = ['react-native', 'browser', 'main'];

// 6. Ensure single instance and correct resolution of core libraries
config.resolver.extraNodeModules = {
  react: path.resolve(workspaceRoot, 'node_modules/react'),
  'react-native': path.resolve(workspaceRoot, 'node_modules/react-native'),
  '@react-navigation/native': path.resolve(workspaceRoot, 'node_modules/@react-navigation/native'),
  // Force resolution for firebase packages to root
  '@react-native-firebase/app': path.resolve(workspaceRoot, 'node_modules/@react-native-firebase/app'),
  '@react-native-firebase/auth': path.resolve(workspaceRoot, 'node_modules/@react-native-firebase/auth'),
};

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  // `@fresherflow/utils` ships one barrel that re-exports server-only modules
  // (winston, JWT, AWS SDK, Node `crypto`). Point the app at a pure-only barrel
  // so the server graph never enters the React Native bundle.
  // Workspace packages whose package.json main points at dist/index.js:
  // the EAS upload archive excludes dist/ (repo-root .gitignore), so the
  // cloud bundle must resolve these to source, same as @fresherflow/utils.
  const workspaceSrcPackages = {
    '@fresherflow/api-client': 'api-client',
    '@fresherflow/types': 'types',
    '@fresherflow/constants': 'constants',
  };
  if (workspaceSrcPackages[moduleName]) {
    return {
      type: 'sourceFile',
      filePath: path.resolve(workspaceRoot, 'packages', workspaceSrcPackages[moduleName], 'src/index.ts'),
    };
  }

  if (moduleName === '@fresherflow/utils') {
    return {
      type: 'sourceFile',
      filePath: path.resolve(projectRoot, 'src/shared/workspaceUtils.ts'),
    };
  }

  // Workspace packages are authored as NodeNext ESM: their source imports
  // siblings as './x.js' while the file on disk is './x.ts'. Metro does not
  // remap a missing '.js' to '.ts', so retry the extension ourselves.
  if (moduleName.startsWith('.') && moduleName.endsWith('.js')) {
    const withoutExt = path.resolve(path.dirname(context.originModulePath), moduleName.slice(0, -3));
    for (const candidate of [`${withoutExt}.ts`, `${withoutExt}.tsx`]) {
      if (fs.existsSync(candidate)) {
        return { type: 'sourceFile', filePath: candidate };
      }
    }
  }

  // Explicitly resolve ESM-only packages that lack a legacy 'main' field in package.json
  if (moduleName === 'copy-anything') {
    return {
      type: 'sourceFile',
      filePath: path.resolve(workspaceRoot, 'node_modules/copy-anything/dist/index.js'),
    };
  }

  if (moduleName === 'is-what') {
    return {
      type: 'sourceFile',
      filePath: path.resolve(workspaceRoot, 'node_modules/is-what/dist/index.js'),
    };
  }

  // Redirect Gradle build's relative entry file (../../index.js or parent index.js) to correct path in mobile directory
  const resolvedPath = path.resolve(
    context.originModulePath ? path.dirname(context.originModulePath) : projectRoot,
    moduleName
  );
  if (resolvedPath === path.resolve(workspaceRoot, 'index.js')) {
    return {
      type: 'sourceFile',
      filePath: path.resolve(__dirname, 'index.js'),
    };
  }

  if (
    platform !== 'web' &&
    moduleName === './ensureNativeModulesAreInstalled' &&
    context.originModulePath.includes(`${path.sep}expo-modules-core${path.sep}src${path.sep}`)
  ) {
    return {
      type: 'sourceFile',
      filePath: path.resolve(
        workspaceRoot,
        'node_modules/expo-modules-core/src/ensureNativeModulesAreInstalled.native.ts'
      ),
    };
  }

  return defaultResolveRequest
    ? defaultResolveRequest(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
