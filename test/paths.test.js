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

  // A variable named by the caller wins over the XDG base, and the app name is
  // not added to the value.
  $.check`a named variable chooses the folder`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'linux',
        env: {
          XDG_CONFIG_HOME: '/xdg/config',
          OMPHALOS_CONFIG_DIR: '/srv/custom',
        },
        home: '/home/bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
      '/srv/custom'
    )
  );

  // The named value is normalized, so a trailing slash is not kept.
  $.check`a named variable is normalized`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'linux',
        env: { OMPHALOS_CONFIG_DIR: '/srv/omphalos/' },
        home: '/home/bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
      '/srv/omphalos'
    )
  );

  // An empty, relative, non-text or missing value is ignored.
  $.check`an unusable named variable falls back`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'linux',
        env: { XDG_CONFIG_HOME: '/xdg/config', OMPHALOS_CONFIG_DIR: '' },
        home: '/home/bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
      '/xdg/config/omphalos'
    ),
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'linux',
        env: { XDG_CONFIG_HOME: '/xdg/config', OMPHALOS_CONFIG_DIR: 'relative/config' },
        home: '/home/bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
      '/xdg/config/omphalos'
    ),
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'linux',
        env: { XDG_CONFIG_HOME: '/xdg/config', OMPHALOS_CONFIG_DIR: 42 },
        home: '/home/bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
      '/xdg/config/omphalos'
    ),
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'linux',
        env: { XDG_CONFIG_HOME: '/xdg/config' },
        home: '/home/bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
      '/xdg/config/omphalos'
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

  // A variable named by the caller wins over APPDATA.
  $.check`a named variable chooses the folder`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'win32',
        env: {
          APPDATA: 'C:\\Users\\bob\\AppData\\Roaming',
          OMPHALOS_CONFIG_DIR: 'C:\\ProgramData\\omphalos',
        },
        home: 'C:\\Users\\bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
      'C:\\ProgramData\\omphalos'
    )
  );

  // A relative named value is ignored.
  $.check`a relative named variable falls back`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'win32',
        env: { OMPHALOS_CONFIG_DIR: 'relative\\config' },
        home: 'C:\\Users\\bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
      'C:\\Users\\bob\\AppData\\Roaming\\omphalos'
    )
  );

  // A rooted path has no drive, so it is not a complete path.
  $.check`a drive-less named variable falls back`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'win32',
        env: { OMPHALOS_CONFIG_DIR: '\\srv\\omphalos' },
        home: 'C:\\Users\\bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
      'C:\\Users\\bob\\AppData\\Roaming\\omphalos'
    )
  );

  // A UNC share is a complete path.
  $.check`a UNC named variable is used`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'win32',
        env: { OMPHALOS_CONFIG_DIR: '\\\\server\\share\\omphalos' },
        home: 'C:\\Users\\bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
      '\\\\server\\share\\omphalos'
    )
  );

  // A device path is rooted, but it does not name a folder.
  $.check`a device named variable falls back`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'win32',
        env: { OMPHALOS_CONFIG_DIR: '\\\\.\\C:\\omphalos' },
        home: 'C:\\Users\\bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
      'C:\\Users\\bob\\AppData\\Roaming\\omphalos'
    )
  );

  // An extended-length path is complete and is kept.
  $.check`an extended-length named variable is used`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'win32',
        env: { OMPHALOS_CONFIG_DIR: '\\\\?\\C:\\omphalos' },
        home: 'C:\\Users\\bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
      '\\\\?\\C:\\omphalos'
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

  // A named variable chooses the folder on macOS as well.
  $.check`a named variable chooses the folder`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'darwin',
        env: { OMPHALOS_CONFIG_DIR: '/opt/omphalos' },
        home: '/Users/bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
      '/opt/omphalos'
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
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', new Map([['platform', 'linux']])),
      'path options must be an object'
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', new Set(['linux'])),
      'path options must be an object'
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', new (class Options { constructor() { this.platform = 'linux'; } })()),
      'path options must be an object'
    )
  );

  // A platform with no branch fails at once.
  $.check`an unsupported platform is an error`(
    $.throwsMessage(
      () => getOsConfigDir('omphalos', { platform: 'freebsd', env: {}, home: '/home/bob' }),
      "unsupported platform 'freebsd'"
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', {
        platform: 'freebsd',
        env: { OMPHALOS_CONFIG_DIR: '/srv/custom' },
        home: '/home/bob',
        envVar: 'OMPHALOS_CONFIG_DIR',
      }),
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
      () => getOsConfigDir('omphalos', {
        platform: 'linux',
        env: new Map([['XDG_CONFIG_HOME', '/xdg/config']]),
        home: '/home/bob',
      }),
      'env must be an object'
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', {
        platform: 'linux', env: new Set(['/xdg/config']), home: '/home/bob',
      }),
      'env must be an object'
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', {
        platform: 'linux', env: new Date(), home: '/home/bob',
      }),
      'env must be an object'
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', {
        platform: 'linux',
        env: new (class Env { constructor() { this.XDG_CONFIG_HOME = '/xdg/config'; } })(),
        home: '/home/bob',
      }),
      'env must be an object'
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', { platform: 'linux', env: {}, home: '' }),
      'home must be a non-empty string'
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', {
        platform: 'linux', env: {}, home: '/home/bob', envVar: '',
      }),
      'envVar must be a non-empty string'
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', {
        platform: 'linux', env: {}, home: '/home/bob', envVar: 3,
      }),
      'envVar must be a non-empty string'
    ),
    $.throwsMessage(
      () => getOsConfigDir('omphalos', {
        platform: 'linux', env: {}, home: '/home/bob', envVar: '   ',
      }),
      'envVar must be a non-empty string'
    )
  );

  // A null-prototype options object is accepted.
  $.check`a null-prototype options object is accepted`(
    $.eq(
      getOsConfigDir('omphalos', Object.assign(Object.create(null), {
        platform: 'linux', env: {}, home: '/home/bob',
      })),
      '/home/bob/.config/omphalos'
    )
  );

  // A null-prototype object and process.env are accepted.
  $.check`valid environments are accepted`(
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'linux', env: Object.create(null), home: '/home/bob',
      }),
      '/home/bob/.config/omphalos'
    ),
    // Darwin ignores env, so the host XDG_CONFIG_HOME cannot change this.
    $.eq(
      getOsConfigDir('omphalos', {
        platform: 'darwin', env: process.env, home: '/home/bob',
      }),
      '/home/bob/Library/Application Support/omphalos'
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
