import {
  defineConfig,
  infer,
  loadEnv,
  getOsConfigDir,
  formatDuration,
  registerType,
  registerParser,
  ConfigValidationError,
  parserError,
} from '../../../lib/index.js';
import { CONSOLE_HELPER_NAMES, SCHEMA_GLOBAL_NAMES } from './api-names.js';
import { tokenizeArguments } from './arguments.js';
import { configFilename, DEFAULT_LOAD_INPUTS } from './config-formats.js';
import { formatReplValue } from './format.js';
import { DEFAULT_PLATFORM, platformCwd, platformPath } from './platform.js';
import { setFiles } from './shims/fs.js';
import pathShim from './shims/path.js';
import { browserProcess, setEnvironment, setPlatform } from './shims/process.js';


/******************************************************************************/


/* Library helpers exposed to the schema editor and the console. */
export const library = {
  defineConfig,
  infer,
  loadEnv,
  getOsConfigDir,
  formatDuration,
  registerType,
  registerParser,
  ConfigValidationError,
  parserError,
};


/******************************************************************************/


/* Pick implementations in the order of the shared name list, and fail loudly
 * if the list and the implementation table drift apart. */
function orderedValues(names, implementations, noun) {
  // Reject any implementation that is missing from the shared name list.
  for (const key of Object.keys(implementations)) {
    if (names.includes(key) === false) {
      throw new Error(`Unlisted ${noun} '${key}'`);
    }
  }

  // Read values in the shared order so positional globals stay aligned.
  return names.map(name => {
    if (Object.hasOwn(implementations, name) === false) {
      throw new Error(`Missing ${noun} '${name}'`);
    }

    return implementations[name];
  });
}


/******************************************************************************/


/* Parser extensions registered on one Config. */
const SCHEMA_PARSERS = new WeakMap();


/******************************************************************************/


/* Return the parser extensions that a Config registered, such as '.ini'. */
export function schemaParsers(config) {
  // Treat missing or non-object Configs as having no parser extensions.
  if (config === null || typeof config !== 'object') {
    return [];
  }

  // Copy the stored list so callers cannot change the weak-map entry.
  return [...(SCHEMA_PARSERS.get(config) ?? [])];
}


/******************************************************************************/


/* Normalize one parser extension name, or return null when it is invalid. */
function parserExtensionKey(value) {
  if (typeof value !== 'string') {
    return null;
  }

  // Accept names like 'ini', '.INI', and ' .ini ' in one canonical form.
  const text = value.trim().toLowerCase();
  if (text === '' || text === '.') {
    return null;
  }

  return text.startsWith('.') === true ? text : `.${text}`;
}


/* True when a value is a plain options object that can be copied and merged. */
function isPlainOptions(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value) === true) {
    return false;
  }

  // Only plain objects copy and merge without losing their identity rules.
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}


/******************************************************************************/


/* Build the schema globals for one evaluation. The library keeps its types and
 * parsers in process-wide registries, where a second registration fails. The
 * schema is evaluated again on every edit, so registerType and registerParser
 * collect entries for this run and hand them to defineConfig as instance-scoped
 * options instead.
 *
 * loadEnv reads the virtual files of the current load with the simulated cwd
 * and a copy of the simulated environment, so it works on the first run and
 * never touches a real process. */
function createSchemaGlobals() {
  const localTypes = {};
  const localParsers = {};

  // Register a type for this schema evaluation only.
  const localRegisterType = (name, definition) => {
    const key = typeof name === 'string' ? name : String(name);
    if (Object.hasOwn(localTypes, key) === true) {
      throw new Error(`the '${key}' type is already registered`);
    }
    localTypes[key] = definition;
  };

  // Register a parser extension for this schema evaluation only.
  const localRegisterParser = (extension, parse) => {
    if (typeof extension !== 'string') {
      throw new TypeError('a parser extension must be a string');
    }

    const key = parserExtensionKey(extension);
    if (key === null) {
      throw new TypeError('a parser extension must not be empty');
    }

    if (typeof parse !== 'function') {
      throw new TypeError(`the parser for '${key}' must be a function`);
    }

    if (Object.hasOwn(localParsers, key) === true) {
      throw new Error(`a parser for the '${key}' extension is already registered`);
    }

    localParsers[key] = parse;
  };

  // Add this evaluation's local types and parsers to defineConfig() options.
  // The library's signature has the schema alone as one argument, and options
  // first when a second argument is given.
  function localDefineConfig(options, schema) {
    if (arguments.length < 2) {
      // One argument is the schema; two arguments are options then schema.
      schema = options;
      options = {};
    }

    if (isPlainOptions(options) === false) {
      return defineConfig(options, schema);
    }

    // Copy options so this run's local registrations leave caller data alone.
    const next = { ...options };
    if (Object.keys(localTypes).length > 0) {
      next.types = { ...localTypes, ...(next.types ?? {}) };
    }

    if (Object.keys(localParsers).length > 0) {
      next.parsers = { ...localParsers, ...(next.parsers ?? {}) };
    }

    const config = defineConfig(next, schema);
    // Record the registered parser extensions for the UI's parser list.
    const extensions = Object.keys(next.parsers ?? {})
      .map(parserExtensionKey)
      .filter(extension => extension !== null);
    SCHEMA_PARSERS.set(config, [...new Set(extensions)]);
    return config;
  }

  // Give loadEnv() the simulated folder and a copy of the simulated environment
  // by default, so it reads the same files and rows as a load.
  const localLoadEnv = (files = '.env', options) => {
    // Invalid options pass through so loadEnv() raises its own type error.
    if (options !== undefined && (options === null || typeof options !== 'object' || Array.isArray(options) === true)) {
      return loadEnv(files, options);
    }

    return loadEnv(files, {
      cwd: browserProcess.cwd(),
      env: { ...browserProcess.env },
      ...(options ?? {}),
    });
  };

  const implementations = {
    defineConfig: localDefineConfig,
    infer,
    registerType: localRegisterType,
    registerParser: localRegisterParser,
    loadEnv: localLoadEnv,
    getOsConfigDir,
    resolve: pathShim.resolve,
    formatDuration,
    parserError,
    ConfigValidationError,
  };
  const values = orderedValues(SCHEMA_GLOBAL_NAMES, implementations, 'schema global');

  return Object.fromEntries(SCHEMA_GLOBAL_NAMES.map((name, index) => [name, values[index]]));
}


/******************************************************************************/


/* Error raised when schema code is invalid or cannot be evaluated. */
export class SchemaError extends Error {
  // Create the error with the given message.
  constructor(message) {
    super(message);
    this.name = 'SchemaError';
  }
}


/******************************************************************************/


/* Return the message of an error value, or its string form. */
function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}


/******************************************************************************/


/* Evaluate the schema editor code. The code is a function body and has to
 * return the result of defineConfig().
 *
 * When options.files is given, those virtual files are put in place first so a
 * schema can call loadEnv() during evaluation and see the same files the
 * following load will read. options.platform and options.env set the simulated
 * platform and process environment before the schema runs. */
export function evaluateSchema(code, options = {}) {
  if (typeof code !== 'string') {
    throw new SchemaError('Schema code must be text.');
  }

  // Apply the simulated platform and environment before schema code runs;
  // top-level getOsConfigDir() calls read them from the shims.
  setPlatform(options.platform ?? DEFAULT_PLATFORM);
  setEnvironment(options.env ?? {});

  // Stage virtual files so loadEnv() sees what the load will read.
  setFiles(options.files ?? {});

  // Build fresh local registries for this evaluation.
  const globals = createSchemaGlobals();
  let config;
  try {
    // Run the schema body with only the shared globals in scope.
    const build = new Function(...SCHEMA_GLOBAL_NAMES, `"use strict";\n${code}`);
    config = build(...SCHEMA_GLOBAL_NAMES.map(name => globals[name]));
  }
  catch (error) {
    // Surface parse or evaluation errors as SchemaError for the UI.
    throw new SchemaError(errorText(error));
  }

  // Require the full Config surface that the rest of the app calls.
  const isConfig = config !== null && typeof config === 'object' &&
    typeof config.load === 'function' &&
    typeof config.get === 'function' &&
    typeof config.dump === 'function' &&
    typeof config.describe === 'function' &&
    typeof config.validate === 'function';

  if (isConfig === false) {
    throw new SchemaError(
      'Schema code must return a Config. End your code with return defineConfig({ ... }).'
    );
  }

  return config;
}


/******************************************************************************/


/* Turn environment panel rows into the plain env object the library needs. */
export function rowsToEnv(rows = []) {
  const env = {};

  for (const row of rows) {
    const name = typeof row?.name === 'string' ? row.name.trim() : '';
    if (name === '') {
      // Blank names are editing placeholders, not real variables.
      continue;
    }

    // Keep blank values as empty strings so loadEnv() sees defined variables.
    env[name] = row.value === undefined || row.value === null ? '' : String(row.value);
  }

  return env;
}


/******************************************************************************/


/* Read a nested value from a dump object by its dotted field path. */
function getAtPath(root, fieldPath) {
  let node = root;

  // Follow each dotted segment and bail out at the first missing branch.
  for (const part of fieldPath.split('.')) {
    if (node === null || typeof node !== 'object' || Object.hasOwn(node, part) === false) {
      return undefined;
    }

    node = node[part];
  }

  return node;
}


/******************************************************************************/


/* Return describe() results, or an empty list when the config is not usable
 * yet. */
function safeDescribe(config) {
  // describe() can throw before the config is usable; treat that as empty.
  try {
    return config.describe();
  }
  catch {
    return [];
  }
}


/******************************************************************************/


/* Return sampleConfig() output, or null when the config is not usable yet. */
function safeSampleConfig(config) {
  // sampleConfig() can fail for the same reason; report no sample.
  try {
    return config.sampleConfig();
  }
  catch {
    return null;
  }
}


/******************************************************************************/


/* Schema defaults for the read-only Defaults tab. Static defaults come from
 * Config#default(); dynamic and runtime defaults have no static value. */
function defaultEntries(config) {
  return safeDescribe(config).map(info => {
    let defaultValue;
    let hasDefault = false;

    // Dynamic and runtime defaults have no static value until load time.
    if (info.dynamic !== true && info.runtime !== true && typeof config.default === 'function') {
      try {
        defaultValue = config.default(info.path);
        hasDefault = defaultValue !== undefined;
      }
      catch {
        // A throwing default getter means this field has no visible default.
        hasDefault = false;
      }
    }

    return { ...info, hasDefault, defaultValue: hasDefault ? defaultValue : undefined };
  });
}


/******************************************************************************/


/* Return the source of a field, or 'none' when it cannot be read. */
function safeSource(config, fieldPath) {
  // An unresolved or broken source lookup has no useful source to show.
  try {
    return config.source(fieldPath);
  }
  catch {
    return 'none';
  }
}


/******************************************************************************/


/* Turn a validation error into plain error records for the UI. */
function plainErrors(error) {
  // Validation aggregates carry per-field records; keep only UI fields.
  if (error instanceof ConfigValidationError || (error !== null && typeof error === 'object' && Array.isArray(error.errors) === true)) {
    return error.errors.map(entry => ({
      path: entry.path ?? '',
      source: entry.source ?? '',
      code: entry.code ?? '',
      message: entry.message ?? '',
    }));
  }

  // Other errors have no per-field list to flatten.
  return [];
}


/******************************************************************************/


/* Build the result shape for a failed load. */
function failureResult(config, warnings, error) {
  // Keep partial describe/default data so the UI can still show what it knows.
  return {
    ok: false,
    error: {
      name: error?.name ?? 'Error',
      message: errorText(error),
      errors: plainErrors(error),
    },
    warnings: [...warnings],
    fields: [],
    dump: null,
    describe: safeDescribe(config),
    defaults: defaultEntries(config),
    sampleConfig: safeSampleConfig(config),
    parsers: schemaParsers(config),
  };
}


/******************************************************************************/


/* Build the result shape for a successful load. */
function successResult(config, warnings) {
  // Include source and docs so each field row can display both.
  const dump = config.dump({ includeSource: true, includeDocs: true });
  const described = config.describe();

  const fields = described.map(info => {
    // A dump leaf carries the loaded value, doc and source when it exists.
    const leaf = getAtPath(dump, info.path);
    const hasValue = leaf !== undefined && leaf !== null && typeof leaf === 'object' && Object.hasOwn(leaf, 'value') === true;

    return {
      path: info.path,
      type: info.type,
      doc: hasValue === true && typeof leaf.doc === 'string' ? leaf.doc : info.doc,
      env: info.env,
      arg: info.arg,
      short: info.short,
      required: info.required,
      nullable: info.nullable,
      sensitive: info.sensitive,
      dynamic: info.dynamic,
      runtime: info.runtime,
      hasValue,
      value: hasValue === true ? leaf.value : undefined,
      source: hasValue === true && typeof leaf.source === 'string' ? leaf.source : safeSource(config, info.path),
    };
  });

  return {
    ok: true,
    error: null,
    warnings: [...warnings],
    fields,
    dump,
    describe: described,
    defaults: defaultEntries(config),
    sampleConfig: safeSampleConfig(config),
    parsers: schemaParsers(config),
  };
}


/******************************************************************************/


/* Snapshot a loaded Config again, for example after the console calls set(). */
export function snapshotConfig(config, warnings = []) {
  // A snapshot can fail after console edits; report that as a failed load.
  try {
    return successResult(config, warnings);
  }
  catch (error) {
    return failureResult(config, warnings, error);
  }
}


/******************************************************************************/


/* Build the virtual files for one set of inputs. evaluateSchema() and
 * loadInputs() both use this so schema code calling loadEnv() sees the same
 * files as the load that follows. The paths follow the selected platform. */
export function virtualFilesFor(options = {}) {
  const {
    platform = DEFAULT_PLATFORM,
    dotenvEnabled = DEFAULT_LOAD_INPUTS.dotenvEnabled,
    dotenvName = DEFAULT_LOAD_INPUTS.dotenvName,
    dotenvContent = DEFAULT_LOAD_INPUTS.dotenvContent,
    configEnabled = DEFAULT_LOAD_INPUTS.configEnabled,
    configFormat = DEFAULT_LOAD_INPUTS.configFormat,
    configContent = DEFAULT_LOAD_INPUTS.configContent,
  } = options;

  const filename = configFilename(configFormat);
  const cwd = platformCwd(platform);
  const virtualFiles = {};
  const files = [];

  // Put the config file in the virtual working folder when its panel is on.
  if (configEnabled === true) {
    files.push(filename);
    virtualFiles[platformPath(platform, filename)] = String(configContent ?? '');
  }

  // Dotenv is found by name at load time, so it is not in the file list.
  if (dotenvEnabled === true) {
    virtualFiles[platformPath(platform, dotenvName)] = String(dotenvContent ?? '');
  }

  return { cwd, files, virtualFiles };
}


/******************************************************************************/


/* Run one load with the given inputs against a Config. Everything is in memory.
 *
 * The config and .env files are put into the virtual filesystem, the
 * environment comes from the rows, and argv comes from the command line
 * text. */
export function loadInputs(options = {}) {
  const {
    config,
    envRows = [],
    dotenvEnabled = DEFAULT_LOAD_INPUTS.dotenvEnabled,
    dotenvName = DEFAULT_LOAD_INPUTS.dotenvName,
    cliText = DEFAULT_LOAD_INPUTS.cliText,
    strict = DEFAULT_LOAD_INPUTS.strict,
    parseCli = DEFAULT_LOAD_INPUTS.parseCli,
    expandEnv = DEFAULT_LOAD_INPUTS.expandEnv,
    context = {},
    values = {},
  } = options;

  // Return the same shape as other early failures so the UI stays predictable.
  if (config === null || typeof config !== 'object') {
    return {
      ok: false,
      error: { name: 'SchemaError', message: 'Define a schema before loading.', errors: [] },
      warnings: [],
      fields: [],
      dump: null,
      describe: [],
      defaults: [],
      sampleConfig: null,
      parsers: [],
    };
  }

  const warnings = [];
  let tokens = [];
  const env = rowsToEnv(envRows);

  // Apply the simulated platform and environment before the parse and load;
  // dynamic defaults call getOsConfigDir() and resolve() through the shims.
  setPlatform(options.platform ?? DEFAULT_PLATFORM);
  setEnvironment(env);

  if (parseCli === true) {
    // Parse CLI text before loading so an argv error keeps its error shape.
    const parsed = tokenizeArguments(cliText);

    if (parsed.error !== null) {
      return {
        ok: false,
        error: { name: 'ArgumentError', message: parsed.error, errors: [] },
        warnings,
        fields: [],
        dump: null,
        describe: safeDescribe(config),
        defaults: defaultEntries(config),
        sampleConfig: safeSampleConfig(config),
        parsers: schemaParsers(config),
      };
    }

    tokens = parsed.tokens;
  }

  // Stage virtual files before loading; schema code may read them too.
  const { cwd, files, virtualFiles } = virtualFilesFor(options);
  setFiles(virtualFiles);

  // Load only in memory so demo rows never leak into process.env.
  const loadOptions = {
    cwd,
    files,
    envFiles: dotenvEnabled === true ? dotenvName : false,
    env,
    argv: tokens,
    values,
    context,
    populateProcessEnv: false,
    parseCli: parseCli === true,
    strict: ['error', 'warn', 'ignore'].includes(strict) === true ? strict : 'error',
    expandEnv: expandEnv === true,
    onWarn: message => warnings.push(String(message)),
  };

  try {
    config.load(loadOptions);
    return successResult(config, warnings);
  }
  catch (error) {
    // Preserve warnings and partial metadata alongside the load error.
    return failureResult(config, warnings, error);
  }
}


/******************************************************************************/


/* Console expression parsing and evaluation. */


const REGEX_PREFIX = new Set([
  '(', '[', '{', ',', ';', ':', '?', '=', '!', '&', '|',
  '+', '-', '*', '%', '^', '~', '<', '>',
]);

const REGEX_KEYWORDS = new Set([
  'return', 'case', 'throw', 'else', 'do', 'typeof', 'void', 'delete',
  'in', 'of', 'new', 'yield', 'await', 'instanceof',
]);

const CONTINUATION_START = new Set([
  '+', '-', '*', '/', '%', '.', '?', ':', ',', ')', ']', '}', '&', '|',
  '^', '<', '>', '=', '!', '`',
]);


/******************************************************************************/


/* Report whether a slash at this position starts a regex literal rather than
 * division. */
function regexCanStart(mask, index) {
  // Skip whitespace so a slash after spaces is judged by the last real token.
  let cursor = index - 1;

  while (cursor >= 0 && /\s/.test(mask[cursor]) === true) {
    cursor -= 1;
  }
  if (cursor < 0) {
    return true;
  }

  const char = mask[cursor];
  if (REGEX_PREFIX.has(char) === true) {
    return true;
  }

  // Slashes after identifiers are division; check whether the identifier is a
  // keyword that can precede a regular expression instead.
  if (/[A-Za-z0-9_$]/.test(char) === false) {
    return false;
  }

  let start = cursor;
  while (start >= 0 && /[A-Za-z0-9_$]/.test(mask[start]) === true) {
    start -= 1;
  }

  return REGEX_KEYWORDS.has(mask.slice(start + 1, cursor + 1));
}


/******************************************************************************/


/* Replace strings, template bodies, regular expressions and comments with
 * spaces of the same length. Delimiters stay so the end of a literal is still a
 * visible token. */
function maskJavaScript(code) {
  // Scan once, hiding literal and comment contents behind spaces.
  const mask = new Array(code.length).fill(' ');
  let index = 0;

  while (index < code.length) {
    const char = code[index];
    const next = code[index + 1];

    // A line comment hides everything up to the newline.
    if (char === '/' && next === '/') {
      mask[index] = ' ';
      mask[index + 1] = ' ';
      index += 2;

      while (index < code.length && code[index] !== '\n') {
        mask[index] = ' ';
        index += 1;
      }

      continue;
    }

    // A block comment hides everything through its closing delimiter.
    if (char === '/' && next === '*') {
      mask[index] = ' ';
      mask[index + 1] = ' ';
      index += 2;

      while (index < code.length && !(code[index] === '*' && code[index + 1] === '/')) {
        mask[index] = ' ';
        index += 1;
      }

      if (index < code.length) {
        mask[index] = ' ';
        mask[index + 1] = ' ';
        index += 2;
      }

      continue;
    }

    // Keep quotes visible while hiding string or template text.
    if (char === "'" || char === '"' || char === '`') {
      const quote = char;
      mask[index] = quote;
      index += 1;

      while (index < code.length) {
        const current = code[index];

        if (current === '\\') {
          mask[index] = ' ';
          if (index + 1 < code.length) {
            mask[index + 1] = ' ';
            index += 2;
          }
          else {
            index += 1;
          }

          continue;
        }

        if (current === quote) {
          mask[index] = quote;
          index += 1;

          break;
        }

        mask[index] = ' ';
        index += 1;
      }

      continue;
    }

    // A slash in regex position starts a literal; keep its delimiters visible.
    if (char === '/' && regexCanStart(mask, index) === true) {
      mask[index] = '/';
      index += 1;
      let inClass = false;

      while (index < code.length) {
        const current = code[index];

        if (current === '\\') {
          mask[index] = ' ';
          if (index + 1 < code.length) {
            mask[index + 1] = ' ';
            index += 2;
          }
          else {
            index += 1;
          }

          continue;
        }

        if (current === '[') {
          // A slash inside a character class does not close the literal.
          inClass = true;
        }
        else if (current === ']') {
          inClass = false;
        }
        else if (current === '/' && inClass === false) {
          mask[index] = '/';
          index += 1;

          break;
        }
        else if (current === '\n') {
          mask[index] = ' ';
          index += 1;

          break;
        }
        mask[index] = ' ';
        index += 1;
      }

      // Consume regex flags so they are not mistaken for identifiers later.
      while (index < code.length && /[A-Za-z]/.test(code[index]) === true) {
        mask[index] = ' ';
        index += 1;
      }

      continue;
    }

    mask[index] = char;
    index += 1;
  }

  return mask.join('');
}


/******************************************************************************/


/* Build statement bodies whose final top-level expression is returned. A
 * trailing comment or several statements then work like they do in a REPL. */
function statementExpressionBodies(code) {
  const mask = maskJavaScript(code);
  const boundaries = [];
  let round = 0;
  let square = 0;
  let curly = 0;

  // Scan masked characters so only top-level separators become boundaries.
  for (let index = 0; index < mask.length; index += 1) {
    const char = mask[index];

    if (char === '(') {
      round += 1;
    }
    else if (char === ')') {
      round -= 1;
    }
    else if (char === '[') {
      square += 1;
    }
    else if (char === ']') {
      square -= 1;
    }
    else if (char === '{') {
      curly += 1;
    }
    else if (char === '}') {
      curly -= 1;
    }
    else if (round === 0 && square === 0 && curly === 0) {
      if (char === ';' || char === '\n') {
        boundaries.push(index);
      }
    }
  }

  // Ignore trailing blank space and semicolons to find the final expression.
  let end = mask.length - 1;
  while (end >= 0 && (/\s/.test(mask[end]) === true || mask[end] === ';')) {
    end -= 1;
  }

  if (end < 0) {
    return [];
  }

  const bodies = [];
  const seen = new Set();

  // Add one statement suffix of the code as a candidate function body.
  const addCandidate = start => {
    const expression = code.slice(start, end + 1).trim();
    if (expression === '') {
      return;
    }

    // Wrap the suffix as a return expression and keep earlier statements.
    const prefix = code.slice(0, start);
    const suffix = code.slice(end + 1);
    const separator = prefix !== '' && /\n$/.test(prefix) === false ? '\n' : '';
    const body = `${prefix}${separator}return (\n${expression}\n);\n${suffix}`;

    if (seen.has(body) === false) {
      seen.add(body);
      bodies.push(body);
    }
  };

  // Try the shortest suffix first so earlier statements stay in the body.
  for (let cursor = boundaries.length - 1; cursor >= 0; cursor -= 1) {
    const boundary = boundaries[cursor];
    if (boundary >= end) {
      continue;
    }

    if (mask[boundary] === '\n') {
      // Keep continuations such as '+' on the same side of the split.
      let next = boundary + 1;
      while (next < code.length && /\s/.test(code[next]) === true) {
        next += 1;
      }

      if (next < code.length && CONTINUATION_START.has(code[next]) === true) {
        continue;
      }
    }

    addCandidate(boundary + 1);
  }

  // Fall back to returning the whole body as the final expression.
  addCandidate(0);
  return bodies;
}


/******************************************************************************/


/* Evaluate one console expression against the current Config. A plain value or
 * call is wrapped in return (...); statements fall back to a function body so a
 * trailing comment and multiple lines both work. The simulated platform and
 * process environment come from the last schema or load call. */
export function evaluateExpression(expression, config) {
  const source = typeof expression === 'string' ? expression.trim() : '';
  if (source === '') {
    return { ok: false, error: { name: 'InputError', message: 'Type an expression to evaluate.' }, display: '' };
  }

  if (source === ';' || /^[;\s]+$/.test(source) === true) {
    return { ok: false, error: { name: 'InputError', message: 'Type an expression to evaluate.' }, display: '' };
  }

  // Console helpers close over the active Config and expose its methods.
  const helpers = {
    config,
    get: path => config.get(path),
    set: (path, value) => config.set(path, value),
    dump: options => config.dump(options),
    describe: () => config.describe(),
    source: path => config.source(path),
    validate: () => config.validate(),
  };

  const globals = createSchemaGlobals();
  const names = [...CONSOLE_HELPER_NAMES, ...SCHEMA_GLOBAL_NAMES];

  // Resolve helpers and globals in shared order so argument slots stay aligned.
  const values = [
    ...orderedValues(CONSOLE_HELPER_NAMES, helpers, 'console helper'),
    ...orderedValues(SCHEMA_GLOBAL_NAMES, globals, 'schema global'),
  ];

  // Compile and run one candidate function body with the console helpers.
  const execute = body => {
    let run;
    try {
      // Compile separately so syntax errors stay distinct from runtime throws.
      run = new Function(...names, `"use strict";\n${body}`);
    }
    catch (error) {
      return { compiled: false, error };
    }

    try {
      // Run with helpers and globals in the same argument order as names.
      return { compiled: true, ok: true, value: run(...values) };
    }
    catch (error) {
      return { compiled: true, ok: false, error };
    }
  };

  // Convert an execution outcome into the console result shape.
  const resultFor = outcome => {
    if (outcome.ok === true) {
      return { ok: true, error: null, display: formatReplValue(outcome.value), value: outcome.value };
    }

    // Keep the original error details for display and structured errors.
    const error = outcome.error;

    return {
      ok: false,
      error: {
        name: error?.name ?? 'Error',
        message: errorText(error),
        errors: plainErrors(error),
      },
      display: '',
    };
  };

  // Try the expression form first; fall back to statement bodies if it fails.
  const expressionResult = execute(`return (\n${source}\n);`);
  if (expressionResult.compiled === true) {
    return resultFor(expressionResult);
  }

  // Try suffixes as statement bodies so trailing comments and statements work.
  for (const body of statementExpressionBodies(source)) {
    const outcome = execute(body);
    if (outcome.compiled === true) {
      return resultFor(outcome);
    }
  }

  // Last resort: run the source as a plain statement body.
  const statementResult = execute(source);
  if (statementResult.compiled === true) {
    return resultFor(statementResult);
  }

  return resultFor(expressionResult);
}


/******************************************************************************/
