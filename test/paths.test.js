import { aegis, $ } from '@axel669/aegis';

import { getOsConfigDir } from '../lib/index.js';
import { caught } from './aegis_setup.js';


/******************************************************************************/


export const name = 'OS Configuration Directories';


/******************************************************************************/


/* Linux uses XDG_CONFIG_HOME, or ~/.config when it is empty or missing. */
aegis.test`Linux`(() => {
  // A set XDG_CONFIG_HOME is the base for the app folder.
  $.check`the XDG base directory is used when it is set`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'linux',
        env: { XDG_CONFIG_HOME: '/xdg/config' },
        home: '/home/bob',
      }),
      '/xdg/config/omphalos'
    )
  );

  // With no XDG setting the home folder is the base.
  $.check`a missing XDG setting falls back to ~/.config`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'linux',
        env: {},
        home: '/home/bob',
      }),
      '/home/bob/.config/omphalos'
    )
  );

  // An empty string counts as a missing setting.
  $.check`an empty XDG setting falls back as well`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'linux',
        env: { XDG_CONFIG_HOME: '' },
        home: '/home/bob',
      }),
      '/home/bob/.config/omphalos'
    )
  );

  // XDG says a relative base is invalid, so it is ignored.
  $.check`a relative XDG setting falls back`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'linux',
        env: { XDG_CONFIG_HOME: 'relative/config' },
        home: '/home/bob',
      }),
      '/home/bob/.config/omphalos'
    )
  );

  // A home path that ends in a slash gives one slash.
  $.check`a trailing slash on home is not doubled`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'linux',
        env: {},
        home: '/home/bob/',
      }),
      '/home/bob/.config/omphalos'
    )
  );
});


/******************************************************************************/


/* Windows uses APPDATA, or the roaming folder under home when it is missing. */
aegis.test`Windows`(() => {
  // A set APPDATA is the base for the app folder.
  $.check`APPDATA is used when it is set`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'win32',
        env: { APPDATA: 'C:\\Users\\bob\\AppData\\Roaming' },
        home: 'C:\\Users\\bob',
      }),
      'C:\\Users\\bob\\AppData\\Roaming\\omphalos'
    )
  );

  // With no APPDATA the roaming folder under home is the base.
  $.check`a missing APPDATA falls back to the roaming folder`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'win32',
        env: {},
        home: 'C:\\Users\\bob',
      }),
      'C:\\Users\\bob\\AppData\\Roaming\\omphalos'
    )
  );

  // A relative APPDATA is ignored as well.
  $.check`a relative APPDATA falls back`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'win32',
        env: { APPDATA: 'relative\\config' },
        home: 'C:\\Users\\bob',
      }),
      'C:\\Users\\bob\\AppData\\Roaming\\omphalos'
    )
  );

  // XDG_CONFIG_HOME is ignored on Windows.
  $.check`xdg is not used on windows`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'win32',
        env: { XDG_CONFIG_HOME: '/ignored' },
        home: 'C:\\Users\\bob',
      }),
      'C:\\Users\\bob\\AppData\\Roaming\\omphalos'
    )
  );
});


/******************************************************************************/


/* macOS uses the application support folder of the user. */
aegis.test`macOS`(() => {
  // Linux and Windows variables are ignored here.
  $.check`the application support folder is used`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'darwin',
        env: { XDG_CONFIG_HOME: '/ignored', APPDATA: '/ignored' },
        home: '/Users/bob',
      }),
      '/Users/bob/Library/Application Support/omphalos'
    )
  );

  // A space in the app name is kept as it is.
  $.check`the app name may contain a space`(
    $.eq(
      getOsConfigDir('my app', {
        platform: 'darwin',
        env: {},
        home: '/Users/bob',
      }),
      '/Users/bob/Library/Application Support/my app'
    )
  );
});


/******************************************************************************/


/* Arguments that cannot produce a path. */
aegis.test`Rejected Input`(() => {
  // An unknown option is refused rather than ignored.
  $.check`an unknown option is refused`(
    $.throwsMessage(
      () => getOsConfigDir('omphalos', {
        platform: 'linux', env: {}, home: '/home/bob', nope: true,
      }),
      "unknown path option 'nope'"
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', null),
      'path options must be an object'
    )
  );

  // A platform with no branch fails at once.
  $.check`an unsupported platform is an error`(
    $.throwsMessage(
      () => getOsConfigDir('omphalos', { platform: 'freebsd', env: {}, home: '/home/bob' }),
      "unsupported platform 'freebsd'"
    )
  );

  // An empty, non-string or path-like name is refused.
  $.check`the app name must be a single name`(
    $.throwsMessage(() => getOsConfigDir(''), 'appName must be a non-empty string'),
    $.throwsMessage(() => getOsConfigDir('   '), 'appName must be a non-empty string'),
    $.throwsMessage(() => getOsConfigDir(3), 'appName must be a non-empty string'),
    $.throwsMessage(() => getOsConfigDir('a/b'), "appName 'a/b' must be a single directory name"),
    $.throwsMessage(() => getOsConfigDir('..'), "appName '..' must be a single directory name")
  );

  // An empty platform, or a bad env or home, is refused.
  $.check`bad option objects are rejected`(
    $.throwsMessage(
      () => getOsConfigDir('omphalos', { platform: '', env: {}, home: '/home/bob' }),
      'platform must be a non-empty string'
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', { platform: 'linux', env: null, home: '/home/bob' }),
      'env must be an object'
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', { platform: 'linux', env: [], home: '/home/bob' }),
      'env must be an object'
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', { platform: 'linux', env: {}, home: '' }),
      'home must be a non-empty string'
    )
  );

  /* The default platform is the running one, so the result is a path that
   * ends in the application name even when the caller does not choose a
   * branch. */
  const actual = caught(() => getOsConfigDir('omphalos', { env: {}, home: '/tmp/home' }));

  // With no platform the running one is used and still ends in the name.
  $.check`the default platform produces a path`(
    $.eq(typeof actual, 'string'),
    $.eq(/[\\/]omphalos$/.test(actual), true)
  );
});


/******************************************************************************/
