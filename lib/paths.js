/******************************************************************************/


import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';

import { checkEnvironment, checkOptions, checkString } from './util.js';


/******************************************************************************/


/* The options that getOsConfigDir() accepts. */
const PATH_OPTIONS = new Set(['platform', 'env', 'home', 'envVar']);


/******************************************************************************/


/* The base folder for each platform that has one, relative to the home
 * directory, and the environment variable that can move that base.
 *
 * The envBase() check uses the platform path module's isAbsolute() rule, so a
 * rooted Windows APPDATA path with no drive is kept. A named envVar instead
 * goes through the stricter isCompleteNamedPath() rule. */
const PLATFORM_FOLDERS = new Map([
  ['linux', { envVar: 'XDG_CONFIG_HOME', parts: ['.config'] }],
  ['win32', { envVar: 'APPDATA', parts: ['AppData', 'Roaming'] }],
  ['darwin', { parts: ['Library', 'Application Support'] }],
]);


/******************************************************************************/


/* Helper that returns true when a named value is a complete path for the
 * platform.
 *
 * On Windows a drive path, a UNC share or an extended-length path is complete.
 * A rooted path with no drive would use the current one, and a device path such
 * as \\.\C: is not a folder. */
const isCompleteNamedPath = (platform, value) => {
  // Only text can describe a path.
  if (typeof value !== 'string') {
    return false;
  }

  // Windows needs a complete root, not only a rooted path.
  if (platform === 'win32') {
    if (win32.isAbsolute(value) === false) {
      return false;
    }

    // A root that starts with two backslashes is either a share or a namespace.
    // The device namespace \\.\ is not a folder.
    const root = win32.parse(value).root;
    return root !== '\\' && (root[0] !== '\\' || root[2] !== '.');
  }

  // Linux and macOS use ordinary POSIX absolute paths.
  if (platform === 'linux' || platform === 'darwin') {
    return posix.isAbsolute(value) === true;
  }

  // Other platform names do not have a known absolute-path rule.
  return false;
};


/******************************************************************************/


/* Return an absolute path from an environment variable, or the fallback when
 * the value is missing or relative. */
const envBase = (api, value, fallback) =>
  typeof value === 'string' && api.isAbsolute(value) === true ? value : fallback;


/******************************************************************************/


/* Check that an application name can be used as a single directory name. If
 * not, throw an error. */
const checkAppName = appName => {
  // A name has to be text, and it has to have something in it.
  checkString(appName, 'appName');

  // The name can't contain any path separators, and it can't be the special
  // folder names '.' or '..'.
  if (/[\\/]/.test(appName) === true || appName === '.' || appName === '..') {
    throw new TypeError(`appName '${appName}' must be a single directory name`);
  }
};


/******************************************************************************/


/* Return the OS-standard configuration directory for an application, without
 * touching the filesystem at all.
 *
 * On Linux this is $XDG_CONFIG_HOME/<appName>, or ~/.config/<appName> when
 * XDG_CONFIG_HOME is not set or is not an absolute path.
 *
 * On Windows it is %APPDATA%\<appName>, or ~\AppData\Roaming\<appName> when
 * APPDATA is not set or win32.isAbsolute() rejects it.
 *
 * On macOS it is ~/Library/Application Support/<appName>, which is what Apple
 * uses rather than XDG.
 *
 * The platform, environment and home directory can be given explicitly; the
 * defaults are the running platform and the real process environment. As a
 * result, this can be used during unit testing or to provide any override that
 * might be desired, for whatever reason.
 *
 * A named environment variable can choose the folder outright; give its name as
 * envVar. An absolute path in that variable is the folder, and a missing, empty
 * or relative value falls through to the OS default. On Windows the path must
 * be a drive path, a UNC share or an extended-length path; a rooted path alone
 * has no drive, so resolving it would depend on the current one. This check is
 * stricter than the APPDATA check: APPDATA only has to pass win32.isAbsolute().
 *
 * An unsupported platform is an error rather than a made-up path, so a caller
 * learns about it instead of writing files into a strange location. This should
 * only happen if Node screws the pooch though. */
export function getOsConfigDir(appName, options = {}) {
  // Verify that the application name is ok.
  checkAppName(appName);

  // Only the options that this function knows about are accepted.
  checkOptions(options, PATH_OPTIONS, 'path');

  // Fill out the options with defaults for anything that happens to be missing.
  const {
    platform = process.platform,
    env = process.env,
    home = homedir(),
    envVar,
  } = options;

  // Ensure that values make some form of sense, type-wise.
  checkString(platform, 'platform');
  checkEnvironment(env, 'env');
  checkString(home, 'home');

  if (envVar !== undefined) {
    checkString(envVar, 'envVar');
  }

  // Pick the path module for the platform; an unsupported platform still falls
  // through to the error at the end.
  const pathApi = platform === 'win32' ? win32 : posix;

  // A named variable can choose the folder outright. Its value must be a
  // complete path for the platform; anything else falls through to the platform
  // default below.
  const named = envVar === undefined ? undefined : env[envVar];

  if (isCompleteNamedPath(platform, named) === true) {
    return pathApi.resolve(named);
  }

  // Use the platform's default folder under home. The XDG base directory
  // specification says that a relative value is invalid, so a relative base
  // from the environment is ignored in favour of that fallback; a relative
  // APPDATA is ignored in the same way.
  const folder = PLATFORM_FOLDERS.get(platform);

  if (folder !== undefined) {
    const fallback = pathApi.resolve(home, ...folder.parts);
    const base = folder.envVar === undefined
      ? fallback
      : envBase(pathApi, env[folder.envVar], fallback);

    return pathApi.resolve(base, appName);
  }

  // If we get here, either I or Node have done something dumb (or there is some
  // platform that I'm unaware of that reports differently; I don't much care
  // personally, though).
  throw new Error(`unsupported platform '${platform}'`);
}


/******************************************************************************/
