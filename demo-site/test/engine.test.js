import { aegis, $ } from '@axel669/aegis';

import './aegis_setup.js';

import {
  evaluateSchema,
  loadInputs,
  snapshotConfig,
  evaluateExpression,
  virtualFilesFor,
  rowsToEnv,
  detectPlatform,
  resolvePlatform,
  SchemaError,
  WORKSPACE_STORAGE_KEY,
  restoreInputs,
  restoreWorkspace,
  sampleInputs,
  readWorkspace,
  writeWorkspace,
} from '../output/test/agordisto.js';


/******************************************************************************/


export const name = 'Bundled browser runtime smoke tests';


/******************************************************************************/


/* A small schema owned by the tests, so edits to the bundled examples do not
 * change the smoke test results. */
const TEST_SCHEMA = `return defineConfig({
  app: {
    name: { type: 'string', default: 'Test App', env: 'APP_NAME', arg: 'name' },
    port: { type: 'port', env: 'PORT', arg: 'port', short: 'p', default: 3000 },
  },
  mode: { type: 'enum', values: ['dev', 'prod'], default: 'dev', env: 'MODE' },
  tags: { type: 'array', items: 'string', default: ['one'], env: 'TAGS' },
  token: { type: 'string', default: 'test-secret', sensitive: true, env: 'TOKEN' },
  greeting: { type: 'string', default: ({ get }) => 'hello ' + get('app.name') },
});`;


/* Build one load call from the test inputs, with no host files or environment
 * unless the test asks for them. */
const testInputs = (config, overrides = {}) => ({
  config,
  platform: 'linux',
  envRows: [],
  dotenvEnabled: false,
  dotenvContent: '',
  configEnabled: false,
  configFormat: 'json5',
  configContent: '',
  cliText: '',
  parseCli: true,
  strict: 'error',
  expandEnv: false,
  ...overrides,
});


/* Find one field result by its dotted path. */
const fieldOf = (result, path) => result.fields.find(field => field.path === path);


/* Run a function and return its value or the thrown error. */
const caught = fn => {
  try {
    return { value: fn(), error: null };
  }
  catch (error) {
    return { value: undefined, error };
  }
};


/******************************************************************************/


aegis.test`Test schema loads every layer`(() => {
  const config = evaluateSchema(TEST_SCHEMA);
  const result = loadInputs(testInputs(config, {
    envRows: [
      { name: 'PORT', value: '8080' },
      { name: 'APP_NAME', value: 'From Env' },
    ],
    dotenvEnabled: true,
    dotenvContent: 'APP_NAME=from-dotenv\nTAGS=file,dotenv\nTOKEN=demo-secret-token\n',
    configEnabled: true,
    configFormat: 'json5',
    configContent: "{ app: { name: 'From File', port: 4000 }, mode: 'prod' }",
    cliText: '--name "From CLI" -p 9000',
  }));

  $.check`the test schema loads every layer without errors or warnings`(
    $.eq(result.ok, true, result.error?.message),
    $.eq(result.error, null),
    $.eq(result.warnings.length, 0, result.warnings.join('\n')),
    $.eq(result.describe.length, 6)
  );

  $.check`the command line beats the environment and files`(
    $.eq(fieldOf(result, 'app.name').value, 'From CLI'),
    $.eq(fieldOf(result, 'app.name').source, 'cli:--name'),
    $.eq(fieldOf(result, 'app.port').value, 9000),
    $.eq(fieldOf(result, 'app.port').source, 'cli:--port')
  );

  $.check`the file and .env layers supply values`(
    $.eq(fieldOf(result, 'mode').value, 'prod'),
    $.eq(fieldOf(result, 'mode').source, 'file:config.json5'),
    $.deepEquals(fieldOf(result, 'tags').value, ['file', 'dotenv']),
    $.eq(fieldOf(result, 'tags').source, 'env:TAGS')
  );

  $.check`the dynamic default and sensitive field work through the bundle`(
    $.eq(fieldOf(result, 'greeting').value, 'hello From CLI'),
    $.eq(fieldOf(result, 'greeting').source, 'dynamic'),
    $.eq(fieldOf(result, 'token').sensitive, true),
    $.eq(fieldOf(result, 'token').value, '[REDACTED]'),
    $.eq(JSON.stringify(result.dump).includes('demo-secret-token'), false),
    $.eq(result.sampleConfig.app.port, 3000),
    $.eq(result.sampleConfig.token, '[REDACTED]')
  );
});


/******************************************************************************/


aegis.test`Validation and parse errors are structured`(() => {
  const config = evaluateSchema(TEST_SCHEMA);

  const missing = loadInputs(testInputs(evaluateSchema(`return defineConfig({
    needed: { type: 'string' },
  });`)));
  $.check`a missing required field is reported`(
    $.eq(missing.ok, false),
    $.eq(missing.error.name, 'ConfigValidationError'),
    $.eq(missing.error.errors.some(entry => entry.path === 'needed' && entry.code === 'missing'), true)
  );

  const badPort = loadInputs(testInputs(config, {
    envRows: [{ name: 'PORT', value: 'not-a-port' }],
  }));
  $.check`an invalid value reports its path and source`(
    $.eq(badPort.ok, false),
    $.eq(badPort.error.errors.length, 1),
    $.eq(badPort.error.errors[0].path, 'app.port'),
    $.eq(badPort.error.errors[0].source, 'env:PORT'),
    $.eq(badPort.error.errors[0].code, 'invalid')
  );

  const badConfig = loadInputs(testInputs(config, {
    configEnabled: true,
    configFormat: 'json',
    configContent: '{ "app": [unclosed',
  }));
  $.check`a broken config file reports a parse error`(
    $.eq(badConfig.ok, false),
    $.eq(
      badConfig.error.errors.some(entry => entry.code === 'parse' && entry.source === 'file:config.json'),
      true
    )
  );

  const badCli = loadInputs(testInputs(config, {
    cliText: '--name "unclosed',
  }));
  $.check`an unclosed command line quote is reported`(
    $.eq(badCli.ok, false),
    $.eq(badCli.error.name, 'ArgumentError'),
    $.eq(badCli.error.message.includes('Unclosed'), true)
  );

  const badSchema = caught(() => evaluateSchema('return 42;'));
  $.check`invalid schema code reports an error`(
    $.eq(badSchema.error instanceof SchemaError, true),
    $.eq(badSchema.error?.message.includes('return a Config'), true)
  );
});


/******************************************************************************/


aegis.test`Console expressions`(() => {
  const config = evaluateSchema(`return defineConfig({
    count: { type: 'integer', default: 1 },
    label: { type: 'string', default: 'start' },
    secret: { type: 'string', default: 'console-secret', sensitive: true },
  });`);
  $.eq(loadInputs(testInputs(config)).ok, true);

  const getCount = evaluateExpression("get('count')", config);
  $.check`get returns a loaded value`(
    $.eq(getCount.ok, true, getCount.error?.message),
    $.eq(getCount.display, '1')
  );

  const setCount = evaluateExpression("set('count', 5)", config);
  $.check`set updates the config and keeps secrets redacted`(
    $.eq(setCount.ok, true, setCount.error?.message),
    $.eq(setCount.display.includes('5'), true),
    $.eq(setCount.display.includes('console-secret'), false),
    $.eq(evaluateExpression("get('count')", config).display, '5')
  );

  const snapshot = snapshotConfig(config, []);
  $.check`the snapshot shows the changed value`(
    $.eq(snapshot.ok, true, snapshot.error?.message),
    $.eq(fieldOf(snapshot, 'count').value, 5),
    $.eq(snapshot.sampleConfig.count, 1),
    $.eq(snapshot.sampleConfig.secret, '[REDACTED]')
  );

  const badSet = evaluateExpression("set('count', 'nope')", config);
  $.check`a failed set reports an error and keeps the old value`(
    $.eq(badSet.ok, false),
    $.eq(typeof badSet.error?.message, 'string'),
    $.eq(evaluateExpression("get('count')", config).display, '5')
  );

  const unknown = evaluateExpression('doesNotExist()', config);
  $.check`bad expressions return errors instead of throwing`(
    $.eq(unknown.ok, false),
    $.eq(unknown.error.name, 'ReferenceError'),
    $.eq(evaluateExpression('   ', config).error.name, 'InputError'),
    $.eq(evaluateExpression("get('count'", config).error.name, 'SyntaxError')
  );

  $.check`comments and multiple statements work like a REPL`(
    $.eq(evaluateExpression("get('count') // current", config).display, '5'),
    $.eq(evaluateExpression("const current = get('count');\ncurrent + 1;", config).display, '6'),
    $.eq(evaluateExpression('dump()', config).ok, true),
    $.eq(evaluateExpression("source('label')", config).display, '"default"')
  );
});


/******************************************************************************/


aegis.test`resolve builds paths in schemas and the console`(() => {
  const config = evaluateSchema(`
    const configDir = getOsConfigDir('my-app');
    return defineConfig({
      storageFile: {
        type: 'string',
        default: () => resolve(configDir, 'storage.json'),
      },
      nested: {
        type: 'string',
        default: () => resolve('config', 'part', 'app.json'),
      },
    });
  `);
  const result = loadInputs(testInputs(config));

  $.check`resolve works as a schema global`(
    $.eq(result.ok, true, result.error?.message),
    $.eq(fieldOf(result, 'storageFile').value, '/home/demo/.config/my-app/storage.json'),
    $.eq(fieldOf(result, 'nested').value, '/app/config/part/app.json')
  );

  const direct = evaluateExpression("resolve('/srv', 'app.json')", config);
  const absolute = evaluateExpression("resolve('/srv', 'base', '/other', 'app.json')", config);
  $.check`resolve works in the console`(
    $.eq(direct.ok, true, direct.error?.message),
    $.eq(direct.value, '/srv/app.json'),
    $.eq(absolute.value, '/other/app.json')
  );
});


/******************************************************************************/


aegis.test`Platform detection resolves Auto and overrides`(() => {
  $.check`user-agent client hints win when present`(
    $.eq(detectPlatform({ userAgentData: { platform: 'Windows' } }), 'win32'),
    $.eq(detectPlatform({ userAgentData: { platform: 'macOS' } }), 'darwin'),
    $.eq(detectPlatform({ userAgentData: { platform: 'Linux' } }), 'linux'),
    $.eq(detectPlatform({ userAgentData: { platform: 'Chrome OS' } }), 'linux'),
    $.eq(detectPlatform({ userAgentData: { platform: 'Android' } }), 'linux')
  );

  $.check`platform names and user-agent text are fallbacks`(
    $.eq(detectPlatform({ platform: 'Win32' }), 'win32'),
    $.eq(detectPlatform({ platform: 'MacIntel' }), 'darwin'),
    $.eq(detectPlatform({ platform: 'Linux x86_64' }), 'linux'),
    $.eq(detectPlatform({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }), 'win32'),
    $.eq(detectPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }), 'darwin'),
    $.eq(detectPlatform({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }), 'linux'),
    $.eq(detectPlatform({}), 'linux'),
    $.eq(detectPlatform(null), 'linux')
  );

  $.check`a concrete choice beats browser detection`(
    $.eq(resolvePlatform('auto', { platform: 'MacIntel' }), 'darwin'),
    $.eq(resolvePlatform('win32', { platform: 'MacIntel' }), 'win32'),
    $.eq(resolvePlatform('linux', { platform: 'Win32' }), 'linux'),
    $.eq(resolvePlatform('darwin', { platform: 'Win32' }), 'darwin')
  );
});


/******************************************************************************/


aegis.test`Platform selection drives virtual files, resolve and getOsConfigDir`(() => {
  const schema = `const configDir = getOsConfigDir('my-app');
return defineConfig({
  configDir: { type: 'string', default: configDir },
  storageFile: { type: 'string', default: () => resolve(configDir, 'storage.json') },
  nested: { type: 'string', default: () => resolve('config', 'app.json') },
});`;
  const cases = [
    { platform: 'linux', cwd: '/app', root: '/home/demo/.config/my-app', nested: '/app/config/app.json', files: ['/app/config.json5', '/app/.env'] },
    { platform: 'darwin', cwd: '/app', root: '/Users/demo/Library/Application Support/my-app', nested: '/app/config/app.json', files: ['/app/config.json5', '/app/.env'] },
    { platform: 'win32', cwd: 'C:\\app', root: 'C:\\Users\\demo\\AppData\\Roaming\\my-app', nested: 'C:\\app\\config\\app.json', files: ['C:\\app\\config.json5', 'C:\\app\\.env'] },
  ];

  for (const entry of cases) {
    const config = evaluateSchema(schema, { platform: entry.platform });
    const result = loadInputs(testInputs(config, { platform: entry.platform }));
    const separator = entry.platform === 'win32' ? '\\' : '/';
    const storage = `${entry.root}${separator}storage.json`;
    const built = virtualFilesFor({
      platform: entry.platform,
      configEnabled: true,
      configFormat: 'json5',
      configContent: '{}',
      dotenvEnabled: true,
      dotenvName: '.env',
      dotenvContent: 'A=1',
    });

    $.check`${entry.platform} builds paths and virtual files with the right shims`(
      $.eq(result.ok, true, result.error?.message),
      $.eq(fieldOf(result, 'configDir').value, entry.root),
      $.eq(fieldOf(result, 'storageFile').value, storage),
      $.eq(fieldOf(result, 'nested').value, entry.nested),
      $.eq(evaluateExpression("resolve('config', 'app.json')", config).value, entry.nested),
      $.eq(built.cwd, entry.cwd),
      $.deepEquals(Object.keys(built.virtualFiles).sort(), entry.files.slice().sort())
    );
  }
});


/******************************************************************************/


aegis.test`Environment rows feed getOsConfigDir envVar`(() => {
  const schema = `const fromSchema = getOsConfigDir('app-name', { envVar: 'SOME_VAR' });
return defineConfig({
  fromSchema: { type: 'string', default: fromSchema },
  fromDefault: { type: 'string', default: () => getOsConfigDir('app-name', { envVar: 'SOME_VAR' }) },
});`;
  const cases = [
    { platform: 'linux', value: '/override/', expected: '/override' },
    { platform: 'darwin', value: '/override/', expected: '/override' },
    { platform: 'win32', value: 'C:\\override\\', expected: 'C:\\override' },
  ];

  for (const entry of cases) {
    const envRows = [{ name: 'SOME_VAR', value: entry.value }];
    const env = rowsToEnv(envRows);
    const config = evaluateSchema(schema, { platform: entry.platform, env });
    const result = loadInputs(testInputs(config, { platform: entry.platform, envRows }));

    $.check`${entry.platform} envVar from the environment rows takes effect`(
      $.eq(result.ok, true, result.error?.message),
      $.eq(fieldOf(result, 'fromSchema').value, entry.expected),
      $.eq(fieldOf(result, 'fromDefault').value, entry.expected),
      $.eq(evaluateExpression("getOsConfigDir('app-name', { envVar: 'SOME_VAR' })", config).value, entry.expected)
    );
  }

  const schemaDefault = `return defineConfig({
  configDir: { type: 'string', default: () => getOsConfigDir('app-name', { envVar: 'SOME_VAR' }) },
  xdgDir: { type: 'string', default: () => getOsConfigDir('app-name') },
});`;
  const config = evaluateSchema(schemaDefault, { platform: 'linux', env: {} });
  const result = loadInputs(testInputs(config, {
    platform: 'linux',
    envRows: [
      { name: 'SOME_VAR', value: '/override/' },
      { name: 'XDG_CONFIG_HOME', value: '/xdg' },
    ],
  }));

  $.check`dynamic defaults see the environment rows too`(
    $.eq(result.ok, true, result.error?.message),
    $.eq(fieldOf(result, 'configDir').value, '/override'),
    $.eq(fieldOf(result, 'xdgDir').value, '/xdg/app-name')
  );
});


/******************************************************************************/


aegis.test`Dynamic Paths example works on every platform`(() => {
  const dynamic = sampleInputs('dynamicPaths');
  const cases = [
    { platform: 'linux', root: '/home/demo/.config/agordisto-demo' },
    { platform: 'darwin', root: '/Users/demo/Library/Application Support/agordisto-demo' },
    { platform: 'win32', root: 'C:\\Users\\demo\\AppData\\Roaming\\agordisto-demo' },
  ];

  for (const entry of cases) {
    const config = evaluateSchema(dynamic.schemaCode, { platform: entry.platform });
    const result = loadInputs(testInputs(config, { ...dynamic, platform: entry.platform }));
    const separator = entry.platform === 'win32' ? '\\' : '/';

    $.check`${entry.platform} derives every path with resolve()`(
      $.eq(result.ok, true, result.error?.message),
      $.eq(fieldOf(result, 'paths.configDir').value, entry.root),
      $.eq(fieldOf(result, 'paths.cacheDir').value, `${entry.root}${separator}cache`),
      $.eq(fieldOf(result, 'paths.logFile').value, `${entry.root}${separator}logs${separator}app.log`),
      $.eq(
        fieldOf(result, 'paths.storageFile').value,
        `${entry.root}${separator}cache${separator}data${separator}dynamic-paths-demo.json`
      )
    );
  }

  const linuxConfig = evaluateSchema(dynamic.schemaCode, { platform: 'linux' });
  const overridden = loadInputs(testInputs(linuxConfig, {
    ...dynamic,
    platform: 'linux',
    envRows: [...dynamic.envRows, { name: 'APP_CONFIG_DIR', value: '/override/' }],
  }));

  $.check`a POSIX override with a trailing slash is accepted`(
    $.eq(overridden.ok, true, overridden.error?.message),
    $.eq(fieldOf(overridden, 'paths.configDir').value, '/override/'),
    $.eq(fieldOf(overridden, 'paths.cacheDir').value, '/override/cache'),
    $.eq(fieldOf(overridden, 'paths.storageFile').value, '/override/cache/data/dynamic-paths-demo.json')
  );

  const windowsConfig = evaluateSchema(dynamic.schemaCode, { platform: 'win32' });
  const windowsOverride = loadInputs(testInputs(windowsConfig, {
    ...dynamic,
    platform: 'win32',
    envRows: [...dynamic.envRows, { name: 'APP_CONFIG_DIR', value: 'D:/Paths/App/' }],
  }));

  $.check`a Windows override with forward slashes is accepted`(
    $.eq(windowsOverride.ok, true, windowsOverride.error?.message),
    $.eq(fieldOf(windowsOverride, 'paths.configDir').value, 'D:/Paths/App/'),
    $.eq(fieldOf(windowsOverride, 'paths.cacheDir').value, 'D:\\Paths\\App\\cache')
  );

  for (const platform of ['linux', 'win32']) {
    const bad = loadInputs(testInputs(evaluateSchema(dynamic.schemaCode, { platform }), {
      ...dynamic,
      platform,
      envRows: [{ name: 'APP_CONFIG_DIR', value: 'relative/path' }],
    }));

    $.check`${platform} rejects a relative configDir and names it`(
      $.eq(bad.ok, false),
      $.eq(
        bad.error.errors.some(entry => entry.path === 'paths.configDir' && entry.code === 'invalid'),
        true
      )
    );
  }
});


/******************************************************************************/


aegis.test`Schema helpers are scoped to one evaluation`(() => {
  const schema = `
    registerType('lower', {
      coerce: value => typeof value === 'string' ? value.toLowerCase() : value,
      validate: value => /^[a-z]+$/.test(value) || 'expected lowercase letters',
    });
    registerParser('yaml', text => ({ tag: text.trim() }));
    const env = loadEnv('.env');
    return defineConfig({
      tag: { type: 'lower', default: 'test' },
      from_env: { type: 'string', default: env.parsed.FROM_ENV ?? 'missing' },
    });
  `;
  const config = evaluateSchema(schema, { files: { '/app/.env': 'FROM_ENV=hello\n' } });
  const result = loadInputs(testInputs(config, {
    configEnabled: true,
    configFormat: 'yaml',
    configContent: 'FROMFILE',
  }));

  $.check`registerType, registerParser and loadEnv work in one evaluation`(
    $.eq(result.ok, true, result.error?.message),
    $.eq(fieldOf(result, 'tag').value, 'fromfile'),
    $.eq(fieldOf(result, 'tag').source, 'file:config.yaml'),
    $.eq(fieldOf(result, 'from_env').value, 'hello'),
    $.eq(fieldOf(result, 'from_env').source, 'default')
  );

  const leaked = caught(() => evaluateSchema("return defineConfig({ other: { type: 'lower' } });", { files: {} }));
  $.check`a per-evaluation registration does not leak`(
    $.eq(leaked.error instanceof SchemaError, true),
    $.eq(leaked.error?.message.includes('lower'), true)
  );
});


/******************************************************************************/


aegis.test`App Config example and first-load workspace`(() => {
  const storage = {
    getItem: () => null,
    setItem: () => {},
  };
  const workspace = readWorkspace(storage);
  const active = workspace.items.find(item => item.id === workspace.activeId);

  $.check`first load opens the App Config example`(
    $.eq(active?.sample, 'appConfig'),
    $.eq(active?.name, 'App Config Example'),
    $.eq(workspace.items.some(item => item.sample === 'json'), true),
    $.eq(workspace.items.some(item => item.sample === 'yaml'), true)
  );

  const inputs = sampleInputs('appConfig');
  const result = loadInputs(testInputs(evaluateSchema(inputs.schemaCode), inputs));
  $.check`the App Config example loads its config file, .env and dynamic path`(
    $.eq(result.ok, true, result.error?.message),
    $.eq(fieldOf(result, 'storageFile').value, '/home/demo/.config/my-app/storage.json'),
    $.eq(fieldOf(result, 'storageFile').source, 'dynamic'),
    $.eq(fieldOf(result, 'port').value, 8080),
    $.eq(fieldOf(result, 'port').source, 'file:config.json5'),
    $.eq(fieldOf(result, 'logging.level').value, 'debug'),
    $.eq(fieldOf(result, 'logging.level').source, 'file:config.json5'),
    $.eq(fieldOf(result, 'apiKey').value, '[REDACTED]'),
    $.eq(fieldOf(result, 'apiKey').source, 'env:API_KEY')
  );

  const json = sampleInputs('json');
  const jsonResult = loadInputs(testInputs(evaluateSchema(json.schemaCode), json));
  const yaml = sampleInputs('yaml');
  const yamlResult = loadInputs(testInputs(evaluateSchema(yaml.schemaCode), yaml));
  $.check`the JSON and YAML examples keep their own inputs`(
    $.eq(jsonResult.ok, true, jsonResult.error?.message),
    $.eq(fieldOf(jsonResult, 'app.name').value, 'From the command line'),
    $.eq(fieldOf(jsonResult, 'server.port').source, 'env:PORT'),
    $.eq(yamlResult.ok, true, yamlResult.error?.message),
    $.eq(fieldOf(yamlResult, 'server.port').source, 'env:PORT'),
    $.eq(fieldOf(yamlResult, 'timeout').source, 'env:TIMEOUT')
  );
});


/******************************************************************************/


aegis.test`Saved state round-trips`(() => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };

  const fresh = readWorkspace(storage);
  $.check`empty storage returns a valid workspace`(
    $.gte(fresh.items.length, 1),
    $.eq(fresh.items.some(item => item.id === fresh.activeId), true)
  );

  const inputs = {
    schemaCode: 'return defineConfig({ value: { type: "string", default: "saved" } });',
    envRows: [{ name: 'TEST_VALUE', value: 'from env' }],
    dotenvEnabled: false,
    dotenvContent: 'TEST_VALUE=from dotenv\n',
    configEnabled: true,
    configFormat: 'json5',
    configContent: '{ value: "from file" }',
    cliText: '--value from-cli',
    parseCli: true,
    strict: 'error',
    expandEnv: false,
  };
  const workspace = {
    version: 1,
    activeId: 'saved_2',
    items: [
      { id: 'saved_1', name: 'First', createdAt: 10, updatedAt: 20, inputs },
      {
        id: 'saved_2',
        name: 'Second',
        createdAt: 30,
        updatedAt: 40,
        inputs: { ...inputs, cliText: '--value second' },
      },
    ],
  };

  $.check`workspace writes and reads round-trip`(
    $.eq(writeWorkspace(workspace, storage), true),
    $.eq(values.has(WORKSPACE_STORAGE_KEY), true),
    $.deepEquals(readWorkspace(storage), restoreWorkspace(workspace))
  );

  const stored = readWorkspace(storage);
  $.check`each saved item keeps its own inputs`(
    $.eq(stored.activeId, 'saved_2'),
    $.deepEquals(stored.items[0].inputs, restoreInputs(inputs)),
    $.eq(stored.items[1].inputs.cliText, '--value second')
  );

  values.set(WORKSPACE_STORAGE_KEY, '{broken');
  const afterBroken = readWorkspace(storage);
  $.check`broken saved data falls back to a valid workspace`(
    $.gte(afterBroken.items.length, 1),
    $.eq(afterBroken.items.some(item => item.id === afterBroken.activeId), true),
    $.eq(afterBroken.items.every(item => typeof item.inputs.schemaCode === 'string'), true)
  );

  values.set(WORKSPACE_STORAGE_KEY, JSON.stringify({
    version: 1,
    activeId: 'gone',
    items: [
      { id: 'kept', name: '  Kept  ', inputs: { ...inputs, schemaCode: 42, envRows: 'no' } },
      { id: '', name: 'Bad', inputs },
      null,
    ],
  }));
  const cleaned = readWorkspace(storage);
  $.check`bad items and fields are cleaned on read`(
    $.eq(cleaned.items.length, 1),
    $.eq(cleaned.activeId, 'kept'),
    $.eq(cleaned.items[0].name, 'Kept'),
    $.eq(typeof cleaned.items[0].inputs.schemaCode, 'string'),
    $.eq(Array.isArray(cleaned.items[0].inputs.envRows), true),
    $.eq(cleaned.items[0].inputs.cliText, '--value from-cli')
  );

  $.check`saved storage failures are reported without throwing`(
    $.eq(writeWorkspace(workspace, {
      getItem: () => null,
      setItem: () => {
        throw new Error('full');
      },
    }), false),
    $.eq(readWorkspace({
      getItem: () => {
        throw new Error('blocked');
      },
    }).items.length >= 1, true)
  );
});


/******************************************************************************/
