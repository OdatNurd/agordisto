/******************************************************************************/


import { parseEnv } from 'node:util';

import { findEnvReferenceClose, parseEnvReferenceBody } from './env-syntax.js';
import { normalizeFileEntries, readParsedFile } from './files.js';
import {
  checkBoolean, checkEnvironment, checkOptions, checkString, setOwn,
} from './util.js';


/******************************************************************************/


/* The options that loadEnv() accepts. */
const ENV_OPTIONS = new Set(['override', 'required', 'cwd', 'env', 'expandEnv']);


/* The options that readEnvFiles() accepts. */
const ENV_FILE_OPTIONS = new Set(['required', 'cwd']);


/******************************************************************************/


/* True for the one key that file values may not set. "__proto__" is never a
 * legitimate environment variable name, and setting it on an ordinary object
 * changes the prototype instead of storing data. Every place that handles file
 * values drops it, and it is never written into a target environment. */
const isIgnoredKey = key => key === '__proto__';


/******************************************************************************/


/* The values that each environment object has been given by a call to
 * loadEnv(), keyed by variable name.
 *
 * This is what makes the multi-file code work. A key that was in the
 * environment before the first call is never overwritten, but a key that an
 * earlier call put there can be replaced by a later call. Without this, loading
 * .env and then .env.dev would leave the first file's value in place.
 *
 * Keeping the value as well as the name means that a value which the
 * application changed after we wrote it is treated as the application's own and
 * is protected like a shell export.
 *
 * A WeakMap is used so that a custom environment object from a test does not
 * leak into another one. */
const loadedKeys = new WeakMap();


/******************************************************************************/


/* A helper that gets the map of values that loadEnv() has written into an
 * environment object. */
const loadedFor = env => {
  let keys = loadedKeys.get(env);

  if (keys === undefined) {
    // Create the tracking map the first time an environment is used.
    keys = new Map();
    loadedKeys.set(env, keys);
  }

  return keys;
};


/******************************************************************************/


/* Read one or more .env files and return the parsed values that they contain,
 * without touching the actual environment.
 *
 * As we load, later files override earlier ones in the load, so that
 * loadEnv(['.env', '.env.dev']) behaves the way that a reader expects: the more
 * specific file wins.
 *
 * A missing file is skipped unless it is required, either by its own entry or
 * by the required option, in which case the caller gets an error that names the
 * file that is missing.
 *
 * A file is named on its own, or wrapped as { path, required } to require just
 * that one file.
 *
 * The return value is { loadedFiles, parsed }, where loadedFiles holds the
 * absolute paths of the files that were read and parsed holds the merged
 * values. */
export function readEnvFiles(files, options = {}) {
  // Ensure a proper call, with only the options this loader knows.
  checkOptions(options, ENV_FILE_OPTIONS, 'env');

  // Get our options, specifying the defaults so that an empty object does what
  // we want.
  const { required = false, cwd = process.cwd() } = options;

  checkBoolean(required, 'required');
  checkString(cwd, 'cwd');

  if (Array.isArray(files) === true && files.length === 0) {
    throw new TypeError('at least one env filename is required');
  }

  const loadedFiles = [];
  const parsed = {};

  // Copy the parsed values with defineProperty, and drop the one key that a
  // file may not set. Security first, and such like.
  const merge = values => {
    for (const key of Object.keys(values)) {
      if (isIgnoredKey(key) === true) {
        continue;
      }

      setOwn(parsed, key, values[key]);
    }
  };

  // Iterate over all of the environment files.
  for (const entry of normalizeFileEntries(files, { noun: 'env files', required })) {
    // Load and parse the file; a file that is missing is skipped.
    const file = readParsedFile(entry, {
      cwd,
      noun: 'env',
      resolveParser: () => parseEnv,
    });

    if (file.status === 'missing') {
      continue;
    }

    // A parser failure stops the load at once, the same way as a read error.
    if (file.status !== 'ok') {
      throw new Error(`cannot parse env file '${entry.path}': ${file.error.message}`, { cause: file.error });
    }

    // Save this file and merge these values into the current values we have
    // stored.
    loadedFiles.push(file.filename);

    if (file.parsed !== undefined) {
      merge(file.parsed);
    }
  }

  // Success
  return { loadedFiles, parsed };
}


/******************************************************************************/


/* True when the value in the target environment wins over a value from a file.
 *
 * This is the one rule that applyEnvValues(), the expansion lookup and the
 * effective environment layer all use:
 * - With override: true, the file wins.
 * - A value that was in the environment before our first call, or that the
 *   application changed after we wrote it, is protected and wins.
 * - A value that an earlier call wrote and nothing changed since is ours to
 *   replace, but only when this call will write file values into the
 *   environment (apply is true). load() with populateProcessEnv: false does not
 *   write, so the external value stays the effective one.
 * - A key that is absent, or that holds undefined, is not a value, so the file
 *   wins. */
const externalValueWins = (env, key, override, apply) => {
  // A key that holds undefined is not a value.
  if (Object.hasOwn(env, key) === false || env[key] === undefined) {
    return false;
  }

  // When this call does not write the file values, the external value stays.
  if (apply === false) {
    return true;
  }

  if (override === true) {
    return false;
  }

  // A value that an earlier call wrote is ours to replace, unless the
  // application changed it since.
  const previous = loadedFor(env).get(key);
  return previous === undefined || env[key] !== previous;
};


/******************************************************************************/


/* Write parsed environment values into an environment object.
 *
 * While performing this action, a key that already exists is only replaced when
 * it was written by an earlier call to this function (or when override is
 * true), so a real shell export or a Docker -e value always wins over a file.
 *
 * The key "__proto__" is ignored; it is never a legitimate variable name and it
 * would change the prototype of a plain object, which is bad. */
export function applyEnvValues(env, parsed, override = false) {
  // Fetch the map of keys this module wrote before the loop.
  const keys = loadedFor(env);

  // Visit only the parsed keys; unrelated environment keys stay untouched.
  for (const key of Object.keys(parsed)) {
    // Ignore the key that a file may never set.
    if (isIgnoredKey(key) === true) {
      continue;
    }

    // An existing value is protected unless override is true, or unless this
    // function wrote it and it has not changed since, so a shell export always
    // wins over a file.
    //
    // A key that holds undefined is not a value, so a file value replaces it,
    // the same way as when the key is missing. The real process environment
    // cannot hold an undefined value, so this changes no normal path.
    if (externalValueWins(env, key, override, true) === true) {
      continue;
    }

    env[key] = parsed[key];
    keys.set(key, parsed[key]);
  }
}


/******************************************************************************/


/* Scan one raw .env value and replace its ${NAME} and ${NAME:-default}
 * references.
 *
 * The scan runs once, left to right, and its output is not scanned again:
 * - $$ writes one literal dollar sign, so $${NAME} is the literal text ${NAME}.
 * - A single $ that does not start $$ or ${ stays as it is.
 * - Braces inside a default are always checked. A default is scanned only when
 *   it is used. It can hold nested references and $$ escapes, and its closing
 *   '}' is the one that matches the opening '${'.
 * - A default must use ':-'. A plain ':' or ':+' is refused with a message that
 *   names the referenced variable and the owner. If a bare ':' could start a
 *   default, ${NAME:-3000} would quietly become the default '-3000', so the
 *   error nips that mix-up in the bud. The dotenv-expand form ${NAME-default}
 *   is also refused, with a hint to use ':-'.
 *
 * The lookup function returns the text for a reference and throws when the name
 * has no value. The owner is the variable that holds the reference; error
 * messages name the variables or show the bad reference text, and never include
 * a resolved value. */
const scanEnvValue = (text, owner, lookup) => {
  let result = '';
  let index = 0;

  while (index < text.length) {
    const char = text[index];

    // $$ is an escaped dollar sign.
    if (char === '$' && text[index + 1] === '$') {
      result += '$';
      index += 2;
      continue;
    }

    // Only ${ starts a reference.
    if (char === '$' && text[index + 1] === '{') {
      const close = findEnvReferenceClose(text, index + 2);

      if (close === -1) {
        throw new Error(`unclosed env reference in '${owner}'`);
      }

      const body = text.slice(index + 2, close);
      const reference = parseEnvReferenceBody(body);

      if (reference.status === 'empty') {
        throw new Error(`empty env reference in '${owner}'`);
      }

      if (reference.status === 'invalid') {
        throw new Error(`invalid env reference '${body}' in '${owner}'`);
      }

      if (reference.status === 'colon') {
        // Any other colon form is refused, and the message names the
        // referenced variable.
        throw new Error(`env reference '${reference.name}' in '${owner}' uses '${reference.form}'; use ':-' for a default`);
      }

      if (reference.status === 'dash') {
        // The dotenv-expand form ${NAME-default} is refused with its own
        // message and a hint to use ':-'.
        throw new Error(`env reference '${reference.name}' in '${owner}' uses '-'; use ':-' for a default`);
      }

      // A valid reference is replaced with the text that lookup returns.
      result += lookup(reference.name, reference.defaultValue, owner);
      index = close + 1;
      continue;
    }

    // Any other character is copied as it is.
    result += char;
    index += 1;
  }

  return result;
};


/******************************************************************************/


/* Expand the ${NAME} and ${NAME:-default} references in the values of .env
 * files. This is opt-in (the expandEnv option), because a value can hold a
 * dollar sign that is not a reference.
 *
 * Only the raw file values and the default text that is used are scanned.
 * Values from the target environment are inserted as they are.
 *
 * A reference resolves to the value that is in effect after the file is applied
 * to the target environment:
 * - If the file defines the name and the target environment will not keep an
 *   external value for it, the file value is used. References in it are
 *   resolved too.
 * - Else if the target environment has the name, its value is used as text.
 * - Else the name has no value.
 *
 * If the value is missing or empty and the reference has a default, the default
 * is used instead. Shell and dotenv-expand use the same rule for ':-'. The
 * default text is scanned when it is used, so it can hold nested references. A
 * plain ${NAME} still inserts an empty string.
 *
 * A reference to the variable that holds it, as in PORT=${PORT:-3000}, cannot
 * use the file value: that value is the text that is being scanned. It uses the
 * external value when that value stays in effect and is not empty, then its own
 * default, and only then fails as a cycle. An indirect cycle such as A -> B ->
 * A still fails, even when one of the two references has a default.
 *
 * apply is false when the caller will not write the file values into the target
 * environment (load() with populateProcessEnv: false). The external value then
 * stays in effect, so a reference uses that value.
 *
 * The target environment is copied once at the start, so later changes to
 * process.env cannot change the result. Each file key is resolved once and
 * cached. A visiting list holds the names on the active stack, so a cycle fails
 * with the path of the cycle, and a shared dependency still resolves.
 *
 * Every error is thrown before the caller writes anything. */
export function expandEnvValues(parsed, options = {}) {
  const { env = {}, override = false, apply = true } = options;

  // Take a fixed copy of the target environment. A key that holds undefined is
  // not a value; this is the same rule that applyEnvValues() and load() use.
  const external = new Map();
  for (const key of Object.keys(env)) {
    if (env[key] !== undefined) {
      external.set(key, env[key]);
    }
  }

  // Cache resolved names and keep the active stack for cycle detection.
  const memo = new Map();
  const visiting = [];

  const resolveKey = name => {
    // Reuse a value that was already resolved.
    if (memo.has(name) === true) {
      return memo.get(name);
    }

    // A name already on the active stack makes a cycle.
    const start = visiting.indexOf(name);
    if (start !== -1) {
      const cycle = [...visiting.slice(start), name];
      throw new Error(`env reference cycle: ${cycle.join(' -> ')}`);
    }

    // Evaluate the raw file value, keeping this name on the active stack.
    visiting.push(name);
    const value = scanEnvValue(String(parsed[name]), name, lookup);
    visiting.pop();
    memo.set(name, value);

    return value;
  };

  const lookup = (name, defaultValue, owner) => {
    // The file value is the effective one when the file defines the name and
    // the target environment will not keep an external value for it.
    const fileIsEffective = isIgnoredKey(name) === false
      && Object.hasOwn(parsed, name) === true
      && externalValueWins(env, name, override, apply) === false;

    // A self reference cannot use the file value, because that value is the
    // text that holds the reference. The external value is used when the file
    // does not replace it; a self reference never uses the file value, so it
    // uses the external value only when that value stays in effect.
    let value;
    if (name !== owner && fileIsEffective === true) {
      value = resolveKey(name);
    } else if (fileIsEffective === false && external.has(name) === true) {
      value = String(external.get(name));
    }

    // ':-' uses the default for a missing or empty value, as in shell and
    // dotenv-expand. The default is scanned only here, when it is used.
    if ((value === undefined || value === '') && defaultValue !== undefined) {
      return scanEnvValue(defaultValue, owner, lookup);
    }

    if (value !== undefined) {
      return value;
    }

    if (name === owner) {
      throw new Error(`env reference cycle: ${name} -> ${name}`);
    }

    throw new Error(`env reference '${name}' in '${owner}' has no value`);
  };

  // Resolve every parsed key and store it as an own property.
  const result = {};

  for (const key of Object.keys(parsed)) {
    // Ignore the key that a file may never set.
    if (isIgnoredKey(key) === true) {
      continue;
    }

    setOwn(result, key, resolveKey(key));
  }

  return result;
}


/******************************************************************************/


/* Read env files, expand references when asked, and build the effective
 * environment layer for a load.
 *
 * An undefined files value means that the caller has no env files to read
 * (Config load with envFiles: false). The result then has no parsed values.
 *
 * The options shape the result:
 * - cwd and required go to readEnvFiles().
 * - env is the target environment, and override matches loadEnv().
 * - apply is false when the caller will not write the file values into the
 *   target environment (Config load with populateProcessEnv: false). Expansion
 *   and the layer then keep the external values in effect.
 * - expandEnv turns on reference expansion.
 *
 * The layer is the effective environment for the load: the parsed values sit
 * under the real environment, and externalValueWins() decides which value shows
 * when both define a key. The layer has no prototype, so a variable named
 * "__proto__" is an ordinary key here instead of a change to the object.
 *
 * Nothing is written here. loadEnv() copies parsed into its target after
 * expansion, and Config copies parsed into its target after a successful
 * validation. The return value is { loadedFiles, parsed, layer }. */
export function prepareEnvFiles(files, options = {}) {
  const {
    cwd,
    required = false,
    env = {},
    override = false,
    apply = true,
    expandEnv = false,
  } = options;

  // Read the files and expand references when asked. A failed expansion throws
  // before the caller writes anything.
  let loadedFiles = [];
  let parsed = {};
  if (files !== undefined) {
    const read = readEnvFiles(files, { required, cwd });
    loadedFiles = read.loadedFiles;
    parsed = expandEnv === true
      ? expandEnvValues(read.parsed, { env, override, apply })
      : read.parsed;
  }

  // Start the layer with the file values, dropping the one key that a file
  // may not set.
  const layer = Object.create(null);
  for (const key of Object.keys(parsed)) {
    if (isIgnoredKey(key) === true) {
      continue;
    }

    setOwn(layer, key, parsed[key]);
  }

  // Put the real environment on top, except where the file value wins by the
  // shared external-value rule. A key that holds undefined is not a value, so
  // it must not hide a file value or a default. Node turns an assignment of
  // undefined into the string "undefined", but a custom environment object or
  // the env option can hold a real undefined.
  for (const key of Object.keys(env)) {
    const value = env[key];

    if (value === undefined) {
      continue;
    }

    if (Object.hasOwn(parsed, key) === true &&
        externalValueWins(env, key, override, apply) === false) {
      continue;
    }

    setOwn(layer, key, value);
  }

  return { loadedFiles, parsed, layer };
}


/******************************************************************************/


/* Load one or more .env files into process.env (or another environment object
 * as given) so that this library and any third-party SDK can see the values.
 *
 * The options object controls how this works. With the defaults, a key that was
 * already in the environment is never overwritten; that keeps a shell export
 * authoritative over a file. Passing override: true allows for overwrites.
 *
 * With expandEnv: true, ${NAME} and ${NAME:-default} references in the file
 * values are expanded before the values are applied; see expandEnvValues().
 *
 * The return value is { loadedFiles, parsed } as described for readEnvFiles().
 * With expandEnv: true, parsed holds the expanded values. */
export function loadEnv(files = '.env', options = {}) {
  // Validate we didn't get junk.
  checkOptions(options, ENV_OPTIONS, 'env');

  // Set up a populated options object, using defaults for anything that was
  // not given.
  const {
    override = false,
    required = false,
    cwd = process.cwd(),
    env = process.env,
    expandEnv = false,
  } = options;

  // Check each option type before reading any files.
  checkBoolean(override, 'override');
  checkBoolean(expandEnv, 'expandEnv');
  checkEnvironment(env, 'env');

  // Read the files and expand variable references when asked. Expansion works
  // from a fixed copy of the target environment and runs before any write, so
  // a bad reference leaves the environment unchanged.
  const { loadedFiles, parsed } = prepareEnvFiles(files, {
    cwd,
    required,
    env,
    override,
    expandEnv,
  });

  // Only write after every reference expanded.
  applyEnvValues(env, parsed, override);

  // Success.
  return { loadedFiles, parsed };
}


/******************************************************************************/
