/******************************************************************************/


import { parseEnv } from 'node:util';

import {
  checkBoolean, checkObject, checkOptions, checkString, readTextFile, setOwn,
} from './util.js';


/******************************************************************************/


/* The options that loadEnv() accepts. */
const ENV_OPTIONS = new Set(['override', 'required', 'cwd', 'env']);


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


/* A helper that normalizes the files option into a list of filenames; this
 * way it is always an array.
 *
 * As a part of this, we validate that the list is items is actually correctly
 * given a value. */
const normalizeEnvFiles = files => {
  const list = Array.isArray(files) === true ? files : [files];

  if (list.length === 0) {
    throw new TypeError('at least one env filename is required');
  }

  for (const name of list) {
    if (typeof name !== 'string' || name === '') {
      throw new TypeError('env files must contain non-empty filenames');
    }
  }

  return list;
};


/******************************************************************************/


/* Read one or more .env files and return the parsed values that they contain,
 * without touching the actual environment.
 *
 * As we load, later files override earlier ones in the load, so that
 * loadEnv(['.env', '.env.dev']) behaves the way that a reader expects: the more
 * specific file wins.
 *
 * A missing file is skipped unless required is true, in which case the caller
 * gets an error that names the file that's missing.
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
  for (const name of normalizeEnvFiles(files)) {
    // Load the file; a missing file that is not required is skipped.
    const file = readTextFile(name, { cwd, required, noun: 'env' });

    if (file === null) {
      continue;
    }

    // Parse the file to get the values from within it.
    let values;
    try {
      values = parseEnv(file.content);
    } catch (error) {
      throw new Error(`cannot parse env file '${name}': ${error.message}`, { cause: error });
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

    // Check if we already have a value for this or not; if we're supposed to
    // overwrite and this value is present, then clobber away/
    const present = Object.hasOwn(env, key);
    if (override === false && present === true) {
      const previous = keys.get(key);

      // The key is not ours, or it changed since we wrote it. Either way it now
      // belongs to the application and is left alone.
      if (previous === undefined || env[key] !== previous) {
        continue;
      }
    }

    env[key] = parsed[key];
    keys.set(key, parsed[key]);
  }
}


/******************************************************************************/


/* Load one or more .env files into process.env (or another environment object
 * as given) so that this library and any third-party SDK can see the values.
 *
 * The options object controls how this works. With the defaults, a key that was
 * already in the environment is never overwritten; that keeps a shell export
 * authoritative over a file. Passing override: true allows for overwrites..
 *
 * The return value is { loadedFiles, parsed } as described for
 * readEnvFiles(). */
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
  } = options;

  checkBoolean(override, 'override');
  checkObject(env, 'env');

  // Read and apply the environment values.
  const result = readEnvFiles(files, { required, cwd });
  applyEnvValues(env, result.parsed, override);

  // Success.
  return result;
}


/******************************************************************************/
