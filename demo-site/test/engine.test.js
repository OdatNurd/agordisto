import { aegis, $ } from '@axel669/aegis';

import './aegis_setup.js';

import {
  evaluateSchema,
  loadInputs,
  snapshotConfig,
  evaluateExpression,
  tokenizeArguments,
  rowsToEnv,
  SchemaError,
  schemaParsers,
  libraryVersion,
  iniParser,
  WORKSPACE_STORAGE_KEY,
  SAMPLES,
  FORMATS,
  defaultInputs,
  sampleInputs,
  emptyInputs,
  restoreInputs,
  restoreWorkspace,
  readWorkspace,
  writeWorkspace,
  createItem,
  createWorkspace,
  emptyWorkspace,
  copyName,
  untitledName,
  activateExample,
  renameName,
  EMPTY_SCHEMA_CODE,
  DEFAULT_SCHEMA_CODE,
  DEFAULT_ENV_ROWS,
  DEFAULT_DOTENV,
  DEFAULT_CONFIG_TEXT,
  DEFAULT_CONFIG_FORMAT,
  DEFAULT_CLI_TEXT,
  DEFAULT_LOAD_OPTIONS,
} from '../output/test/agordisto.js';


/******************************************************************************/


export const name = 'Bundled browser runtime';


/******************************************************************************/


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


/* Build the default input options for a load, with optional overrides. */
const baseOptions = (config, overrides = {}) => ({
  config,
  envRows: DEFAULT_ENV_ROWS.map(row => ({ ...row })),
  dotenvEnabled: true,
  dotenvContent: DEFAULT_DOTENV,
  configEnabled: true,
  configFormat: DEFAULT_CONFIG_FORMAT,
  configContent: DEFAULT_CONFIG_TEXT,
  cliText: DEFAULT_CLI_TEXT,
  strict: DEFAULT_LOAD_OPTIONS.strict,
  parseCli: DEFAULT_LOAD_OPTIONS.parseCli,
  expandEnv: DEFAULT_LOAD_OPTIONS.expandEnv,
  ...overrides,
});


/******************************************************************************/


/* Find one field result by its dotted path. */
const fieldOf = (result, path) => result.fields.find(field => field.path === path);


/******************************************************************************/


/* Tokenize one INI line with a minimal CodeMirror stream. */
function iniTokens(line) {
  const state = iniParser.startState();
  let pos = 0;
  const stream = {
    string: line,
    get pos() {
      return pos;
    },
    set pos(value) {
      pos = value;
    },
    sol: () => pos === 0,
    eol: () => pos >= line.length,
    skipToEnd() {
      pos = line.length;
    },
    match(pattern) {
      const found = pattern.exec(line.slice(pos));
      if (found === null) {
        return null;
      }
      pos += found[0].length;
      return found;
    },
  };
  const tokens = [];

  while (pos < line.length) {
    const start = pos;
    const token = iniParser.token(stream, state);
    if (pos === start) {
      pos += 1;
      continue;
    }
    if (token !== null) {
      tokens.push([line.slice(start, pos), token]);
    }
  }

  return tokens;
}


/******************************************************************************/


aegis.test`Library version`(() => {
  $.check`the build inlines a real version string`(
    $.eq(typeof libraryVersion, 'string'),
    $.eq(/^\d+\.\d+\.\d+/.test(libraryVersion), true)
  );
});


/******************************************************************************/


aegis.test`Default example loads every layer`(() => {
  const config = evaluateSchema(DEFAULT_SCHEMA_CODE);
  $.check`schema evaluation returns a Config`(
    $.eq(typeof config.load, 'function'),
    $.eq(typeof config.get, 'function'),
    $.eq(typeof config.dump, 'function')
  );

  const result = loadInputs(baseOptions(config));
  $.check`the example loads without errors or warnings`(
    $.eq(result.ok, true, result.error?.message),
    $.eq(result.error, null),
    $.eq(result.warnings.length, 0, result.warnings.join('\n')),
    $.eq(Array.isArray(result.describe), true),
    $.eq(result.describe.length, 8),
    $.eq(typeof result.dump, 'object')
  );

  $.check`the command line beats the config file for app.name`(
    $.eq(fieldOf(result, 'app.name').value, 'From the command line'),
    $.eq(fieldOf(result, 'app.name').source, 'cli:--name')
  );

  $.check`the environment panel beats the config file for server.port`(
    $.eq(fieldOf(result, 'server.port').value, 8080),
    $.eq(fieldOf(result, 'server.port').source, 'env:PORT')
  );

  $.check`the config file supplies server.host`(
    $.eq(fieldOf(result, 'server.host').value, '10.0.0.5'),
    $.eq(fieldOf(result, 'server.host').source, 'file:config.json5')
  );

  $.check`the command line supplies debug`(
    $.eq(fieldOf(result, 'debug').value, true),
    $.eq(fieldOf(result, 'debug').source, 'cli:--debug')
  );

  $.check`.env supplies timeout and tags`(
    $.eq(fieldOf(result, 'timeout').source, 'env:TIMEOUT'),
    $.eq(fieldOf(result, 'timeout').value, 45000),
    $.deepEquals(fieldOf(result, 'tags').value, ['json5', 'dotenv', 'layers']),
    $.eq(fieldOf(result, 'tags').source, 'env:TAGS')
  );

  $.check`the dynamic default reads app.name`(
    $.eq(fieldOf(result, 'greeting').value, 'Hello from From the command line'),
    $.eq(fieldOf(result, 'greeting').source, 'dynamic')
  );

  $.check`the sensitive field is redacted in results and marked in metadata`(
    $.eq(fieldOf(result, 'api_key').sensitive, true),
    $.eq(fieldOf(result, 'api_key').source, 'env:API_KEY'),
    $.eq(fieldOf(result, 'api_key').value !== 'demo-secret-key', true),
    $.eq(JSON.stringify(result.dump).includes('demo-secret-key'), false)
  );

  $.check`field metadata includes docs and wiring`(
    $.eq(fieldOf(result, 'server.port').env, 'PORT'),
    $.eq(fieldOf(result, 'server.port').arg, 'port'),
    $.eq(fieldOf(result, 'server.port').short, 'p'),
    $.eq(typeof fieldOf(result, 'server.port').doc, 'string')
  );

  $.check`sampleConfig holds only the static schema defaults`(
    $.deepEquals(result.sampleConfig, {
      app: { name: 'Agordisto Demo' },
      server: { host: '127.0.0.1', port: 3000 },
      debug: false,
      timeout: '30s',
      tags: ['demo'],
    })
  );
});


/******************************************************************************/


aegis.test`Inputs can be disabled`(() => {
  const config = evaluateSchema(DEFAULT_SCHEMA_CODE);

  const noFile = loadInputs(baseOptions(config, {
    configEnabled: false,
    envRows: [],
    dotenvContent: 'API_KEY=demo-secret-key\n',
    cliText: '--name "No file"',
  }));
  $.check`without the config file, missing fields fall back to defaults`(
    $.eq(noFile.ok, true, noFile.error?.message),
    $.eq(fieldOf(noFile, 'server.host').value, '127.0.0.1'),
    $.eq(fieldOf(noFile, 'server.host').source, 'default'),
    $.eq(fieldOf(noFile, 'timeout').value, 30000),
    $.eq(fieldOf(noFile, 'timeout').source, 'default'),
    $.eq(fieldOf(noFile, 'app.name').value, 'No file')
  );

  const noDotenv = loadInputs(baseOptions(config, {
    dotenvEnabled: false,
    envRows: [],
    cliText: '--api-key cli-secret',
  }));
  $.check`without .env, required api_key can still come from the command line`(
    $.eq(noDotenv.ok, true, noDotenv.error?.message),
    $.eq(fieldOf(noDotenv, 'api_key').source, 'cli:--api-key'),
    $.eq(fieldOf(noDotenv, 'api_key').value !== 'cli-secret', true)
  );
});


/******************************************************************************/


aegis.test`Validation and parse errors are structured`(() => {
  const config = evaluateSchema(DEFAULT_SCHEMA_CODE);

  const missing = loadInputs(baseOptions(config, {
    dotenvEnabled: false,
    envRows: [],
    cliText: '',
  }));
  $.check`a missing required field is reported with path, source and code`(
    $.eq(missing.ok, false),
    $.eq(missing.error.name, 'ConfigValidationError'),
    $.eq(missing.error.errors.some(entry => entry.path === 'api_key' && entry.code === 'missing'), true),
    $.eq(missing.error.errors.some(entry => entry.path === 'server.port'), false),
    $.eq(missing.fields.length, 0),
    $.eq(Array.isArray(missing.describe), true),
    $.eq(missing.sampleConfig?.app?.name, 'Agordisto Demo')
  );

  const badPort = loadInputs(baseOptions(config, {
    envRows: [{ name: 'PORT', value: 'not-a-port' }],
    cliText: '--name "Bad port"',
    dotenvContent: 'API_KEY=demo-secret-key\nHOST=10.0.0.6\n',
  }));
  $.check`an invalid value reports the field path and message`(
    $.eq(badPort.ok, false),
    $.eq(badPort.error.errors.length, 1),
    $.eq(badPort.error.errors[0].path, 'server.port'),
    $.eq(badPort.error.errors[0].source, 'env:PORT'),
    $.eq(badPort.error.errors[0].code, 'invalid'),
    $.eq(badPort.error.errors[0].message.includes('port'), true, badPort.error.errors[0].message)
  );

  const badJson = loadInputs(baseOptions(config, {
    configFormat: 'json',
    configContent: '{ "app": [unclosed',
  }));
  $.check`a broken config file reports a parse error`(
    $.eq(badJson.ok, false),
    $.eq(badJson.error.errors.some(entry => entry.code === 'parse' && entry.source === 'file:config.json'), true)
  );

  const badCli = loadInputs(baseOptions(config, {
    cliText: '--name "unclosed',
  }));
  $.check`an unclosed quote is reported before loading`(
    $.eq(badCli.ok, false),
    $.eq(badCli.error.name, 'ArgumentError'),
    $.eq(badCli.error.message.includes('Unclosed'), true)
  );
});


/******************************************************************************/


aegis.test`Config formats and strict modes`(() => {
  const config = evaluateSchema(DEFAULT_SCHEMA_CODE);

  const json = loadInputs(baseOptions(config, {
    configFormat: 'json',
    configContent: JSON.stringify({ app: { name: 'From JSON' }, server: { host: '192.168.0.2' } }),
    envRows: [],
    cliText: '--name "Still CLI"',
  }));
  $.check`a .json config file is read with file:config.json as its source`(
    $.eq(json.ok, true, json.error?.message),
    $.eq(fieldOf(json, 'server.host').value, '192.168.0.2'),
    $.eq(fieldOf(json, 'server.host').source, 'file:config.json'),
    $.eq(fieldOf(json, 'app.name').value, 'Still CLI')
  );

  $.check`the starting sample is JSON5 with comments`(
    $.eq(DEFAULT_CONFIG_FORMAT, 'json5'),
    $.eq(DEFAULT_CONFIG_TEXT.includes('//'), true),
    $.eq(DEFAULT_CONFIG_TEXT.includes('config file'), true)
  );

  $.check`the YAML example keeps the schema and uses a YAML config file`(
    $.eq(SAMPLES.json.name, 'JSON Example'),
    $.eq(SAMPLES.yaml.name, 'YAML Example'),
    $.eq(sampleInputs('yaml').schemaCode, DEFAULT_SCHEMA_CODE),
    $.eq(sampleInputs('yaml').configFormat, 'yaml'),
    $.eq(sampleInputs('yaml').configContent.includes('# YAML'), true),
    $.eq(sampleInputs('yaml').dotenvContent.includes('TAGS=yaml'), true),
    $.deepEquals(sampleInputs('json'), defaultInputs()),
    $.deepEquals(sampleInputs('unknown'), defaultInputs())
  );

  const yamlExample = loadInputs({
    config: evaluateSchema(DEFAULT_SCHEMA_CODE),
    ...sampleInputs('yaml'),
  });
  $.check`the YAML example loads without errors or warnings`(
    $.eq(yamlExample.ok, true, yamlExample.error?.message),
    $.eq(yamlExample.warnings.length, 0, yamlExample.warnings.join('\n')),
    $.eq(fieldOf(yamlExample, 'server.host').value, '10.0.0.5'),
    $.eq(fieldOf(yamlExample, 'server.host').source, 'file:config.yaml'),
    $.eq(fieldOf(yamlExample, 'app.name').value, 'From the command line'),
    $.eq(fieldOf(yamlExample, 'timeout').value, 45000),
    $.deepEquals(fieldOf(yamlExample, 'tags').value, ['yaml', 'dotenv', 'layers'])
  );

  const json5Config = loadInputs(baseOptions(config, {
    configFormat: 'json5',
    configContent: "{ app: { name: 'From JSON5' }, debug: true }",
    envRows: [],
    cliText: '--name "CLI wins"',
  }));
  $.check`a .json5 config handles unquoted keys and single quotes`(
    $.eq(json5Config.ok, true, json5Config.error?.message),
    $.eq(fieldOf(json5Config, 'debug').value, true),
    $.eq(fieldOf(json5Config, 'debug').source, 'file:config.json5')
  );

  const yaml = loadInputs(baseOptions(config, {
    configFormat: 'yaml',
    configContent: 'app:\n  name: From YAML\nserver:\n  host: 10.0.0.8\n',
    envRows: [],
    cliText: '--name "CLI wins"',
  }));
  $.check`a .yaml config file works out of the box`(
    $.eq(yaml.ok, true, yaml.error?.message),
    $.eq(fieldOf(yaml, 'server.host').value, '10.0.0.8'),
    $.eq(fieldOf(yaml, 'server.host').source, 'file:config.yaml')
  );

  const unknownContent = JSON.stringify({ app: { name: 'From file' }, unknown_key: 1 });
  const strictError = loadInputs(baseOptions(config, { configContent: unknownContent }));
  $.check`strict error reports an unknown key in the config file`(
    $.eq(strictError.ok, false),
    $.eq(strictError.error.errors.some(entry => entry.code === 'unknown' && entry.path === 'unknown_key'), true)
  );

  const strictIgnore = loadInputs(baseOptions(config, { configContent: unknownContent, strict: 'ignore' }));
  $.check`strict ignore loads the same file and drops the unknown key`(
    $.eq(strictIgnore.ok, true, strictIgnore.error?.message),
    $.eq(fieldOf(strictIgnore, 'app.name').value, 'From the command line')
  );

  const strictWarn = loadInputs(baseOptions(config, { configContent: unknownContent, strict: 'warn' }));
  $.check`strict warn returns a warning and still loads`(
    $.eq(strictWarn.ok, true, strictWarn.error?.message),
    $.eq(strictWarn.warnings.length > 0, true)
  );
});


/******************************************************************************/


aegis.test`INI highlighting`(() => {
  $.check`INI sections, comments, keys and typed values get token names`(
    $.deepEquals(iniTokens('[app]'), [['[app]', 'header']]),
    $.deepEquals(iniTokens('; a comment'), [['; a comment', 'comment']]),
    $.deepEquals(iniTokens('  # another comment'), [['# another comment', 'comment']]),
    $.deepEquals(iniTokens('port = 4100'), [
      ['port', 'propertyName'],
      ['=', 'operator'],
      ['4100', 'number'],
    ]),
    $.deepEquals(iniTokens('debug = true'), [
      ['debug', 'propertyName'],
      ['=', 'operator'],
      ['true', 'bool'],
    ]),
    $.deepEquals(iniTokens('name = Custom Parser Demo'), [
      ['name', 'propertyName'],
      ['=', 'operator'],
      ['Custom Parser Demo', 'string'],
    ]),
    $.deepEquals(iniTokens('name Custom Parser'), [['name Custom Parser', 'invalid']]),
    $.deepEquals(iniTokens('[unclosed'), [['[unclosed', 'invalid']]),
    $.deepEquals(iniTokens('[broken = x'), [['[broken = x', 'invalid']])
  );
});


/******************************************************************************/


aegis.test`Baked-in samples`(() => {
  const loaded = {};

  for (const kind of Object.keys(SAMPLES)) {
    const inputs = sampleInputs(kind);
    loaded[kind] = loadInputs({
      config: evaluateSchema(inputs.schemaCode),
      ...inputs,
    });
  }

  $.check`every sample loads without errors or warnings`(
    ...Object.keys(SAMPLES).map(kind => $.eq(loaded[kind].ok, true, loaded[kind].error?.message)),
    ...Object.keys(SAMPLES).map(kind => $.eq(loaded[kind].warnings.length, 0, loaded[kind].warnings.join('\n')))
  );

  const custom = sampleInputs('customType');
  const customResult = loaded.customType;
  $.check`the custom type sample has its own schema and inputs`(
    $.eq(SAMPLES.customType.name, 'Custom Type Example'),
    $.eq(custom.schemaCode.includes("registerType('size'"), true),
    $.eq(custom.schemaCode.includes('defineConfig'), true),
    $.eq(custom.envRows.length, 1),
    $.eq(custom.dotenvContent.includes('PREVIEW_SIZE=512kb'), true),
    $.eq(custom.configContent.includes('iconSize: "64kb"'), true),
    $.eq(custom.cliText, '--chunk-size 2mb')
  );

  $.check`the custom type sample reads every layer through its custom type`(
    $.eq(customResult.ok, true, customResult.error?.message),
    $.eq(fieldOf(customResult, 'uploads.maxSize').type, 'size'),
    $.eq(fieldOf(customResult, 'uploads.maxSize').value, 6 * 1024 * 1024),
    $.eq(fieldOf(customResult, 'uploads.maxSize').source, 'env:UPLOAD_MAX_SIZE'),
    $.eq(fieldOf(customResult, 'uploads.previewSize').type, 'size'),
    $.eq(fieldOf(customResult, 'uploads.previewSize').value, 512 * 1024),
    $.eq(fieldOf(customResult, 'uploads.previewSize').source, 'env:PREVIEW_SIZE'),
    $.eq(fieldOf(customResult, 'uploads.iconSize').type, 'size'),
    $.eq(fieldOf(customResult, 'uploads.iconSize').value, 65536),
    $.eq(fieldOf(customResult, 'uploads.iconSize').source, 'file:config.json5'),
    $.eq(fieldOf(customResult, 'uploads.chunkSize').type, 'size'),
    $.eq(fieldOf(customResult, 'uploads.chunkSize').value, 2 * 1024 * 1024),
    $.eq(fieldOf(customResult, 'uploads.chunkSize').source, 'cli:--chunk-size'),
    $.deepEquals(customResult.sampleConfig, {
      uploads: {
        maxSize: 5 * 1024 * 1024,
        previewSize: 256 * 1024,
        iconSize: 32 * 1024,
        chunkSize: 1024 * 1024,
      },
    })
  );

  const invalid = loadInputs({
    config: evaluateSchema(custom.schemaCode),
    ...custom,
    cliText: '--max-size huge',
  });
  $.check`the custom type rejects a value that is not a size`(
    $.eq(invalid.ok, false),
    $.eq(invalid.error.name, 'ConfigValidationError'),
    $.eq(invalid.error.errors.length, 1),
    $.eq(invalid.error.errors[0].path, 'uploads.maxSize'),
    $.eq(invalid.error.errors[0].source, 'cli:--max-size'),
    $.eq(
      invalid.error.errors[0].message.includes('expected a byte size such as 512kb or 2mb'),
      true,
      invalid.error.errors[0].message
    ),
    $.eq(
      invalid.error.errors[0].message.includes('or a byte count such as 65536'),
      true,
      invalid.error.errors[0].message
    )
  );

  const numericConfig = loadInputs({
    config: evaluateSchema(custom.schemaCode),
    ...custom,
    configContent: custom.configContent.replace('iconSize: "64kb"', 'iconSize: 65536'),
  });
  $.check`the custom type also reads a byte count from a config file`(
    $.eq(numericConfig.ok, true, numericConfig.error?.message),
    $.eq(fieldOf(numericConfig, 'uploads.iconSize').value, 65536),
    $.eq(fieldOf(numericConfig, 'uploads.iconSize').source, 'file:config.json5')
  );

  const invalidConfig = loadInputs({
    config: evaluateSchema(custom.schemaCode),
    ...custom,
    configContent: custom.configContent.replace('iconSize: "64kb"', 'iconSize: "huge"'),
  });
  $.check`the custom type rejects size text it cannot read in a config file`(
    $.eq(invalidConfig.ok, false),
    $.eq(invalidConfig.error.name, 'ConfigValidationError'),
    $.eq(invalidConfig.error.errors.length, 1),
    $.eq(invalidConfig.error.errors[0].path, 'uploads.iconSize'),
    $.eq(invalidConfig.error.errors[0].source, 'file:config.json5'),
    $.eq(
      invalidConfig.error.errors[0].message.includes('expected a byte size such as 512kb or 2mb'),
      true,
      invalidConfig.error.errors[0].message
    )
  );

  const parser = sampleInputs('customParser');
  const parserResult = loaded.customParser;
  $.check`the custom parser sample has its own schema and INI inputs`(
    $.eq(SAMPLES.customParser.name, 'Custom Parser Example'),
    $.eq(parser.schemaCode.includes("registerParser('ini'"), true),
    $.eq(parser.schemaCode.includes('parserError'), true),
    $.eq(parser.configFormat, 'ini'),
    $.eq(FORMATS.ini.editorLanguage, 'ini'),
    $.eq(FORMATS.ini.parserExtension, '.ini'),
    $.eq(parser.configContent.includes('; The call to registerParser() adds this INI format'), true),
    $.eq(parser.configContent.includes('[features]'), true),
    $.eq(parser.dotenvContent.includes('config.ini'), true),
    $.eq(parser.envRows.length, 0),
    $.eq(parser.cliText, ''),
    $.deepEquals(parserResult.parsers, ['.ini']),
    $.deepEquals(loaded.json.parsers, [])
  );

  $.check`every sample has a short description for the Examples menu`(
    ...Object.values(SAMPLES).map(sample => $.eq(
      typeof sample.description === 'string' && sample.description.length > 0,
      true,
      `${sample.name} needs a description`
    ))
  );

  $.check`the custom parser sample reads typed values from the INI file`(
    $.eq(parserResult.ok, true, parserResult.error?.message),
    $.eq(fieldOf(parserResult, 'app.name').value, 'Custom Parser Demo'),
    $.eq(fieldOf(parserResult, 'app.name').source, 'file:config.ini'),
    $.eq(fieldOf(parserResult, 'app.port').value, 4100),
    $.eq(fieldOf(parserResult, 'app.port').source, 'file:config.ini'),
    $.eq(fieldOf(parserResult, 'app.debug').value, true),
    $.eq(fieldOf(parserResult, 'app.debug').source, 'file:config.ini'),
    $.eq(fieldOf(parserResult, 'features.theme').value, 'dark'),
    $.eq(fieldOf(parserResult, 'features.beta').value, false),
    $.eq(fieldOf(parserResult, 'features.max_uploads').value, 12),
    $.eq(fieldOf(parserResult, 'features.max_uploads').source, 'file:config.ini'),
    $.deepEquals(parserResult.sampleConfig, {
      app: { name: 'INI Demo', port: 3000, debug: false },
      features: { theme: 'light', beta: false, max_uploads: 5 },
    })
  );

  const dynamicPaths = sampleInputs('dynamicPaths');
  const dynamicResult = loaded.dynamicPaths;
  $.check`the dynamic paths sample roots folders and files with getOsConfigDir()`(
    $.eq(SAMPLES.dynamicPaths.name, 'Dynamic Paths Example'),
    $.eq(dynamicPaths.schemaCode.includes("getOsConfigDir('agordisto-demo')"), true),
    $.eq(dynamicPaths.cliText, ''),
    $.eq(dynamicResult.ok, true, dynamicResult.error?.message),
    $.eq(fieldOf(dynamicResult, 'app.name').value, 'Dynamic Paths Demo'),
    $.eq(fieldOf(dynamicResult, 'app.name').source, 'file:config.json5'),
    $.eq(fieldOf(dynamicResult, 'paths.configDir').value, '/home/demo/.config/agordisto-demo'),
    $.eq(fieldOf(dynamicResult, 'paths.configDir').source, 'dynamic'),
    $.eq(fieldOf(dynamicResult, 'paths.cacheDir').value, '/home/demo/.config/agordisto-demo/cache'),
    $.eq(fieldOf(dynamicResult, 'paths.cacheDir').source, 'dynamic'),
    $.eq(fieldOf(dynamicResult, 'paths.logFile').value, '/home/demo/.config/agordisto-demo/logs/app.log'),
    $.eq(fieldOf(dynamicResult, 'paths.logFile').source, 'dynamic'),
    $.eq(
      fieldOf(dynamicResult, 'paths.storageFile').value,
      '/home/demo/.config/agordisto-demo/cache/data/dynamic-paths-demo.json'
    ),
    $.eq(fieldOf(dynamicResult, 'paths.storageFile').source, 'dynamic'),
    $.eq(fieldOf(dynamicResult, 'server.host').value, '127.0.0.1'),
    $.eq(fieldOf(dynamicResult, 'server.host').source, 'file:config.json5'),
    $.eq(fieldOf(dynamicResult, 'server.port').value, 8080),
    $.eq(fieldOf(dynamicResult, 'server.port').source, 'env:PORT'),
    $.eq(fieldOf(dynamicResult, 'server.url').value, 'http://127.0.0.1:8080/'),
    $.eq(fieldOf(dynamicResult, 'server.url').source, 'dynamic')
  );

  const movedPaths = loadInputs({
    config: evaluateSchema(dynamicPaths.schemaCode),
    ...dynamicPaths,
    cliText: '--config-dir "/srv/agordisto" --port 9000 --name "Ops Bot"',
  });
  $.check`overriding the root path or port recomputes the dependent dynamic defaults`(
    $.eq(movedPaths.ok, true, movedPaths.error?.message),
    $.eq(fieldOf(movedPaths, 'paths.configDir').value, '/srv/agordisto'),
    $.eq(fieldOf(movedPaths, 'paths.configDir').source, 'cli:--config-dir'),
    $.eq(fieldOf(movedPaths, 'paths.cacheDir').value, '/srv/agordisto/cache'),
    $.eq(fieldOf(movedPaths, 'paths.logFile').value, '/srv/agordisto/logs/app.log'),
    $.eq(fieldOf(movedPaths, 'paths.storageFile').value, '/srv/agordisto/cache/data/ops-bot.json'),
    $.eq(fieldOf(movedPaths, 'server.url').value, 'http://127.0.0.1:9000/'),
    $.eq(fieldOf(movedPaths, 'server.url').source, 'dynamic')
  );

  const envPaths = loadInputs({
    config: evaluateSchema(dynamicPaths.schemaCode),
    ...dynamicPaths,
    envRows: [
      { name: 'APP_CONFIG_DIR', value: '/srv/env-config/' },
      { name: 'APP_NAME', value: 'Inventory API' },
      { name: 'PORT', value: '7000' },
    ],
  });
  $.check`environment overrides also update the dynamic paths and URL`(
    $.eq(envPaths.ok, true, envPaths.error?.message),
    $.eq(fieldOf(envPaths, 'paths.configDir').value, '/srv/env-config/'),
    $.eq(fieldOf(envPaths, 'paths.configDir').source, 'env:APP_CONFIG_DIR'),
    $.eq(fieldOf(envPaths, 'paths.cacheDir').value, '/srv/env-config/cache'),
    $.eq(fieldOf(envPaths, 'paths.logFile').value, '/srv/env-config/logs/app.log'),
    $.eq(fieldOf(envPaths, 'paths.storageFile').value, '/srv/env-config/cache/data/inventory-api.json'),
    $.eq(fieldOf(envPaths, 'server.url').value, 'http://127.0.0.1:7000/'),
    $.eq(fieldOf(envPaths, 'server.url').source, 'dynamic')
  );

  const badRoots = ['', 'relative/path'].map(value => loadInputs({
    config: evaluateSchema(dynamicPaths.schemaCode),
    ...dynamicPaths,
    envRows: [{ name: 'APP_CONFIG_DIR', value }],
  }));
  $.check`blank or relative config folders are rejected`(
    ...badRoots.map(result => $.eq(result.ok, false)),
    ...badRoots.map(result => $.eq(result.error.name, 'ConfigValidationError')),
    ...badRoots.map(result => $.eq(
      result.error.errors.some(entry =>
        entry.path === 'paths.configDir' &&
        entry.source === 'env:APP_CONFIG_DIR' &&
        entry.message.includes('expected an absolute folder path')),
      true
    ))
  );

  const brokenParser = loadInputs({
    config: evaluateSchema(parser.schemaCode),
    ...parser,
    configContent: '[app]\nname Custom Parser\n',
  });
  $.check`the custom parser reports a bad line with its position`(
    $.eq(brokenParser.ok, false),
    $.eq(brokenParser.error.name, 'ConfigValidationError'),
    $.eq(brokenParser.error.errors.length, 1),
    $.eq(brokenParser.error.errors[0].code, 'parse'),
    $.eq(brokenParser.error.errors[0].source, 'file:config.ini'),
    $.eq(
      brokenParser.error.errors[0].message.includes('expected "key = value" or "[section]"'),
      true,
      brokenParser.error.errors[0].message
    ),
    $.eq(brokenParser.error.errors[0].message.includes('line 2, column 1'), true, brokenParser.error.errors[0].message)
  );
});


/******************************************************************************/


aegis.test`Command line options and env expansion`(() => {
  const config = evaluateSchema(DEFAULT_SCHEMA_CODE);

  const shortPort = loadInputs(baseOptions(config, {
    envRows: [{ name: 'PORT', value: '8080' }],
    cliText: '-p 9000 --name "Short" --debug',
  }));
  $.check`a short option on the command line beats the environment`(
    $.eq(shortPort.ok, true, shortPort.error?.message),
    $.eq(fieldOf(shortPort, 'server.port').value, 9000),
    $.eq(fieldOf(shortPort, 'server.port').source, 'cli:--port'),
    $.eq(fieldOf(shortPort, 'debug').source, 'cli:--debug')
  );

  const cliOff = loadInputs(baseOptions(config, {
    cliText: '--name "Off" --no-debug',
  }));
  $.check`a negative boolean option turns debug off`(
    $.eq(cliOff.ok, true, cliOff.error?.message),
    $.eq(fieldOf(cliOff, 'debug').value, false),
    $.eq(fieldOf(cliOff, 'debug').source, 'cli:--debug')
  );

  const noCli = loadInputs(baseOptions(config, {
    parseCli: false,
  }));
  $.check`parseCli false ignores arguments and leaves app.name to the file`(
    $.eq(noCli.ok, true, noCli.error?.message),
    $.eq(fieldOf(noCli, 'app.name').value, 'From config file'),
    $.eq(fieldOf(noCli, 'app.name').source, 'file:config.json5'),
    $.eq(fieldOf(noCli, 'debug').value, false)
  );

  const noCliBadQuote = loadInputs(baseOptions(config, {
    parseCli: false,
    cliText: '--name "unclosed',
  }));
  $.check`parseCli false ignores malformed command line text instead of failing`(
    $.eq(noCliBadQuote.ok, true, noCliBadQuote.error?.message),
    $.eq(fieldOf(noCliBadQuote, 'app.name').value, 'From config file'),
    $.eq(fieldOf(noCliBadQuote, 'app.name').source, 'file:config.json5')
  );

  const dotenv = 'API_KEY=demo-secret-key\nAPP_NAME=${GREETING_BASE}-from-dotenv\n';
  const envRows = [{ name: 'GREETING_BASE', value: 'hello' }];
  const unexpanded = loadInputs(baseOptions(config, {
    configEnabled: false,
    envRows,
    dotenvContent: dotenv,
    cliText: '',
    expandEnv: false,
  }));
  const expanded = loadInputs(baseOptions(config, {
    configEnabled: false,
    envRows,
    dotenvContent: dotenv,
    cliText: '',
    expandEnv: true,
  }));
  $.check`expandEnv resolves \${NAME} references in .env from the environment`(
    $.eq(unexpanded.ok, true, unexpanded.error?.message),
    $.eq(fieldOf(unexpanded, 'app.name').value, '${GREETING_BASE}-from-dotenv'),
    $.eq(expanded.ok, true, expanded.error?.message),
    $.eq(fieldOf(expanded, 'app.name').value, 'hello-from-dotenv'),
    $.eq(fieldOf(expanded, 'app.name').source, 'env:APP_NAME')
  );
});


/******************************************************************************/


aegis.test`Schema globals are scoped per evaluation`(() => {
  const registeringSchema = `
    registerType('slug', {
      coerce: value => String(value).toLowerCase(),
      validate: value => /^[a-z0-9-]+$/.test(value) || 'must be a slug',
    });
    registerParser('yaml', text => ({ app: { name: 'Local parser: ' + text.trim() } }));
    return defineConfig({
      app: {
        name: { type: 'string', default: 'none' },
      },
      slug: { type: 'slug', default: 'Hello-World' },
    });
  `;

  const runs = [1, 2].map(() => {
    const config = evaluateSchema(registeringSchema, { files: {} });
    return loadInputs(baseOptions(config, {
      envRows: [],
      dotenvEnabled: false,
      configEnabled: true,
      configFormat: 'yaml',
      configContent: 'from-test',
      cliText: '',
    }));
  });

  $.check`registerType and registerParser work on every repeated evaluation`(
    ...runs.map(result => $.eq(result.ok, true, result.error?.message)),
    ...runs.map(result => $.eq(fieldOf(result, 'slug').value, 'hello-world')),
    ...runs.map(result => $.eq(fieldOf(result, 'app.name').value, 'Local parser: from-test')),
    ...runs.map(result => $.eq(fieldOf(result, 'app.name').source, 'file:config.yaml'))
  );

  const leaked = caught(() => evaluateSchema('return defineConfig({ other: { type: \'slug\' } });', { files: {} }));
  $.check`a per-run registration does not leak into later schemas`(
    $.eq(leaked.error instanceof SchemaError, true),
    $.eq(leaked.error.message.includes('slug'), true)
  );

  const envSchema = `
    const loaded = loadEnv('.env');
    return defineConfig({
      from_env: { type: 'string', default: loaded.parsed.DEMO_VALUE ?? 'missing' },
    });
  `;
  /* Evaluate an environment-reading schema with the given .env text and load
   * it. */
  const readEnvValue = content => {
    const config = evaluateSchema(envSchema, { files: { '/app/.env': content } });
    return loadInputs(baseOptions(config, {
      envRows: [],
      dotenvEnabled: false,
      configEnabled: false,
      cliText: '',
    }));
  };
  const firstEnv = readEnvValue('DEMO_VALUE=first\n');
  const secondEnv = readEnvValue('DEMO_VALUE=second\n');
  $.check`loadEnv inside a schema reads the virtual files of the current load`(
    $.eq(firstEnv.ok, true, firstEnv.error?.message),
    $.eq(fieldOf(firstEnv, 'from_env').value, 'first'),
    $.eq(secondEnv.ok, true, secondEnv.error?.message),
    $.eq(fieldOf(secondEnv, 'from_env').value, 'second'),
    $.eq(fieldOf(secondEnv, 'from_env').source, 'default')
  );

  const customCwdSchema = `
    const loaded = loadEnv('.env', { cwd: '/srv/other' });
    return defineConfig({
      custom_cwd: { type: 'string', default: loaded.parsed.CUSTOM_CWD ?? 'missing' },
    });
  `;
  const customCwdConfig = evaluateSchema(customCwdSchema, {
    files: { '/app/.env': 'CUSTOM_CWD=from-custom-cwd\n' },
  });
  const customCwd = loadInputs(baseOptions(customCwdConfig, {
    envRows: [],
    dotenvEnabled: false,
    configEnabled: false,
    cliText: '',
  }));
  $.check`loadEnv with another cwd still finds the single virtual .env file`(
    $.eq(customCwd.ok, true, customCwd.error?.message),
    $.eq(fieldOf(customCwd, 'custom_cwd').value, 'from-custom-cwd')
  );
});


/******************************************************************************/


aegis.test`Load context and values layer reach the schema`(() => {
  const schema = `
    return defineConfig({
      base: {
        type: 'string',
        runtime: true,
        default: ({ context }) => context.baseDir,
      },
      supplied: { type: 'string', default: 'default-value' },
      derived: {
        type: 'string',
        default: ({ get }) => get('supplied') + '-derived',
      },
    });
  `;
  const config = evaluateSchema(schema, { files: {} });
  const result = loadInputs(baseOptions(config, {
    configEnabled: false,
    dotenvEnabled: false,
    envRows: [],
    cliText: '',
    context: { baseDir: '/ctx' },
    values: { supplied: 'from-values' },
  }));
  $.check`context feeds runtime fields and values sits above defaults`(
    $.eq(result.ok, true, result.error?.message),
    $.eq(fieldOf(result, 'base').value, '/ctx'),
    $.eq(fieldOf(result, 'base').source, 'dynamic'),
    $.eq(fieldOf(result, 'supplied').value, 'from-values'),
    $.eq(fieldOf(result, 'supplied').source, 'values'),
    $.eq(fieldOf(result, 'derived').value, 'from-values-derived')
  );
});


/******************************************************************************/


aegis.test`Schema evaluation and console`(() => {
  const schema = caught(() => evaluateSchema('return 42;'));
  $.check`evaluateSchema rejects a non-Config return value`(
    $.eq(schema.error instanceof SchemaError, true),
    $.eq(schema.error.message.includes('return a Config'), true)
  );

  const syntax = caught(() => evaluateSchema('return defineConfig({'));
  $.check`evaluateSchema reports syntax errors`(
    $.eq(syntax.error instanceof SchemaError, true),
    $.eq(syntax.error.message.length > 0, true)
  );

  const scoped = evaluateSchema(`
    const schema = {
      mode: {
        type: 'enum',
        values: ['dev', 'prod'],
        default: 'dev',
        env: 'MODE',
      },
    };
    return defineConfig(schema);
  `);
  $.check`evaluateSchema supports local variables and helper globals`(
    $.eq(caught(() => evaluateSchema('return defineConfig({});')).error, null),
    $.eq(typeof scoped.load, 'function')
  );

  const registered = evaluateSchema(`
    registerParser('INI', () => ({}));
    return defineConfig({});
  `);
  const optionsParsers = evaluateSchema(`
    return defineConfig({}, { parsers: { '.toml': () => ({}) } });
  `);
  const throwawayParser = evaluateSchema(`
    defineConfig({}, { parsers: { '.ini': () => ({}) } });
    return defineConfig({});
  `);
  $.check`schema evaluation exposes the parser extensions on the returned Config`(
    $.deepEquals(schemaParsers(registered), ['.ini']),
    $.deepEquals(schemaParsers(optionsParsers), ['.toml']),
    $.deepEquals(schemaParsers(throwawayParser), []),
    $.deepEquals(schemaParsers(scoped), []),
    $.deepEquals(schemaParsers(null), [])
  );
});


/******************************************************************************/


aegis.test`Console expressions`(() => {
  const config = evaluateSchema(DEFAULT_SCHEMA_CODE);
  $.check`the default example is loaded before console tests`(
    $.eq(loadInputs(baseOptions(config)).ok, true)
  );

  const getPort = evaluateExpression("get('server.port')", config);
  $.check`get-style expressions evaluate inside the console`(
    $.eq(getPort.ok, true, getPort.error?.message),
    $.eq(getPort.display, '8080')
  );

  const setPort = evaluateExpression("set('server.port', 9090)", config);
  $.check`set changes the loaded Config and returns the redacted dump`(
    $.eq(setPort.ok, true, setPort.error?.message),
    $.eq(setPort.display.includes('9090'), true),
    $.eq(setPort.display.includes('demo-secret-key'), false),
    $.eq(evaluateExpression("get('server.port')", config).display, '9090')
  );

  const snapshot = snapshotConfig(config, []);
  $.check`snapshotConfig reflects a console set() in the fields list`(
    $.eq(snapshot.ok, true, snapshot.error?.message),
    $.eq(fieldOf(snapshot, 'server.port').value, 9090),
    $.eq(snapshot.sampleConfig.server.port, 3000)
  );

  const badSet = evaluateExpression("set('server.port', 'nope')", config);
  $.check`a failed set reports an error and leaves the previous value`(
    $.eq(badSet.ok, false),
    $.eq(badSet.error.message.includes('port'), true, badSet.error.message),
    $.eq(evaluateExpression("get('server.port')", config).display, '9090')
  );

  const sourceValue = evaluateExpression("source('app.name')", config);
  $.check`the source helper is available`(
    $.eq(sourceValue.ok, true, sourceValue.error?.message),
    $.eq(sourceValue.display, '"cli:--name"')
  );

  const describeValue = evaluateExpression('describe()[0]', config);
  $.check`describe() and dump() are available`(
    $.eq(describeValue.ok, true, describeValue.error?.message),
    $.eq(describeValue.display.includes('"path": "app.name"'), true),
    $.eq(evaluateExpression('dump()', config).ok, true)
  );

  const unknown = evaluateExpression('doesNotExist()', config);
  $.check`an unknown identifier returns an error instead of throwing`(
    $.eq(unknown.ok, false),
    $.eq(unknown.error.name, 'ReferenceError'),
    $.eq(unknown.error.message.includes('doesNotExist'), true)
  );

  const empty = evaluateExpression('   ', config);
  $.check`an empty expression is refused`(
    $.eq(empty.ok, false),
    $.eq(empty.error.name, 'InputError')
  );

  const syntax = evaluateExpression("get('server.port'", config);
  $.check`a syntax error returns an error instead of throwing`(
    $.eq(syntax.ok, false),
    $.eq(syntax.error.name, 'SyntaxError')
  );

  const api = evaluateExpression("getOsConfigDir('demo')", config);
  $.check`library helpers are available and use the shim os/path`(
    $.eq(api.ok, true, api.error?.message),
    $.eq(api.display, '"/home/demo/.config/demo"')
  );

  const trailingComment = evaluateExpression("get('server.port') // current port", config);
  const blockComment = evaluateExpression("get('server.port') /* current port */", config);
  const statements = evaluateExpression("const current = get('server.port');\ncurrent + 1;", config);
  const trailingStatement = evaluateExpression("get('server.port'); // trailing", config);
  $.check`trailing comments and multiple statements evaluate like a REPL`(
    $.eq(trailingComment.ok, true, trailingComment.error?.message),
    $.eq(trailingComment.display, '9090'),
    $.eq(blockComment.ok, true, blockComment.error?.message),
    $.eq(blockComment.display, '9090'),
    $.eq(statements.ok, true, statements.error?.message),
    $.eq(statements.display, '9091'),
    $.eq(trailingStatement.ok, true, trailingStatement.error?.message),
    $.eq(trailingStatement.display, '9090')
  );
});


/******************************************************************************/


aegis.test`Saved items in localStorage`(() => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
  const defaults = defaultInputs();

  const initial = readWorkspace(storage);
  $.check`an empty storage starts with the JSON and YAML examples`(
    $.eq(initial.items.length, 2),
    $.eq(initial.items[0].name, SAMPLES.json.name),
    $.eq(initial.items[1].name, SAMPLES.yaml.name),
    $.eq(initial.items[0].sample, 'json'),
    $.eq(initial.items[1].sample, 'yaml'),
    $.eq(initial.activeId, initial.items[0].id),
    $.deepEquals(initial.items[0].inputs, defaults),
    $.deepEquals(initial.items[1].inputs, sampleInputs('yaml'))
  );

  const oldExamples = restoreWorkspace({
    version: 1,
    activeId: 'old-yaml',
    items: [
      { id: 'old-json', name: SAMPLES.json.name, inputs: sampleInputs('json') },
      { id: 'old-yaml', name: SAMPLES.yaml.name, inputs: sampleInputs('yaml') },
      { id: 'copy', name: `${SAMPLES.yaml.name} copy`, inputs: sampleInputs('yaml') },
    ],
  });
  $.check`example saves keep their sample kind and old saves gain it from the name`(
    $.eq(oldExamples.items[0].sample, 'json'),
    $.eq(oldExamples.items[1].sample, 'yaml'),
    $.eq(oldExamples.items[2].sample, null),
    $.eq(createItem('Custom', defaults, 'yaml').sample, 'yaml'),
    $.eq(createItem('Custom', defaults, 'xml').sample, null),
    $.eq(createItem(SAMPLES.yaml.name, defaults).sample, null),
    $.eq(createItem(copyName(SAMPLES.yaml.name, initial.items), sampleInputs('yaml')).sample, null)
  );

  const oldCustom = restoreWorkspace({
    version: 1,
    activeId: 'old-custom',
    items: [
      { id: 'old-custom', name: SAMPLES.customType.name, inputs: sampleInputs('customType') },
    ],
  });
  $.check`an old save named after the custom type sample gains its sample kind`(
    $.eq(oldCustom.items[0].sample, 'customType')
  );

  const switching = createWorkspace();
  const switchingJson = switching.items[0];
  const switchingYaml = switching.items[1];

  switchingJson.name = 'My JSON';
  switchingJson.inputs = { ...switchingJson.inputs, cliText: '--changed' };
  switchingYaml.inputs = { ...switchingYaml.inputs, cliText: '--edited-yaml' };

  const loadedYaml = activateExample(switching, 'yaml');
  $.check`loading an example switches to its save and restores the sample inputs`(
    $.eq(loadedYaml.created, false),
    $.eq(loadedYaml.item.id, switchingYaml.id),
    $.eq(switching.activeId, switchingYaml.id),
    $.eq(switching.items.length, 2),
    $.deepEquals(loadedYaml.inputs, sampleInputs('yaml')),
    $.deepEquals(switchingYaml.inputs, sampleInputs('yaml')),
    $.eq(switchingJson.inputs.cliText, '--changed'),
    $.eq(switchingJson.name, 'My JSON')
  );
  const loadedJson = activateExample(switching, 'json');
  $.check`loading the JSON example switches back and restores the JSON sample`(
    $.eq(loadedJson.created, false),
    $.eq(loadedJson.item.id, switchingJson.id),
    $.eq(switching.activeId, switchingJson.id),
    $.deepEquals(switchingJson.inputs, sampleInputs('json'))
  );

  const missing = createWorkspace();
  missing.items = missing.items.filter(item => item.sample !== 'yaml');
  missing.activeId = missing.items[0].id;

  const recreated = activateExample(missing, 'yaml');
  $.check`a missing example save is created again when it is loaded`(
    $.eq(recreated.created, true),
    $.eq(recreated.item.name, SAMPLES.yaml.name),
    $.eq(recreated.item.sample, 'yaml'),
    $.eq(missing.items.length, 2),
    $.eq(missing.activeId, recreated.item.id),
    $.deepEquals(recreated.item.inputs, sampleInputs('yaml'))
  );

  const withCustom = createWorkspace();
  const loadedCustom = activateExample(withCustom, 'customType');
  $.check`loading the custom type example creates its save beside the starting saves`(
    $.eq(loadedCustom.created, true),
    $.eq(loadedCustom.item.name, SAMPLES.customType.name),
    $.eq(loadedCustom.item.sample, 'customType'),
    $.eq(withCustom.items.length, 3),
    $.eq(withCustom.items[0].sample, 'json'),
    $.eq(withCustom.items[1].sample, 'yaml'),
    $.eq(withCustom.activeId, loadedCustom.item.id),
    $.deepEquals(loadedCustom.item.inputs, sampleInputs('customType'))
  );

  const loadedCustomAgain = activateExample(withCustom, 'customType');
  $.check`loading the custom type example again resets the same save`(
    $.eq(loadedCustomAgain.created, false),
    $.eq(loadedCustomAgain.item.id, loadedCustom.item.id),
    $.eq(withCustom.items.length, 3)
  );

  const withParser = createWorkspace();
  const loadedParser = activateExample(withParser, 'customParser');
  $.check`loading the custom parser example creates its save beside the starting saves`(
    $.eq(loadedParser.created, true),
    $.eq(loadedParser.item.name, SAMPLES.customParser.name),
    $.eq(loadedParser.item.sample, 'customParser'),
    $.eq(withParser.items.length, 3),
    $.eq(withParser.items[0].sample, 'json'),
    $.eq(withParser.items[1].sample, 'yaml'),
    $.eq(withParser.activeId, loadedParser.item.id),
    $.deepEquals(loadedParser.item.inputs, sampleInputs('customParser'))
  );

  const custom = createItem(SAMPLES.yaml.name, sampleInputs('json'));
  const taken = { version: 1, activeId: custom.id, items: [custom] };
  const unique = activateExample(taken, 'yaml');
  $.check`a custom save with the example name is not reset and a unique name is used`(
    $.eq(unique.created, true),
    $.eq(unique.item.name, `${SAMPLES.yaml.name} 2`),
    $.eq(unique.item.sample, 'yaml'),
    $.eq(taken.items[0].id, custom.id),
    $.deepEquals(custom.inputs, sampleInputs('json')),
    $.eq(taken.activeId, unique.item.id),
    $.eq(activateExample(createWorkspace(), 'unknown').item.name, SAMPLES.json.name)
  );

  const savedInputs = {
    ...defaults,
    schemaCode: 'return defineConfig({});',
    envRows: [{ name: 'PORT', value: '7000' }],
    dotenvEnabled: false,
    dotenvContent: 'A=1\n',
    configEnabled: false,
    configFormat: 'yaml',
    configContent: 'app:\n  name: Saved\n',
    cliText: '--debug',
    parseCli: false,
    strict: 'warn',
    expandEnv: true,
  };
  const otherInputs = { ...emptyInputs(), cliText: '--port 9090' };
  const workspace = {
    version: 1,
    activeId: 's_two',
    items: [
      { id: 's_one', name: 'One', createdAt: 10, updatedAt: 20, inputs: savedInputs },
      { id: 's_two', name: 'Two', createdAt: 30, updatedAt: 40, inputs: otherInputs },
    ],
  };

  $.check`workspace writes are reported and every item round-trips`(
    $.eq(writeWorkspace(workspace, storage), true),
    $.eq(values.has(WORKSPACE_STORAGE_KEY), true),
    $.deepEquals(readWorkspace(storage), restoreWorkspace(workspace))
  );

  const restored = readWorkspace(storage);
  $.check`each item keeps its own inputs`(
    $.eq(restored.activeId, 's_two'),
    $.deepEquals(restored.items[0].inputs, savedInputs),
    $.deepEquals(restored.items[1].inputs, restoreInputs(otherInputs))
  );

  values.set(WORKSPACE_STORAGE_KEY, '{broken');
  const afterBroken = readWorkspace(storage);
  $.check`broken saved data falls back to the examples`(
    $.eq(afterBroken.items.length, 2),
    $.eq(afterBroken.items[0].name, SAMPLES.json.name),
    $.eq(afterBroken.items[1].name, SAMPLES.yaml.name),
    $.deepEquals(afterBroken.items[0].inputs, defaults)
  );

  $.check`a different stored version falls back to the examples`(
    $.eq(restoreWorkspace({ version: 2, activeId: 'a', items: [] }).items[0].name, SAMPLES.json.name)
  );

  const emptied = restoreWorkspace({ version: 1, activeId: 'gone', items: [] });
  $.check`an empty saved workspace becomes one empty save, not the examples`(
    $.eq(emptied.items.length, 1),
    $.eq(emptied.items[0].name, 'Untitled'),
    $.eq(emptied.items[0].sample, null),
    $.eq(emptied.activeId, emptied.items[0].id),
    $.deepEquals(emptied.items[0].inputs, restoreInputs(emptyInputs())),
    $.deepEquals(emptyWorkspace().items[0].inputs, restoreInputs(emptyInputs()))
  );

  const corruptOnly = restoreWorkspace({ version: 1, activeId: 'x', items: [null, { id: '' }] });
  $.check`a workspace with only corrupt items falls back to the examples`(
    $.eq(corruptOnly.items.length, 2),
    $.eq(corruptOnly.items[0].name, SAMPLES.json.name),
    $.eq(corruptOnly.items[1].name, SAMPLES.yaml.name)
  );

  values.set(WORKSPACE_STORAGE_KEY, JSON.stringify({
    version: 1,
    activeId: 'missing',
    items: [
      { id: 'ok', name: '  Good  ', inputs: savedInputs },
      { id: 'ok', name: 'Duplicate', inputs: savedInputs },
      { id: '', name: 'Bad', inputs: savedInputs },
      null,
    ],
  }));
  const cleaned = readWorkspace(storage);
  $.check`bad items and duplicate ids are dropped on read`(
    $.eq(cleaned.items.length, 1),
    $.eq(cleaned.items[0].id, 'ok'),
    $.eq(cleaned.items[0].name, 'Good'),
    $.eq(cleaned.activeId, 'ok')
  );

  values.set(WORKSPACE_STORAGE_KEY, JSON.stringify({
    version: 1,
    activeId: 'x',
    items: [{
      id: 'x',
      name: 'Bad fields',
      inputs: { configFormat: 'xml', strict: 'loud', envRows: 'no', schemaCode: 42, parseCli: 'yes' },
    }],
  }));
  const patched = readWorkspace(storage).items[0].inputs;
  $.check`each bad saved field falls back on its own`(
    $.eq(patched.schemaCode, defaults.schemaCode),
    $.eq(patched.configFormat, defaults.configFormat),
    $.eq(patched.strict, defaults.strict),
    $.eq(patched.parseCli, defaults.parseCli),
    $.deepEquals(patched.envRows, defaults.envRows)
  );

  const empty = emptyInputs();
  $.check`clear starts with an empty boilerplate schema and empty inputs`(
    $.eq(empty.schemaCode, EMPTY_SCHEMA_CODE),
    $.deepEquals(empty.envRows, []),
    $.eq(empty.dotenvEnabled, false),
    $.eq(empty.dotenvContent, ''),
    $.eq(empty.configEnabled, false),
    $.eq(empty.configContent, ''),
    $.eq(empty.cliText, ''),
    $.eq(empty.parseCli, true),
    $.eq(empty.strict, 'error'),
    $.eq(empty.expandEnv, false)
  );

  const longName = 'A'.repeat(80);
  const longCopy = copyName(longName, [{ id: 'a', name: longName }]);
  $.check`new item names fit the limit and avoid duplicates`(
    $.eq(copyName('Example', [{ name: 'Example' }]), 'Example copy'),
    $.eq(copyName('Example', [{ name: 'Example' }, { name: 'Example copy' }]), 'Example copy 2'),
    $.eq(untitledName([]), 'Untitled'),
    $.eq(untitledName([{ name: 'Untitled' }, { name: 'Untitled 2' }]), 'Untitled 3'),
    $.eq(longCopy.length <= 80, true),
    $.eq(longCopy.endsWith(' copy'), true),
    $.eq(copyName(longName, [{ name: longName }, { name: longCopy }]) !== longCopy, true)
  );

  $.check`renames keep names unique`(
    $.eq(renameName('Two', [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }], 'one'), 'Two 2'),
    $.eq(renameName('Two', [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }], 'two'), 'Two'),
    $.eq(renameName('  Three  ', [{ id: 'one', name: 'One' }], 'one'), 'Three'),
    $.eq(renameName('   ', [{ id: 'one', name: 'One' }], 'one'), ''),
    $.eq(renameName(longName, [{ id: 'one', name: 'One' }], 'one').length, 80)
  );

  const failing = { getItem: () => null, setItem: () => { throw new Error('full'); } };
  $.check`a full or disabled store reports that saving failed`(
    $.eq(writeWorkspace(workspace, failing), false)
  );
});


/******************************************************************************/


aegis.test`Command line tokenizer and environment rows`(() => {
  $.check`quotes, escapes and empty quoted tokens tokenize like a shell`(
    $.deepEquals(tokenizeArguments('--name "Hello world" --api-key \'a b\' plain').tokens,
      ['--name', 'Hello world', '--api-key', 'a b', 'plain']),
    $.deepEquals(tokenizeArguments('--x "" --y a\\ b').tokens, ['--x', '', '--y', 'a b']),
    $.deepEquals(tokenizeArguments('  ').tokens, []),
    $.eq(tokenizeArguments('--name "oops').error.includes('Unclosed double quote'), true),
    $.eq(tokenizeArguments("--name 'oops").error.includes('Unclosed single quote'), true)
  );

  $.check`environment rows ignore empty names and trim names`(
    $.deepEquals(rowsToEnv([
      { name: ' A ', value: 'one' },
      { name: '', value: 'ignored' },
      { name: 'B', value: 2 },
      { name: 'EMPTY', value: '' },
    ]), { A: 'one', B: '2', EMPTY: '' })
  );
});


/******************************************************************************/
