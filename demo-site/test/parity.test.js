import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import util from 'node:util';

import { aegis, $ } from '@axel669/aegis';

import './aegis_setup.js';
import { getOsConfigDir } from '../../lib/index.js';
import { library, shims } from '../output/test/agordisto.js';


/******************************************************************************/


const browserGetOsConfigDir = library.getOsConfigDir;


/******************************************************************************/


export const name = 'Browser shims parity';


/******************************************************************************/


/* Read one test fixture file. */
const fixture = text => fs.readFileSync(new URL(`./fixtures/${text}`, import.meta.url), 'utf8');


/******************************************************************************/


const envInputs = [
  fixture('valid.env'),
  'A=1\nB=2\n',
  'A=\nB=2\n',
  'EMPTY=\nNEXT=value\n',
  'EMPTY=   \nNEXT=value\n',
  'A="line1\\nline2"\n',
  'A="line1\nline2"\nB=after\n',
  'A=1\r\nB=2\r\nC="x\r\ny"\r\n',
  'export FOO=bar\n',
  'export   FOO=bar\n',
  '# comment\nA=1 # tail\nB=2#tail\n',
  'SPACED = value with spaces   \n',
  'A="unclosed\nB=2\n',
  'A=\'unclosed\nB=2\n',
  'A=`unclosed',
  'A="unclosed',
  'A=noequals\nB=2\n',
  'A=${B}\nB=two\n',
  '=value\nA=1\n',
  'A==B\n',
  'A=value with # hash\n',
  '\uFEFFBOM=1\nNEXT=2\n',
  'MID=a\uFEFFb\n',
  '',
  '   \n\n',
];


/******************************************************************************/


aegis.test`util.parseEnv matches Node`(() => {
  $.check`every input produces the same result as Node 24's util.parseEnv`(
    ...envInputs.map(text => $.deepEquals(shims.parseEnv(text), util.parseEnv(text)))
  );
});


/******************************************************************************/


const parseArgOptions = {
  port: { type: 'string', short: 'p' },
  verbose: { type: 'boolean', short: 'v' },
  tag: { type: 'string', multiple: true },
  flag: { type: 'boolean', multiple: true },
  name: { type: 'string' },
  color: { type: 'string', default: 'auto' },
  quiet: { type: 'boolean', default: false },
  many: { type: 'string', multiple: true, default: ['a', 'b'] },
};

const argCases = [
  [],
  ['--port', '3000'],
  ['--port=3000'],
  ['-p', '3000'],
  ['-p3000'],
  ['-vp', '3000'],
  ['-pv'],
  ['--verbose', '--port'],
  ['--port', '--verbose'],
  ['--port'],
  ['--port', '-1'],
  ['--no-verbose'],
  ['--no-port'],
  ['--tag', 'a', '--tag=b'],
  ['--flag', '--no-flag'],
  ['--name', 'hello world'],
  ['--name', ''],
  ['--name', '--port', '3000'],
  ['positional', '--port', '80', '--nope', '--other=1', '-x'],
  ['--', '--port', '3000', 'tail'],
  ['-p', '1', '-p', '2'],
  ['--color', 'red', '--quiet'],
  ['--no-quiet'],
  ['--many', 'c'],
  ['--no-unknown'],
  ['--tag', '--port', '5'],
];


/******************************************************************************/


/* Build a parseArgs config with the shared test options and overrides. */
const parseArgsConfig = (args, extra = {}) => ({
  args,
  options: parseArgOptions,
  strict: false,
  allowPositionals: true,
  allowNegative: true,
  ...extra,
});


/******************************************************************************/


aegis.test`util.parseArgs matches Node`(() => {
  $.check`every non-strict argument list parses exactly like Node 24`(
    ...argCases.map(args => {
      const config = parseArgsConfig(args);
      return $.eq(
        JSON.stringify(shims.parseArgs(config)),
        JSON.stringify(util.parseArgs(config))
      );
    })
  );

  $.check`tokens mode matches Node`(
    ...argCases.slice(0, 12).map(args => {
      const config = parseArgsConfig(args, { tokens: true });
      return $.eq(
        JSON.stringify(shims.parseArgs(config)),
        JSON.stringify(util.parseArgs(config))
      );
    })
  );

  $.check`default values match Node`(
    $.eq(
      JSON.stringify(shims.parseArgs({
        args: [],
        options: { color: { type: 'string', default: 'auto' } },
        strict: false,
        allowPositionals: true,
      })),
      JSON.stringify(util.parseArgs({
        args: [],
        options: { color: { type: 'string', default: 'auto' } },
        strict: false,
        allowPositionals: true,
      }))
    )
  );
});


/******************************************************************************/


aegis.test`Strict parseArgs errors`(() => {
  const strictOptions = {
    port: { type: 'string', short: 'p' },
    verbose: { type: 'boolean', short: 'v' },
  };

  $.check`strict mode accepts good args and throws on bad args the same way`(
    $.deepEquals(
      shims.parseArgs({ args: ['--port', '80', '-v'], options: strictOptions, strict: true }),
      util.parseArgs({ args: ['--port', '80', '-v'], options: strictOptions, strict: true })
    ),
    $.eq(
      (() => { try { shims.parseArgs({ args: ['--port', '--verbose'], options: strictOptions, strict: true }); return 'none'; } catch { return 'throws'; } })(),
      (() => { try { util.parseArgs({ args: ['--port', '--verbose'], options: strictOptions, strict: true }); return 'none'; } catch { return 'throws'; } })()
    ),
    $.eq(
      (() => { try { shims.parseArgs({ args: ['--nope'], options: strictOptions, strict: true }); return 'none'; } catch { return 'throws'; } })(),
      (() => { try { util.parseArgs({ args: ['--nope'], options: strictOptions, strict: true }); return 'none'; } catch { return 'throws'; } })()
    )
  );
});


/******************************************************************************/


const ipCases = [
  '127.0.0.1', '0.0.0.0', '255.255.255.255', '1.2.3.256', '1.2.3', '1.2.3.4.5',
  '01.2.3.4', '1.2.3.000', '1.2.3.04', ' 127.0.0.1', '127.0.0.1 ', '1.2.3.4/24',
  '::', '::1', '2001:db8::1', 'fe80::1', 'fe80::1%eth0', 'fe80::1%', '::1%a b',
  '::1%a%2', '::%x', '1:2:3:4:5:6:7:8', '1:2:3:4:5:6:7:8:9', '1::2::3', ':::',
  '1:', '1::', '::1:', '12345::', '0000:0000:0000:0000:0000:0000:0000:0001',
  '1:2:3:4:5:6:7:8:', '1:2:3:4:5:6:7:g', '::ffff:192.0.2.1', '::ffff:192.0.2.01',
  '::ffff:0:192.0.2.1', '::1.2.3.4', '::01.2.3.4', '1:2:3:4:5:6:1.2.3.4',
  '1:2:3:4:5:6:7:1.2.3.4', '::1.2.3.4.5', '1.2.3.4::', '::ffff:255.255.255.255',
  '::ffff:256.0.0.1', '2001:db8:85a3::8a2e:370:7334', '::ffff:1.2.3.4%zone',
  '::1%eth0%x', '::1%', '::1% a', '::1%a\t', '', 'abc', 123, null, undefined,
];


/******************************************************************************/


aegis.test`net.isIP matches Node`(() => {
  $.check`every address returns the same family number as Node 24`(
    ...ipCases.map(value => $.eq(
      shims.isIP(value),
      net.isIP(value),
      `isIP(${JSON.stringify(value)})`
    ))
  );
});


/******************************************************************************/


const posixPaths = [
  '', '/', '.', '..', './a', '../a', '/a', '/a/', 'a/b', 'a//b', 'a/./b', 'a/../b',
  '/a/../../b', 'a/b/..', '/app/config.yaml', '/app/.env', '/a/b/c.txt', '.env',
  'foo.', '.bashrc', 'a/.hidden', '/a/b.tar.gz', '//network/share', '/a/..',
];

const winPaths = [
  'C:\\Users\\bob', 'C:\\Users\\bob\\', 'C:/Users/bob', 'C:\\', 'C:', 'C:foo',
  '\\srv\\omphalos', '\\srv\\omphalos\\', '/foo/bar', 'foo\\bar', 'foo/bar', '..\\foo',
  '\\\\server\\share\\omphalos', '\\\\server\\share', '\\\\server\\share\\',
  '\\\\?\\C:\\omphalos', '\\\\.\\C:\\omphalos', '\\\\?\\C:\\', '\\\\.\\C:\\',
  'C:\\Users\\bob\\file.txt', 'C:\\Users\\bob\\.env', 'C:\\a\\b.tar.gz', 'C:\\foo.',
  '\\\\?\\UNC\\server\\share\\omphalos', '\\\\server', 'C:\\a\\..\\b',
];


/******************************************************************************/


aegis.test`path.posix helpers match Node`(() => {
  $.check`parse, isAbsolute, extname and resolve agree with Node's posix path`(
    ...posixPaths.flatMap(value => [
      $.deepEquals(shims.path.posix.parse(value), path.posix.parse(value), `parse(${JSON.stringify(value)})`),
      $.eq(shims.path.posix.isAbsolute(value), path.posix.isAbsolute(value), `isAbsolute(${JSON.stringify(value)})`),
      $.eq(shims.path.posix.extname(value), path.posix.extname(value), `extname(${JSON.stringify(value)})`),
    ]),
    ...posixPaths.map(value => $.eq(
      shims.path.posix.resolve('/base', value, 'child', '.env'),
      path.posix.resolve('/base', value, 'child', '.env'),
      `resolve('/base', ${JSON.stringify(value)}, 'child', '.env')`
    )),
    $.eq(
      shims.path.posix.resolve('/app', '.env'),
      path.posix.resolve('/app', '.env')
    ),
    $.eq(
      shims.path.posix.resolve('/app', 'config.yaml'),
      path.posix.resolve('/app', 'config.yaml')
    )
  );
});


/******************************************************************************/


aegis.test`path.win32 helpers match Node`(() => {
  $.check`parse, isAbsolute and extname agree with Node's win32 path`(
    ...winPaths.flatMap(value => [
      $.deepEquals(shims.path.win32.parse(value), path.win32.parse(value), `parse(${JSON.stringify(value)})`),
      $.eq(shims.path.win32.isAbsolute(value), path.win32.isAbsolute(value), `isAbsolute(${JSON.stringify(value)})`),
      $.eq(shims.path.win32.extname(value), path.win32.extname(value), `extname(${JSON.stringify(value)})`),
    ])
  );

  $.check`resolve agrees with Node's win32 path for the forms the library uses`(
    ...([
      ['C:\\Users\\bob', 'AppData', 'Roaming', 'omphalos'],
      ['C:\\Users\\bob\\', '.config', 'omphalos'],
      ['\\\\server\\share', 'omphalos'],
      ['\\\\?\\C:\\', 'omphalos'],
      ['C:\\Users\\bob', 'AppData\\Roaming'],
      ['C:\\base', '..', 'other'],
      ['\\\\server\\share\\omphalos'],
      ['\\\\?\\C:\\omphalos'],
    ]).map(args => $.eq(
      shims.path.win32.resolve(...args),
      path.win32.resolve(...args),
      `resolve(${JSON.stringify(args)})`
    ))
  );

  $.check`relative and drive-relative forms resolve against the shim cwd /app`(
    $.eq(shims.path.win32.resolve(), '\\app'),
    $.eq(shims.path.win32.resolve('foo'), '\\app\\foo'),
    $.eq(shims.path.win32.resolve('..\\foo'), '\\foo'),
    $.eq(shims.path.win32.resolve('C:foo'), 'C:\\app\\foo'),
    $.eq(shims.path.win32.resolve('C:\\base', 'D:rel'), 'D:\\app\\rel'),
    $.eq(shims.path.win32.resolve('C:\\base', 'C:rel'), 'C:\\base\\rel'),
    $.eq(shims.path.posix.resolve('relative'), '/app/relative'),
    $.eq(shims.browserProcess.cwd(), '/app'),
    $.eq(shims.browserProcess.platform, 'linux'),
    $.eq(shims.path.win32.resolve('C:\\base', ''), 'C:\\base')
  );
});


/******************************************************************************/


aegis.test`inspect matches Node for common values`(() => {
  const options = {
    depth: 1,
    breakLength: Infinity,
    compact: true,
    maxArrayLength: 10,
    maxStringLength: 80,
  };

  const values = [
    { a: 1, b: 'x' },
    [1, 'x', true, null],
    { a: { b: { c: 1 } } },
    { a: [1, 2, 3], b: 'two' },
    new Date('2020-01-02T03:04:05.000Z'),
    /ab+c/gi,
    new Map([['a', 1]]),
    new Set([1, 'two']),
    { 'not-valid': 1, _ok: 2, $also: 3 },
    'line\nbreak',
    -0,
    123n,
  ];

  $.check`inspect() returns the same strings as Node's util.inspect`(
    ...values.map(value => $.eq(
      shims.inspect(value, options),
      util.inspect(value, options),
      `inspect(${String(value)})`
    ))
  );

  const optionSets = [
    { depth: 1, breakLength: Infinity, compact: true, maxArrayLength: 10, maxStringLength: 80 },
    { depth: 2, compact: true, breakLength: Infinity, maxArrayLength: 100, maxStringLength: 10000 },
    { depth: 2, compact: 3, breakLength: 80, maxArrayLength: 100, maxStringLength: 10000 },
    { depth: 2, compact: 2, breakLength: 80, maxArrayLength: 100, maxStringLength: 10000 },
    { depth: 3, compact: true, breakLength: 30, maxArrayLength: 100, maxStringLength: 12 },
    { depth: 2, compact: false, breakLength: 80, maxArrayLength: 3, maxStringLength: 20 },
    { depth: 4, compact: 1, breakLength: Infinity, maxArrayLength: 100, maxStringLength: 100 },
    { depth: 2, breakLength: 20, compact: 2, maxArrayLength: 20, maxStringLength: 20 },
    { depth: 1, breakLength: 30, compact: 1, maxArrayLength: 10, maxStringLength: 80 },
    { depth: 1, breakLength: 80, compact: 2, maxArrayLength: 10, maxStringLength: 80 },
    { depth: 0, breakLength: 80, compact: 3, maxArrayLength: 10, maxStringLength: 20 },
  ];
  const optionValues = [
    ...values,
    [[], {}, new Map(), new Set()],
    { a: [] },
    { a: {} },
    { a: new Map() },
    { a: new Set() },
    { a: { b: {}, c: [], d: new Map(), e: new Set() } },
    { alpha: 'one two three four', beta: 'five six seven eight', gamma: 'nine ten eleven twelve' },
    ['a'.repeat(40), 'b'.repeat(40)],
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    new Map(Array.from({ length: 10 }, (_, index) => [`key${index}`, index])),
    new Set(Array.from({ length: 8 }, (_, index) => `item${index}`)),
    { a: 1, b: { c: 2, d: { e: 3 } } },
    { short: 1, long: [1, 2, 3, 4, 5, 6], nested: { x: 'y' } },
    'abcdefghij',
    "it's a long string here",
  ];

  $.check`compact, breakLength, maxStringLength and grouping match Node`(
    ...optionSets.flatMap(set => optionValues.map(value => $.eq(
      shims.inspect(value, set),
      util.inspect(value, set),
      `inspect(${String(value)}, ${JSON.stringify(set)})`
    )))
  );
});


/******************************************************************************/


aegis.test`getOsConfigDir works through the path shims`(() => {
  const cases = [
    ['linux', { platform: 'linux', env: {}, home: '/home/bob' }],
    ['linux XDG', { platform: 'linux', env: { XDG_CONFIG_HOME: '/xdg/config' }, home: '/home/bob' }],
    ['linux relative XDG', { platform: 'linux', env: { XDG_CONFIG_HOME: 'relative' }, home: '/home/bob' }],
    ['linux named', { platform: 'linux', env: { OMPHALOS_CONFIG_DIR: '/srv/omphalos/' }, home: '/home/bob', envVar: 'OMPHALOS_CONFIG_DIR' }],
    ['darwin', { platform: 'darwin', env: {}, home: '/Users/bob' }],
    ['win32 APPDATA', { platform: 'win32', env: { APPDATA: 'C:\\Users\\bob\\AppData\\Roaming' }, home: 'C:\\Users\\bob' }],
    ['win32 fallback', { platform: 'win32', env: {}, home: 'C:\\Users\\bob' }],
    ['win32 relative APPDATA', { platform: 'win32', env: { APPDATA: 'relative\\config' }, home: 'C:\\Users\\bob' }],
    ['win32 named drive', { platform: 'win32', env: { OMPHALOS_CONFIG_DIR: 'C:\\ProgramData\\omphalos' }, home: 'C:\\Users\\bob', envVar: 'OMPHALOS_CONFIG_DIR' }],
    ['win32 named UNC', { platform: 'win32', env: { OMPHALOS_CONFIG_DIR: '\\\\server\\share\\omphalos' }, home: 'C:\\Users\\bob', envVar: 'OMPHALOS_CONFIG_DIR' }],
    ['win32 named extended', { platform: 'win32', env: { OMPHALOS_CONFIG_DIR: '\\\\?\\C:\\omphalos' }, home: 'C:\\Users\\bob', envVar: 'OMPHALOS_CONFIG_DIR' }],
    ['win32 named device', { platform: 'win32', env: { OMPHALOS_CONFIG_DIR: '\\\\.\\C:\\omphalos' }, home: 'C:\\Users\\bob', envVar: 'OMPHALOS_CONFIG_DIR' }],
    ['win32 named root only', { platform: 'win32', env: { OMPHALOS_CONFIG_DIR: '\\srv\\omphalos' }, home: 'C:\\Users\\bob', envVar: 'OMPHALOS_CONFIG_DIR' }],
  ];

  $.check`the bundled library returns the same directory as the Node library`(
    ...cases.map(([label, options]) => $.eq(
      browserGetOsConfigDir('omphalos', options),
      getOsConfigDir('omphalos', options),
      label
    ))
  );

  $.check`the bundled defaults follow the shim process (linux, /home/demo)`(
    $.eq(browserGetOsConfigDir('omphalos'), '/home/demo/.config/omphalos')
  );
});


/******************************************************************************/


aegis.test`Shims follow the selected platform`(() => {
  const cases = [
    {
      platform: 'win32',
      env: { APPDATA: 'D:\\Config', APP_DIR: 'D:\\override\\' },
      cwd: 'C:\\app',
      home: 'C:\\Users\\demo',
      resolved: 'C:\\app\\config.json5',
      absolute: 'C:\\x',
      relative: 'relative\\x',
      configDir: 'D:\\Config\\omphalos',
      overrideDir: 'D:\\override',
    },
    {
      platform: 'darwin',
      env: { APP_DIR: '/override/' },
      cwd: '/app',
      home: '/Users/demo',
      resolved: '/app/config.json5',
      absolute: '/x',
      relative: 'C:\\x',
      configDir: '/Users/demo/Library/Application Support/omphalos',
      overrideDir: '/override',
    },
    {
      platform: 'linux',
      env: { XDG_CONFIG_HOME: '/xdg', APP_DIR: '/override/' },
      cwd: '/app',
      home: '/home/demo',
      resolved: '/app/config.json5',
      absolute: '/x',
      relative: 'C:\\x',
      configDir: '/xdg/omphalos',
      overrideDir: '/override',
    },
  ];

  try {
    for (const entry of cases) {
      shims.setPlatform(entry.platform);
      shims.setEnvironment(entry.env);

      $.check`${entry.platform} shims use matching folders, paths and environment`(
        $.eq(shims.browserProcess.platform, entry.platform),
        $.eq(shims.browserProcess.cwd(), entry.cwd),
        $.eq(shims.os.homedir(), entry.home),
        $.eq(shims.path.resolve('config.json5'), entry.resolved),
        $.eq(shims.path.isAbsolute(entry.absolute), true),
        $.eq(shims.path.isAbsolute(entry.relative), false),
        $.eq(browserGetOsConfigDir('omphalos'), entry.configDir),
        $.eq(browserGetOsConfigDir('omphalos', { envVar: 'APP_DIR' }), entry.overrideDir)
      );
    }
  }
  finally {
    // Restore the default simulated platform and empty environment.
    shims.setPlatform('linux');
    shims.setEnvironment({});
  }

  $.check`the platform reset returns the shims to Linux and an empty env`(
    $.eq(shims.browserProcess.platform, 'linux'),
    $.eq(shims.browserProcess.cwd(), '/app'),
    $.eq(shims.os.homedir(), '/home/demo'),
    $.eq(Object.keys(shims.browserProcess.env).length, 0)
  );
});


/******************************************************************************/
