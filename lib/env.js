/******************************************************************************/


import { parseEnv } from 'node:util';

import {
  checkBoolean, checkEnvironment, checkOptions, checkString, isPlainObject,
  readTextFile, setOwn,
} from './util.js';


/******************************************************************************/


/* The options that loadEnv() accepts. */
const ENV_OPTIONS = new Set(['override', 'required', 'cwd', 'env', 'expandEnv']);


/* The options that readEnvFiles() accepts. */
const ENV_FILE_OPTIONS = new Set(['required', 'cwd']);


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
 environment
 * object. */
const loadedFor = env => {
  let keys = loadedKeys.get(env);

  if (keys === undefined) {
    keys = new Map();
    loadedKeys.set(env, keys);
  }

  return keys;
};


/* A helper that normalizes the files option into a list of entries; this way it
 * is always an array of objects with a filename and whether that file is
 * required.
 *
 * An entry is a filename, or an object with a path and an optional required
 * flag. An entry that has no flag of its own uses the required option of the
 * call, so that the option still covers every file.
 *
 * As a part of this, we check that every entry has a usable form. */
const normalizeEnvFiles = (files, required) => {
  const list = Array.isArray(files) === true ? files : [files];

  if (list.length === 0) {
    throw new TypeError('at least one env filename is required');
  }

  return list.map(entry => {
    if (typeof entry === 'string' && entry !== '') {
      return { path: entry, required };
    }

    if (isPlainObject(entry) === true && typeof entry.path === 'string' && entry.path !== '') {
      if (entry.required !== undefined) {
        checkBoolean(entry.required, `the required flag for '${entry.path}'`);
      }

      return {
        path: entry.path,
        required: entry.required === undefined ? required : entry.required,
      };
    }

    throw new TypeError('env files must contain filenames or objects with a path');
  });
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

  const loadedFiles = [];
  const parsed = {};

  // Copy the parsed values with defineProperty so that a key named "__proto__"
  // cannot change the prototype of the map that we build. Security first, and
  // such like.
  const merge = values => {
    for (const key of Object.keys(values)) {
      setOwn(parsed, key, values[key]);
    }
  };

  // Iterate over all of the environment files.
  for (const entry of normalizeEnvFiles(files, required)) {
    // Load the file; a file that is missing and is not required is skipped.
    const file = readTextFile(entry.path, { cwd, required: entry.required, noun: 'env' });

    if (file === null) {
      continue;
    }

    // Parse the file to get the values from within it.
    let values;
    try {
      values = parseEnv(file.content);
    } catch (error) {
      throw new Error(`cannot parse env file '${entry.path}': ${error.message}`, { cause: error });
    }

    // Save this file and merge these values in to the current values we have
    // stored.
    loadedFiles.push(file.filename);
    merge(values);
  }

  // Success
  return { loadedFiles, parsed };
}


/******************************************************************************/


/* True when the value in the target environment wins over a value from a file.
 *
 * This is the one rule that applyEnvValues() and the expansion lookup both use:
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
  const present = Object.hasOwn(env, key) === true && env[key] !== undefined;

  if (present === false) {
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


/* True when a value in the target environment wins over a value from a file
 * for a load that will copy file values into the environment. */
export function externalEnvValueWins(env, key) {
  return externalValueWins(env, key, false, true);
}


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
  // Get the environment keys, and then iterate over them.
  const keys = loadedFor(env);
  for (const key of Object.keys(parsed)) {
    // Ignore the ones that might bust things.
    if (key === '__proto__') {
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


/* The start of a variable name inside a ${...} reference. */
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*/;


/* Find the '}' that closes a reference, starting after its opening '${'. Braces
 * inside a default must pair, so a nested reference or a literal ${...} escape
 * keeps its own braces. Returns -1 when there is no closing brace. */
const findClose = (text, index) => {
  let depth = 0;

  while (index < text.length) {
    if (text[index] === '{') {
      depth += 1;
    } else if (text[index] === '}') {
      if (depth === 0) {
        return index;
      }
      depth -= 1;
    }

    index += 1;
  }

  return -1;
};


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
 *   names the referenced variable and the owner, so the dotenv-expand form
 *   ${NAME:-3000} is never misread as the default '-3000'.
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
      const close = findClose(text, index + 2);

      if (close === -1) {
        throw new Error(`unclosed env reference in '${owner}'`);
      }

      const body = text.slice(index + 2, close);

      if (body === '') {
        throw new Error(`empty env reference in '${owner}'`);
      }

      const match = ENV_NAME.exec(body);
      if (match === null) {
        throw new Error(`invalid env reference '${body}' in '${owner}'`);
      }

      const name = match[0];
      const rest = body.slice(name.length);
      let defaultValue;

      if (rest.startsWith(':-')) {
        defaultValue = rest.slice(2);
      } else if (rest.startsWith(':')) {
        // Any other colon form is refused, and the message names the
        // referenced variable.
        const form = rest.startsWith(':+') ? ':+' : ':';
        throw new Error(`env reference '${name}' in '${owner}' uses '${form}'; use ':-' for a default`);
      } else if (rest.startsWith('-')) {
        // The dotenv-expand form ${NAME-default} is refused with its own
        // message and a hint to use ':-'.
        throw new Error(`env reference '${name}' in '${owner}' uses '-'; use ':-' for a default`);
      } else if (rest !== '') {
        throw new Error(`invalid env reference '${body}' in '${owner}'`);
      }

      result += lookup(name, defaultValue, owner);
      index = close + 1;
      continue;
    }

    result += char;
    index += 1;
  }

  return result;
};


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

  const memo = new Map();
  const visiting = [];

  const resolveKey = name => {
    if (memo.has(name) === true) {
      return memo.get(name);
    }

    const start = visiting.indexOf(name);
    if (start !== -1) {
      const cycle = [...visiting.slice(start), name];
      throw new Error(`env reference cycle: ${cycle.join(' -> ')}`);
    }

    visiting.push(name);
    const value = scanEnvValue(String(parsed[name]), name, lookup);
    visiting.pop();
    memo.set(name, value);
    return value;
  };

  const lookup = (name, defaultValue, owner) => {
    // The file value is the effective one when the file defines the name and
    // the target environment will not keep an external value for it.
    const fileIsEffective = Object.hasOwn(parsed, name) === true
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

  const result = {};

  for (const key of Object.keys(parsed)) {
    setOwn(result, key, resolveKey(key));
  }

  return result;
}


/******************************************************************************/


/* Load one or more .env files into process.env (or another environment object
 * as given) so that this library and any third-party SDK can see the values.
 *
 * The options object controls how this works. With the defaults, a key that was
 * already in the environment is never overwritten; that keeps a shell export
 * authoritative over a file. Passing override: true allows for overwrites..
 *
 * With expandEnv: true, ${NAME} and ${NAME:-default} references in the file
 * values are expanded before the values are applied; see expandEnvValues().
 *
 * The return value is { loadedFiles, parsed } as described for readEnvFiles().
 * With expandEnv: true, parsed holds the expanded values. */
export function loadEnv(files = '.env', options = {}) {
  // Validate we didn't get junk.
  checkOptions(options, ENV_OPTIONS, 'env');

  // Set up a populated options dialog, using defaults for anything that was
  // not given.
  const {
    override = false,
    required = false,
    cwd = process.cwd(),
    env = process.env,
    expandEnv = false,
  } = options;

  checkBoolean(override, 'override');
  checkBoolean(expandEnv, 'expandEnv');
  checkEnvironment(env, 'env');

  // Read the files and expand variable references when asked. Expansion works
  // from a fixed copy of the target environment and runs before any write, so
  // a bad reference leaves the environment unchanged.
  const result = readEnvFiles(files, { required, cwd });
  const parsed = expandEnv === true
    ? expandEnvValues(result.parsed, { env, override })
    : result.parsed;

  applyEnvValues(env, parsed, override);

  // Success.
  return { loadedFiles: result.loadedFiles, parsed };
}


/******************************************************************************/
