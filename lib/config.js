/******************************************************************************/


import path from 'node:path';

import { inspect } from 'node:util';

import { ConfigValidationError, describeParseError, formatValue } from './errors.js';
import { buildSchema, isRequiredField } from './schema.js';
import { parseCli } from './cli.js';
import { applyEnvValues, expandEnvValues, externalEnvValueWins, readEnvFiles } from './env.js';
import { createParserRegistry } from './parsers.js';
import { createTypeRegistry } from './types.js';
import {
  checkBoolean, checkEnvironment, checkObject, checkOptions, checkPlainObject,
  checkString, errorMessage, errorValue, isPlainObject, readTextFile, setOwn,
} from './util.js';


/******************************************************************************/


/* The options that defineConfig() and Config accept. */
const CONFIG_OPTIONS = new Set(['types', 'parsers', 'redactionText', 'parseErrors']);


/* The modes that control what a report says about a file that a parser
 * refused. */
const PARSE_ERROR_MODES = new Set(['safe', 'detail']);


/* The options that load() accepts. */
const LOAD_OPTIONS = new Set([
  'context', 'cwd', 'files', 'values', 'envFiles', 'populateProcessEnv',
  'env', 'argv', 'parseCli', 'strict', 'onWarn', 'expandEnv',
]);


/* The modes that control how an unknown key in a configuration file is
 * treated. */
const STRICT_MODES = new Set(['error', 'warn', 'ignore']);


/* The options that dump() accepts. */
const DUMP_OPTIONS = new Set(['includeSource', 'includeDocs']);


/******************************************************************************/


/* Helper function that throws a TypeError when a condition is false. */
const assert = (condition, message) => {
  if (condition === false) {
    throw new TypeError(message);
  }
};


/******************************************************************************/


/* Turn a list of files into a list of entries to handle.
 * This handles both the notion of optional files that can be missing, and files
 * that must exist. */
function normalizeFiles(files, context) {
  // Turn it into a list if it isn't already.
  const list = Array.isArray(files) === true ? files : [files];
  const entries = [];

  // Scan over every entry in the list; if it's a non empty string, then we add
  // it to the list, and indicate that it's not required.
  //
  // An entry can be an object, which allows it to be specified to exist at a
  // given path AND be required. An entry can be a function, which is called
  // with the load context to produce either of the other two forms.
  for (const item of list) {
    const entry = typeof item === 'function' ? item({ context }) : item;

    // If it's a string, it's a path that is not required.
    if (typeof entry === 'string' && entry !== '') {
      entries.push({ path: entry, required: false });
      continue;
    }

    // Objects with a path key specify paths that might be required, and can
    // name the parser that reads the file.
    if (isPlainObject(entry) === true && typeof entry.path === 'string' && entry.path !== '') {
      if (entry.required !== undefined) {
        checkBoolean(entry.required, `the required flag for '${entry.path}'`);
      }

      if (entry.format !== undefined) {
        if (typeof entry.format !== 'string') {
          throw new TypeError(`the format for '${entry.path}' must be a string`);
        }

        if (entry.format.trim() === '') {
          throw new TypeError(`the format for '${entry.path}' must be a non-empty string`);
        }
      }

      entries.push({
        path: entry.path,
        required: entry.required === true,
        format: entry.format,
      });
      continue;
    }

    // We don't know what it is.
    throw new TypeError('files must contain filenames or objects with a path');
  }

  return entries;
}


/******************************************************************************/


/* Copy a value out of the schema or out of the resolved configuration.
 *
 * Arrays, plain objects, dates, maps and sets are copied, so the result shares
 * no mutable state with the source. A URL is either cloned, for a value that
 * code will use, or turned into its string form, for a value that will be
 * serialized.
 *
 * The string form is what dump() and describe() need; the clone is what a
 * dynamic default gets, so that changing the value cannot change the schema for
 * the next load. */
function copyValue(value, urlForm) {
  if (value instanceof URL) {
    return urlForm === 'string' ? value.href : new URL(value.href);
  }

  if (value instanceof Date) {
    return new Date(value.getTime());
  }

  if (value instanceof Map) {
    const result = new Map();

    for (const [key, item] of value) {
      result.set(copyValue(key, urlForm), copyValue(item, urlForm));
    }

    return result;
  }

  if (value instanceof Set) {
    const result = new Set();

    for (const item of value) {
      result.add(copyValue(item, urlForm));
    }

    return result;
  }

  if (Array.isArray(value) === true) {
    return value.map(item => copyValue(item, urlForm));
  }

  if (isPlainObject(value) === true) {
    const result = {};

    for (const [key, item] of Object.entries(value)) {
      setOwn(result, key, copyValue(item, urlForm));
    }

    return result;
  }

  return value;
}


/******************************************************************************/


/* Check the provided options that are given to a dump call. This controls what
 * the dump actually does. */
function readDumpOptions(options) {
  // Get the source options; this has to be an object with known keys.
  const source = options ?? {};
  checkOptions(source, DUMP_OPTIONS, 'dump');

  // Get the values for whether we should include the source and document fields
  // or not.
  const includeSource = source.includeSource ?? false;
  const includeDocs = source.includeDocs ?? false;

  checkBoolean(includeSource, 'includeSource');
  checkBoolean(includeDocs, 'includeDocs');

  return { includeSource, includeDocs };
}


/******************************************************************************/


/* A circular dynamic default is a schema problem, not a bad field value. It
 * keeps stopping the load with a bare error instead of joining the report. */
class DynamicCycleError extends Error {}


/******************************************************************************/


/* This class represents a configuration instance, created by the
 * defineConfig(). function.
 *
 * Defining a schema doesn't perform any I/O. Everything that reads the
 * environment or the filesystem happens in load(), in one deterministic pass.
 *
 * Thus this just does the setup. */
class Config {
  // The schema as a set of maps, built once when the instance is created.
  #schema;

  // The type and parser registries that this instance uses.
  #types;
  #parsers;

  // The text that stands in for a sensitive value when it is shown.
  #redactionText;

  // How much of a parser's own error text a report shows.
  #parseErrors;

  // True once a load has succeeded; the accessors refuse to work before that
  // rather than returning a half-built configuration to protect people from
  // themselves.
  #loaded = false;

  // The resolved value and provenance of every field.
  #resolved = new Map();
  #sources = new Map();

  // Programmatic overrides from set(), which outrank every other layer.
  #overrides = new Map();

  // The layers from the last successful load, so that set() and validate() can
  // resolve again without re-reading the filesystem.
  #layers = null;


  /****************************************************************************/


  /* Set up the object based on the provided schema and config options. */
  constructor(schema, options = {}) {
    // Options needs to be an object that contains only the keys we know about.
    checkOptions(options, CONFIG_OPTIONS, 'config');

    // Validate that the text for marking something redacted is not empty
    // because that is heavily confusing.
    const redactionText = options.redactionText ?? '[REDACTED]';
    checkString(redactionText, 'redactionText');

    // The safe text is the default, because a parser message can hold the line
    // that failed and a file level error has no field to redact.
    const parseErrors = options.parseErrors ?? 'safe';
    assert(
      PARSE_ERROR_MODES.has(parseErrors) === true,
      `parseErrors must be one of: ${[...PARSE_ERROR_MODES].join(', ')}`
    );

    // Set up and parse the registry of types and parsers, then build the schema
    this.#types = createTypeRegistry(options.types);
    this.#parsers = createParserRegistry(options.parsers);
    this.#schema = buildSchema(schema, this.#types);

    // Store the redaction text and the parse error mode for later.
    this.#redactionText = redactionText;
    this.#parseErrors = parseErrors;
  }


  /****************************************************************************/


  /* Load and resolve a configuration from all of the possible layers, in
   * precedence order.
   *
   * The first successful call fixes the layers and makes the instance usable.
   *
   * Sibsequently, a call starts again from the files and the environment, and
   * clears any overrides made with set() since the the last load. */
  load(options = {}) {
    // Verify that the options given are an object with only known keys.
    checkOptions(options, LOAD_OPTIONS, 'load');

    // Grab out all of the values, putting a default value into them if the
    // provided object doesn't already have that value.
    const context = options.context === undefined ? {} : options.context;
    const cwd = options.cwd === undefined ? process.cwd() : options.cwd;
    const files = options.files === undefined ? [] : options.files;
    const values = options.values === undefined ? {} : options.values;
    const envFiles = options.envFiles === undefined ? '.env' : options.envFiles;

    // Mirroring .env values into the environment is the default, because a core
    // app often needs a third party library to read them.
    //
    // A child that shares a host process, like an Omphalos bundle, passes
    // false, so that it does not change the host environment. This is a
    // decision for each load call.
    const populateProcessEnv = options.populateProcessEnv === undefined
      ? true
      : options.populateProcessEnv;
    const env = options.env === undefined ? process.env : options.env;
    const expandEnv = options.expandEnv === undefined ? false : options.expandEnv;
    const argv = options.argv === undefined ? process.argv.slice(2) : options.argv;
    const useCli = options.parseCli === undefined ? true : options.parseCli;
    const strict = options.strict === undefined ? 'error' : options.strict;
    const onWarn = options.onWarn === undefined ? console.warn : options.onWarn;

    // Verify that all provided options are of a correct type and look correct.
    checkObject(context, 'context');
    checkString(cwd, 'cwd');
    checkPlainObject(values, 'values');
    checkBoolean(populateProcessEnv, 'populateProcessEnv');
    checkEnvironment(env, 'env');
    checkBoolean(expandEnv, 'expandEnv');
    assert(Array.isArray(argv) === true && argv.every(item => typeof item === 'string'), 'argv must be an array of strings');
    checkBoolean(useCli, 'parseCli');
    assert(STRICT_MODES.has(strict) === true, `strict must be one of: ${[...STRICT_MODES].join(', ')}`);
    assert(typeof onWarn === 'function', 'onWarn must be a function');

    // To start with, start unloaded.
    this.#loaded = false;

    // Load any given configuration files.
    const errors = [];
    const fileValues = this.#loadConfigFiles(normalizeFiles(files, context), cwd, errors, strict, onWarn);

    // Caller supplied values sit above the files and below the environment. The
    // walk is the same as a file's, so a nested object names a group and a
    // dotted key names a field.
    const valueValues = this.#flattenLayer(values, '', {
      source: 'values',
      where: 'the load values',
      from: 'the load values',
    }, errors, strict, onWarn);

    // If we got any environment files, then read those now. The values are
    // copied into the target environment only after a successful load.
    // load() never overrides a real external value, so an external value that
    // this call will not replace is used by a reference as literal text.
    let envParsed = {};
    if (envFiles !== false) {
      const read = readEnvFiles(envFiles, { cwd });
      envParsed = expandEnv === true
        ? expandEnvValues(read.parsed, { env, apply: populateProcessEnv })
        : read.parsed;
    }

    // The environment layer is the real environment with the .env values
    // underneath it, so existing variables always win over a file even when the
    // file was loaded into the process environment.
    //
    // The map has no prototype, so a variable named "__proto__" is an ordinary
    // key here instead of a change to the object.
    const envLayer = Object.create(null);
    for (const key of Object.keys(envParsed)) {
      setOwn(envLayer, key, envParsed[key]);
    }

    // A key that holds undefined is not a value, so it must not hide a file
    // value or a default. Node turns an assignment of undefined into the string
    // "undefined", but a custom environment object or the env option can hold a
    // real undefined.
    for (const key of Object.keys(env)) {
      const value = env[key];

      if (value === undefined) {
        continue;
      }

      // A key that an earlier load wrote and nothing changed is replaceable,
      // so it must not hide the new file value before the copy happens.
      if (envFiles !== false && populateProcessEnv === true &&
          key !== '__proto__' && Object.hasOwn(envParsed, key) === true &&
          externalEnvValueWins(env, key) === false) {
        continue;
      }

      setOwn(envLayer, key, value);
    }

    // If we have any values that might be derived from the command line, grab
    // those now. A missing value is a failure for that field; a generic parse
    // failure has no field, so it joins the error list directly.
    const cli = useCli === true ? parseCli(argv, this.#schema) : { values: new Map(), errors: [] };
    const cliErrors = new Map();

    for (const failure of cli.errors) {
      if (failure.path === '') {
        errors.push({
          path: '',
          source: 'cli',
          code: 'invalid',
          message: failure.message,
        });
      } else {
        cliErrors.set(failure.path, failure);
      }
    }

    const layers = {
      context,
      env: envLayer,
      cli: cli.values,
      cliErrors,
      values: valueValues,
      files: fileValues,
    };

    // Try to resolve the final data, in precendence order
    this.#overrides = new Map();
    try {
      this.#resolveAll(layers, errors);

      if (errors.length > 0) {
        throw new ConfigValidationError(errors);
      }

      // Only write .env values after validation succeeds, so a failed load
      // leaves the target environment unchanged.
      if (envFiles !== false && populateProcessEnv === true) {
        applyEnvValues(env, envParsed);
      }
    } catch (err) {
      this.#clearResolved();
      throw err;
    }

    // Store the list of layers, mark that we're loaded, and we're good to go.
    this.#layers = layers;
    this.#loaded = true;

    return this;
  }


  /****************************************************************************/


  /* Throw away everything that a load resolved, so that a failed load or set
   * cannot leave a half-built configuration behind. */
  #clearResolved() {
    this.#resolved.clear();
    this.#sources.clear();
    this.#loaded = false;
  }


  /****************************************************************************/


  /* True when a field takes its value only from the load context. */
  #isRuntime(fieldPath) {
    return this.#schema.fields.get(fieldPath).field.runtime === true;
  }


  /****************************************************************************/


  /* The main API for config; this returns the typed value of a field, the
   * object for a group, or the whole configuration when no path is given,
   * depending on the arguments. This can look inside object as well. */
  get(fieldPath) {
    this.#requireLoaded();

    if (fieldPath === undefined || fieldPath === '') {
      return this.#groupValues('');
    }

    if (typeof fieldPath !== 'string') {
      throw new TypeError('a field path must be a string');
    }

    if (this.#schema.fields.has(fieldPath) === true) {
      return this.#resolved.get(fieldPath);
    }

    if (this.#schema.groups.has(fieldPath) === true) {
      return this.#groupValues(fieldPath);
    }

    throw new Error(`no configuration field or group named '${fieldPath}'`);
  }


  /****************************************************************************/


  /* Return true when the path name provided has a field or group in the schema,
   * or false otherwise. This works even if the item does not have a value
   * currently. */
  has(fieldPath) {
    if (typeof fieldPath !== 'string' || fieldPath === '') {
      return false;
    }

    return this.#schema.fields.has(fieldPath) === true ||
           this.#schema.groups.has(fieldPath) === true;
  }


  /****************************************************************************/


  /* For any given field path, return the source of that field (a default
   * value, dynamically set, set from the environment, etc). */
  source(fieldPath) {
    this.#requireLoaded();
    this.#fieldRecord(fieldPath);

    return this.#sources.get(fieldPath);
  }


  /****************************************************************************/


  /* Load like load(), but with the choices that fit a child that shares the
   * host process already made.
   *
   * A bundle inside a host application reads no host .env file, takes nothing
   * from the host command line, and does not change the host environment. Its
   * own file, values and context are still the caller's to name, and any option
   * that the caller gives wins over these three. */
  childLoad(options = {}) {
    checkOptions(options, LOAD_OPTIONS, 'childLoad');

    const merged = {
      envFiles: false,
      parseCli: false,
      populateProcessEnv: false,
    };

    // An option that holds undefined means "not given", which is how load()
    // reads it. Leaving it out keeps the child default, so a variable that
    // happens to be undefined cannot turn a host layer back on.
    for (const key of Object.keys(options)) {
      if (options[key] !== undefined) {
        merged[key] = options[key];
      }
    }

    return this.load(merged);
  }


  /****************************************************************************/


  /* Return the static default that the schema gives a field, or undefined when
   * it has none.
   *
   * This works before load(), because it reads the schema and nothing else. A
   * dynamic default is a function, so there is no value to return; call get()
   * after load() to see what the function produced.
   *
   * A sensitive default is shown as the redaction text, which is what
   * describe() shows, because get() is the only place that a sensitive value
   * appears. An empty or null default stays as it is, since there is nothing
   * secret in it.
   *
   * The result is a copy, so a caller cannot change the schema by changing an
   * array or an object that came from here. */
  default(fieldPath) {
    const field = this.#fieldRecord(fieldPath).field;

    if (field.default === undefined || typeof field.default === 'function') {
      return undefined;
    }

    if (this.#isRedacted(field, field.default) === true) {
      return this.#redactionText;
    }

    return copyValue(field.default, 'keep');
  }


  /****************************************************************************/


  /* Override a field after it has been loaded. The value is validated with the
   * same strict rules as a value from a file, and any dynamic default that
   * depends on the field is resolved again.
   *
   * If the new value (or something that it changes) does not validate, the
   * previous override is restored and the errors are thrown. */
  set(fieldPath, value) {
    this.#requireLoaded();
    this.#fieldRecord(fieldPath);

    // A runtime field is derived from the load context, so there is no layer
    // here for an override to replace.
    if (this.#isRuntime(fieldPath) === true) {
      throw new Error(`'${fieldPath}' is a runtime field; it cannot be set`);
    }

    // Undefined is not a value; it removes an override so that the field falls
    // back to the layers that were loaded previously.
    if (value === undefined) {
      this.#overrides.delete(fieldPath);

      // Try to store the data now, doing validation.
      let errors;
      try {
        errors = this.#resolveAll(this.#layers);
      } catch (err) {
        // Removing an override restores a state that was valid at load, so
        // this cannot normally fail. If it does, the instance is left unusable
        // rather than half resolved.
        this.#clearResolved();
        throw err;
      }

      if (errors.length > 0) {
        this.#clearResolved();
        throw new ConfigValidationError(errors);
      }

      return this;
    }

    // See if we had a previous value or not, and what it was.
    const hadPrevious = this.#overrides.has(fieldPath);
    const previous = this.#overrides.get(fieldPath);

    // Store in the new value.
    this.#overrides.set(fieldPath, value);

    // Resolve the new value to ensure that it follows as expected.
    let errors;
    try {
      errors = this.#resolveAll(this.#layers);
    } catch (err) {
      // A circular default or another error still propagates, but the override
      // has to be rolled back.
      this.#restoreOverride(fieldPath, hadPrevious, previous);
      throw err;
    }

    // If there were errors, then we need to recover before we throw.
    if (errors.length > 0) {
      this.#restoreOverride(fieldPath, hadPrevious, previous);
      throw new ConfigValidationError(errors);
    }

    return this;
  }


  /****************************************************************************/


  /* Put the override map back the way it was and resolve again, so that a
   * failed set() does not leave the configuration half recomputed. If the
   * rollback itself fails, clear the state so the instance cannot look loaded
   * with missing values. */
  #restoreOverride(fieldPath, hadPrevious, previous) {
    if (hadPrevious === true) {
      this.#overrides.set(fieldPath, previous);
    } else {
      this.#overrides.delete(fieldPath);
    }

    let errors;
    try {
      errors = this.#resolveAll(this.#layers);
    } catch (err) {
      this.#clearResolved();
      throw err;
    }

    if (errors.length > 0) {
      this.#clearResolved();
      throw new ConfigValidationError(errors);
    }
  }


  /****************************************************************************/


  /* Check the values that are currently resolved, without reading any layer
   * again. This code is what catches a resolved array or object that
   * application code has changed in place to make sure that it's still correct
   * as far as the schema is concerned. */
  validate() {
    this.#requireLoaded();

    // Iterate over all of the fields, checking for issues.
    const errors = [];
    for (const fieldPath of this.#schema.fields.keys()) {
      const record = this.#schema.fields.get(fieldPath);
      const value = this.#resolved.get(fieldPath);

      if (value === undefined) {
        continue;
      }

      // A nullable field is allowed to be null, so a type validator that only
      // knows how to check a real value must not be asked about it.
      if (value === null && record.field.nullable === true) {
        continue;
      }

      this.#checkValue(record, value, errors);
    }

    // If there were any errors, throw them now.
    if (errors.length > 0) {
      throw new ConfigValidationError(errors);
    }

    return this;
  }


  /****************************************************************************/


  /* Return a plain object of the resolved values with sensitive fields replaced
   * by the redaction text; this allows easily dumping things for debug reasons.
   *
   * By default a leaf is its value. With includeSource or includeDocs, each
   * leaf becomes { value, source?, doc? }, which is useful for diagnostics and
   * for generating help text. */
  dump(options) {
    this.#requireLoaded();

    const { includeSource, includeDocs } = readDumpOptions(options);
    const leafOptions = { includeSource, includeDocs };

    return this.#buildObject(
      '',
      fieldPath => this.#dumpField(fieldPath, leafOptions),
      false
    );
  }


  /****************************************************************************/


  /* This returns an object with the schema metadata for every field, in the
   * order that the fields appeared in the schema. This value is used for help
   * output and example file generation. */
  describe() {
    return this.#schema.order.map(fieldPath => {
      // Get the field.
      const field = this.#schema.fields.get(fieldPath).field;

      // Determine if this is a dynamic field or not, and what its default
      // value would be, if anything.
      const dynamic = typeof field.default === 'function';
      let defaultValue = dynamic === true ? null : (field.default ?? null);

      // A sensitive default is shown as the redaction text, the same way that
      // dump() shows a value.
      if (this.#isRedacted(field, defaultValue) === true) {
        defaultValue = this.#redactionText;
      } else {
        defaultValue = copyValue(defaultValue, 'string');
      }

      // Create the object that represwents the information for this field.
      // This also populates items in as needed.
      const info = {
        path: fieldPath,
        type: field.type,
        doc: field.doc ?? null,
        env: field.env ?? null,
        arg: field.arg ?? null,
        short: field.short ?? null,
        required: isRequiredField(field),
        nullable: field.nullable === true,
        sensitive: field.sensitive === true,
        default: defaultValue,
        dynamic,
        runtime: field.runtime === true,
      };

      if (field.values !== undefined) {
        info.values = [...field.values];
      }

      if (field.items !== undefined) {
        info.items = field.items;
      }

      if (field.separator !== undefined) {
        info.separator = field.separator;
      }

      if (field.min !== undefined) {
        info.min = field.min;
      }

      if (field.max !== undefined) {
        info.max = field.max;
      }

      if (field.protocols !== undefined) {
        info.protocols = [...field.protocols];
      }

      if (field.allowZero !== undefined) {
        info.allowZero = field.allowZero;
      }

      return info;
    });
  }


  /****************************************************************************/


  /* This is implemented so that JSON.stringify() never exposes a sensitive
   * value even when a config object is logged by accident. */
  toJSON() {
    return this.dump();
  }


  /****************************************************************************/


  /* Return a string version of the dump call. */
  toString() {
    return JSON.stringify(this.dump(), null, 2);
  }


  /****************************************************************************/


  /* console.log() and the inspector go through here rather than showing the
   * internal maps. This basically acts like a call to dump() without having to
   * call it specifically. */
  [inspect.custom]() {
    if (this.#loaded === false) {
      return 'Config (not loaded)';
    }

    return this.dump();
  }


  /****************************************************************************/


  /* Read the given configuration files, in order. The content of later files
   * replace the content that was loaded by earlier files, on a key by key
   * basis.
   *
   * This also keeps records of the source of each piece of data that is kept,
   * so that it is possible to trace where everything came from. */
  #loadConfigFiles(entries, cwd, errors, strict, onWarn) {
    const values = new Map();

    // Iterate over all of the items that we were given and handle them.
    for (const entry of entries) {
      // Load the file; a file that is missing and not required is skipped.
      const file = readTextFile(entry.path, {
        cwd,
        required: entry.required,
        noun: 'configuration',
      });

      if (file === null) {
        continue;
      }

      // A file with no content adds no values, and JSON and JSON5 cannot parse
      // empty text. Skip it before the parser so every format behaves the same.
      if (file.content.trim() === '') {
        continue;
      }

      // Pick the parser named by the entry, or the one for its extension. A
      // format that no parser handles is a problem for this file, reported the
      // same way as a file that cannot be parsed, so that one load reports
      // every problem that it can see all at once.
      //
      // This lookup is our own code, so its message is safe to show.
      let parser;
      try {
        parser = entry.format === undefined
          ? this.#parsers.get(path.extname(file.filename))
          : this.#parsers.getFormat(entry.format);
      } catch (err) {
        errors.push(this.#fileError(entry.path, `cannot parse file: ${errorMessage(err)}`));
        continue;
      }

      // Run the parser. Its error text is not trusted with the file content,
      // because a message can quote the line that failed and the field rules
      // cannot protect a file level error. Every parser, built in or not, is
      // reported through the same helper.
      let data;
      try {
        data = parser(file.content);
      } catch (err) {
        const reason = describeParseError(err, this.#parseErrors === 'detail');

        errors.push(this.#fileError(entry.path, `cannot parse file: ${reason}`));
        continue;
      }

      // If we didn't get any data, we can leave.
      if (data === null || data === undefined) {
        continue;
      }

      // If we didn't get an object, we're sad.
      if (typeof data !== 'object' || Array.isArray(data) === true) {
        errors.push(this.#fileError(entry.path, 'expected an object at the top level of the file'));
        continue;
      }

      // Apply the loaded data to the fields now.
      this.#flattenLayer(data, '', {
        source: `file:${entry.path}`,
        where: `file '${entry.path}'`,
        from: 'a file',
      }, errors, strict, onWarn, values);
    }

    return values;
  }


  /****************************************************************************/


  /* Walk the contents of a file or the load values, and assign each value to a
   * field path in the final loaded config data.
   *
   * The origin says where the values came from: the source that source()
   * reports, the phrase for a warning ("in file 'app.json5'") and the phrase
   * for a runtime field error ("from a file").
   *
   * The walk stops at a schema field, so a field of type "*" can hold an object
   * without its keys being mistaken for configuration keys. */
  #flattenLayer(node, prefix, origin, errors, strict, onWarn, values = new Map()) {
    // Scan over all of the values in the current node.
    for (const [name, value] of Object.entries(node)) {
      // Get the prefix for this item.
      const fieldPath = prefix === '' ? name : `${prefix}.${name}`;

      // If this is a field in the schema, set the value and we're done.
      if (this.#schema.fields.has(fieldPath) === true) {
        // A runtime field takes its value from the load context, so a value
        // that was written here would silently lose. Report it rather than
        // ignoring what its author wrote.
        if (this.#isRuntime(fieldPath) === true) {
          errors.push({
            path: fieldPath,
            source: origin.source,
            code: 'runtime',
            message: `a runtime field cannot be set from ${origin.from}`,
          });
          continue;
        }

        values.set(fieldPath, { value, source: origin.source });
        continue;
      }

      // If this field path is a group, its value has to be a plain object.
      if (this.#schema.groups.has(fieldPath) === true) {
        if (isPlainObject(value) === false) {
          errors.push({
            path: fieldPath,
            source: origin.source,
            code: 'parse',
            message: 'expected an object for this group',
          });
          continue;
        }

        // Recurse into this value to keep setting values in.
        this.#flattenLayer(value, fieldPath, origin, errors, strict, onWarn, values);
        continue;
      }

      // If we get here, this key is not one that we know about; if we are
      // supposed to be strict, then we should error out. Otherwise, we can
      // just warn.
      if (strict === 'error') {
        errors.push({
          path: fieldPath,
          source: origin.source,
          code: 'unknown',
          message: 'unknown key',
        });
      } else if (strict === 'warn') {
        onWarn(`unknown configuration key '${fieldPath}' in ${origin.where}`);
      }
    }

    return values;
  }


  /****************************************************************************/


  /* Loop over all of the fields and resolve their values, either setting them
   * in or collecting the issue that they have.
   *
   * This allows us to gather all of the errors from the whole file rather than
   * finding just one at a time. */
  #resolveAll(layers, errors = []) {
    this.#resolved = new Map();
    this.#sources = new Map();

    // The record of this run.
    const run = {
      context: layers.context,
      env: layers.env,
      cli: layers.cli,
      cliErrors: layers.cliErrors,
      values: layers.values,
      files: layers.files,
      errors,
      stack: [],
    };

    // Loop over all of the fields, and resolve them. This takes care to resolve
    // values, and throw away broken overrides.
    for (const fieldPath of this.#schema.fields.keys()) {
      this.#resolveField(fieldPath, run);
    }

    return errors;
  }


  /****************************************************************************/


  /* Resolve one field, taking the highest layer that supplies a value and using
   * that. This is the core of determining, of all of the places a value can
   * possibly come from, which one to actually use.
   *
   * Dynamic defaults are evaluated only when no other layer supplied a value;
   * their get() can resolve another field, which may evaluate another dynamic
   * default in turn. */
  #resolveField(fieldPath, run) {
    // If this exists, it's resolved; done.
    if (this.#resolved.has(fieldPath) === true) {
      return;
    }

    // Track where we started this run; if we go too far we know that we have a
    // cycle and we should bail out.
    const cycleStart = run.stack.indexOf(fieldPath);
    if (cycleStart !== -1) {
      const cycle = [...run.stack.slice(cycleStart), fieldPath];
      throw new DynamicCycleError(`circular dynamic default: ${cycle.join(' -> ')}`);
    }

    const record = this.#schema.fields.get(fieldPath);
    const field = record.field;

    let raw;
    let source = 'default';
    let fromString = false;

    run.stack.push(fieldPath);

    try {
      // If this has an override, we use that; the provenance is set.
      if (this.#overrides.has(fieldPath) === true) {
        raw = this.#overrides.get(fieldPath);
        source = 'set';

      // A CLI option that was given without a value is an invalid field value,
      // recorded here so that a required field does not also report as missing.
      } else if (run.cliErrors.has(fieldPath) === true) {
        const failure = run.cliErrors.get(fieldPath);
        const errorSource = `cli:--${failure.arg}`;
        this.#sources.set(fieldPath, errorSource);
        this.#resolved.set(fieldPath, undefined);
        run.errors.push(this.#recordError(fieldPath, errorSource, 'invalid', failure.message, undefined, false));
        return;

      // If there is a CLI value, that is the source.
      } else if (run.cli.has(fieldPath) === true) {
        raw = run.cli.get(fieldPath);
        source = `cli:--${field.arg}`;
        fromString = true;

      // If there is an environment value, that is the source.
      } else if (field.env !== undefined && Object.hasOwn(run.env, field.env) === true) {
        raw = run.env[field.env];
        source = `env:${field.env}`;
        fromString = true;

      // If the caller supplied a value, that is the source.
      } else if (run.values.has(fieldPath) === true) {
        const entry = run.values.get(fieldPath);
        raw = entry.value;
        source = entry.source;

      // If this came from a file, that is the source.
      } else if (run.files.has(fieldPath) === true) {
        const entry = run.files.get(fieldPath);
        raw = entry.value;
        source = entry.source;

      // The value is dynamic if its given as a function.
      } else if (typeof field.default === 'function') {
        source = 'dynamic';

        try {
          raw = field.default({
            context: run.context,
            get: other => this.#fieldValue(other, run),
          });
        } catch (err) {
          if (err instanceof DynamicCycleError) {
            throw err;
          }

          this.#sources.set(fieldPath, source);
          this.#resolved.set(fieldPath, undefined);
          run.errors.push(this.#recordError(fieldPath, source, 'invalid', errorMessage(err), undefined, false));
          return;
        }

      // If there is a default value, then we use a copy of the default.
      } else if (field.default !== undefined) {
        raw = copyValue(field.default, 'keep');

      // If the value is nullable, then the value is null.
      } else if (field.nullable === true) {
        raw = null;
      }

      // Store the value in.
      this.#sources.set(fieldPath, source);

      // A nullable field with no value is null, even when the reason that it
      // has no value is a dynamic default that returned undefined.
      if (raw === undefined && field.nullable === true) {
        raw = null;
      }

      // Do we have a value?
      if (raw === undefined) {
        this.#resolved.set(fieldPath, undefined);

        // If we get here, nothing provided a value, including a dynamic default
        // returning nothing.
        //
        // Thus, this is missing, unless it is optional or can be made to be
        // null.
        const required = isRequiredField(field);

        // If it's required, we're bones.
        if (required === true) {
          // A missing value did not come from a layer, so name the place where
          // it was expected to come from; that is more useful in a report than
          // "default" on a field that has no default.
          const expected = field.env !== undefined
            ? `env:${field.env}`
            : (field.arg !== undefined ? `cli:--${field.arg}` : source);

          this.#sources.set(fieldPath, expected);
          run.errors.push(this.#recordError(fieldPath, expected, 'missing', 'required value is missing', undefined, false));
        } else if (source === 'default') {
          // Nothing supplied a value and there is no default to name.
          this.#sources.set(fieldPath, 'none');
        }

        return;
      }

      // An empty value from a string layer means "not set" for a nullable
      // field, which is how a shell can unset a variable with an empty value.
      if (fromString === true && field.nullable === true && raw === '') {
        raw = null;
      }

      if (raw === null && field.nullable === true) {
        this.#resolved.set(fieldPath, null);
        return;
      }

      let value;

      // Coerce the value and store it in.
      try {
        value = record.typeDef.coerce(raw, { fromString, field, types: this.#types });
      } catch (err) {
        this.#resolved.set(fieldPath, undefined);
        const shown = errorValue(err, raw);
        run.errors.push(this.#recordError(fieldPath, source, 'invalid', errorMessage(err), shown));
        return;
      }

      this.#resolved.set(fieldPath, value);

      // The raw value is what the author wrote, which is more useful in a
      // report than a coerced form such as NaN.
      this.#checkValue(record, value, run.errors, run, raw);
    } finally {
      run.stack.pop();
    }
  }


  /****************************************************************************/


  /* Return the field record for a path, or explain why it is not a field. This
   * is the one place that decides what a field path is, so get(), set(),
   * source() and the callbacks of a default or a validator all agree. */
  #fieldRecord(fieldPath) {
    checkString(fieldPath, 'a field path');

    const record = this.#schema.fields.get(fieldPath);

    if (record !== undefined) {
      return record;
    }

    if (this.#schema.groups.has(fieldPath) === true) {
      throw new Error(`'${fieldPath}' is a group; use a field path`);
    }

    throw new Error(`no configuration field named '${fieldPath}'`);
  }


  /****************************************************************************/


  /* Read one field for a dynamic default, a custom validator or validate().
   *
   * During a resolve the field is resolved first, so a default can read a field
   * that has not been handled yet. After a load the resolved value is used as
   * it is. */
  #fieldValue(fieldPath, run) {
    this.#fieldRecord(fieldPath);

    if (run !== undefined) {
      this.#resolveField(fieldPath, run);
    }

    return this.#resolved.get(fieldPath);
  }


  /****************************************************************************/


  /* Build one error record for a configuration file. A problem with the file
   * itself has no field path; the source names the file. */
  #fileError(name, message) {
    return { path: '', source: `file:${name}`, code: 'parse', message };
  }


  /****************************************************************************/


  /* Build one entry for a validation error, with the value shown only when it
   * is safe to show it.
   *
   * A sensitive field never reports its value or the detail of the rule,
   * because a custom validator cannot be trusted to keep the value out of
   * its message. showValue is false for a missing value, which has nothing
   * to show. */
  #recordError(fieldPath, source, code, message, value, showValue = true) {
    const field = this.#schema.fields.get(fieldPath).field;

    if (field.sensitive === true) {
      return {
        path: fieldPath,
        source,
        code,
        message: code === 'missing'
          ? 'required value is missing'
          : 'invalid value (value redacted)',
      };
    }

    return {
      path: fieldPath,
      source,
      code,
      message: showValue === false ? message : `${message}, received ${formatValue(value)}`,
    };
  }


  /****************************************************************************/


  /* Check one resolved value against its type and its custom validator, adding
   * a record for every problem that it has.
   *
   * The raw value is what the author wrote, and that is what a report shows;
   * validate() has no raw form after a load, so it passes the resolved value. */
  #checkValue(record, value, errors, run, raw = value) {
    const fieldPath = record.path;
    const source = this.#sources.get(fieldPath);

    let verdict;
    try {
      verdict = record.typeDef.validate(value, { field: record.field, types: this.#types });
    } catch (err) {
      const shown = errorValue(err, raw);
      errors.push(this.#recordError(fieldPath, source, 'invalid', errorMessage(err), shown));
      return;
    }

    // Count it as an error if it did not validate.
    if (verdict !== true) {
      errors.push(this.#recordError(fieldPath, source, 'invalid', String(verdict), raw));
      return;
    }

    // If there is no validator function attached, then we're done.
    if (typeof record.field.validate !== 'function') {
      return;
    }

    try {
      const outcome = record.field.validate(value, {
        get: other => this.#fieldValue(other, run),
        path: fieldPath,
      });

      if (outcome !== true) {
        const message = typeof outcome === 'string' ? outcome : 'custom validation failed';
        errors.push(this.#recordError(fieldPath, source, 'invalid', message, raw));
      }
    } catch (err) {
      errors.push(this.#recordError(fieldPath, source, 'invalid', errorMessage(err), raw));
    }
  }


  /****************************************************************************/


  /* Build the object for a group, using the leaf function to produce each field
   * value.
   *
   * A leaf that produces undefined is kept only when keepUndefined is true:
   * get() keeps an absent optional field as an undefined key, and dump() drops
   * it so that serialized output holds only values that exist. */
  #buildObject(groupPath, leaf, keepUndefined) {
    const result = {};

    for (const name of this.#schema.children.get(groupPath)) {
      const childPath = groupPath === '' ? name : `${groupPath}.${name}`;

      if (this.#schema.fields.has(childPath) === true) {
        const value = leaf(childPath);

        if (keepUndefined === true || value !== undefined) {
          setOwn(result, name, value);
        }
      } else {
        setOwn(result, name, this.#buildObject(childPath, leaf, keepUndefined));
      }
    }

    return result;
  }


  /****************************************************************************/


  /* Build the object for a group out of the resolved values, as get() returns
   * it. */
  #groupValues(groupPath) {
    return this.#buildObject(groupPath, fieldPath => this.#resolved.get(fieldPath), true);
  }


  /****************************************************************************/


  /* True when a value has to be shown as the redaction text: it belongs to a
   * sensitive field and it is not null or the empty string. Those two have
   * nothing to hide, while 0 and false are values and are replaced. */
  #isRedacted(field, value) {
    return field.sensitive === true && value !== null && value !== '';
  }


  /****************************************************************************/


  /* Build one leaf for dump(). */
  #dumpField(fieldPath, options) {
    const field = this.#schema.fields.get(fieldPath).field;
    const resolved = this.#resolved.get(fieldPath);
    const annotated = options.includeSource === true || options.includeDocs === true;

    // A field with no value has nothing to annotate, so it is left out.
    if (resolved === undefined) {
      return undefined;
    }

    let value = resolved;

    if (this.#isRedacted(field, value) === true) {
      value = this.#redactionText;
    } else {
      value = copyValue(value, 'string');
    }

    if (annotated === false) {
      return value;
    }

    const leaf = { value };

    if (options.includeSource === true) {
      leaf.source = this.#sources.get(fieldPath);
    }

    if (options.includeDocs === true) {
      leaf.doc = field.doc ?? null;
    }

    return leaf;
  }


  /****************************************************************************/


  /* Throw when an accessor is used before a successful load. */
  #requireLoaded() {
    if (this.#loaded === false) {
      throw new Error('configuration has not been loaded; call load() first');
    }
  }
}


/******************************************************************************/


/* Create a configuration instance from a schema.
 *
 * Options:
 * - types: extra or replacement type definitions for this instance
 * - parsers: extra or replacement file parsers for this instance
 * - redactionText: the text that replaces a sensitive value when it is shown
 * - parseErrors: 'safe' (default) hides a parser's own message, 'detail' shows
 *   it; the detail text can contain the line that failed to parse */
export function defineConfig(schema, options = {}) {
  return new Config(schema, options);
}


/******************************************************************************/
