/******************************************************************************/


import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';

import { checkObject, checkOptions, checkString } from './util.js';


/******************************************************************************/


/* The options that getOsConfigDir() accepts. */
const PATH_OPTIONS = new Set(['platform', 'env', 'home']);


/******************************************************************************/


/* Check that an application name can be used as a single directory name. If not
 * then throw an error. */
const checkAppName = appName => {
  // A name has to be text, and it has to have something in it.
  checkString(appName, 'appName');

  // The name can't contain any path separators, and it can't be one of the
  // standard names for a folder that is special.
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
 * APPDATA is not set or is not an absolute path.
 *
 * On MacOS it is ~/Library/Application Support/<appName>, which is what Apple
 * uses rather than XDG.
 *
 * The platform, environment and home directory can be given explicitly; the
 * defaults are the running platform and the real process environment. As a
 * result this allows this to be used during unit testing or to provide any
 * override that might be desired, for whatever reason.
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
  } = options;

  // Ensure that values make some form of sense, type-wise.
  checkString(platform, 'platform');
  checkObject(env, 'env');
  checkString(home, 'home');

  // On Linux, we use a specific configuration location and fallback, in order
  // to be standard. The XDG base directory specification says that a relative
  // value is invalid, so it is ignored in favour of the fallback.
  if (platform === 'linux') {
    const xdg = env.XDG_CONFIG_HOME;
    const base = typeof xdg === 'string' && posix.isAbsolute(xdg) === true
      ? xdg
      : posix.resolve(home, '.config');
    return posix.resolve(base, appName);
  }

  // On Windows, the environment variable is different. A relative APPDATA is
  // ignored just like a relative XDG_CONFIG_HOME.
  if (platform === 'win32') {
    const appData = env.APPDATA;
    const base = typeof appData === 'string' && win32.isAbsolute(appData) === true
      ? appData
      : win32.resolve(home, 'AppData', 'Roaming');
    return win32.resolve(base, appName);
  }

  // On MacOS, there is a specific location this always uses, based on the home
  // directory of the user.
  if (platform === 'darwin') {
    return posix.resolve(home, 'Library', 'Application Support', appName);
  }

  // If we get here, either I or Node have done something dumb (or there is some
  // platform that I'm unaware of that reports differently; I don't much care
  // personally, though).
  throw new Error(`unsupported platform '${platform}'`);
}


/******************************************************************************/
