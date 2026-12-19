/******************************************************************************/


import fs from 'node:fs';
import path from 'node:path';

export { IDENTIFIER } from './env-syntax.js';


/******************************************************************************/


/* Join a group path and a child name into the path that a field or group uses.
 *
 * The root group has an empty path, so a child of the root comes back the
 * same. */
export const joinFieldPath = (prefix, name) =>
  prefix === '' ? name : `${prefix}.${name}`;


/* True if the value is a plain object. Here a plain object is an object whose
 * prototype is Object.prototype or null, so that a URL, a Date, an array or a
 * class instance is not mistaken for a bag of configuration keys. */
export const isPlainObject = value => {
  if (value === null || typeof value !== 'object' || Array.isArray(value) === true) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};


/******************************************************************************/


/* Define an "own" property on an object, rather than assigning to it.
 *
 * A key such as "__proto__" is a property when it comes from a parsed file, but
 * a plain assignment would change the prototype of the target object instead of
 * storing the value, which is "bad".
 *
 * This keeps data from a file from changing the shape of the object that we
 * build out of it. */
export const setOwn = (object, key, value) => {
  Object.defineProperty(object, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
};


/******************************************************************************/


/* Check that a value is a non-empty string, and throw an error when it is not.
 * The value is for the named property, which is included in the error that
 * is thrown. */
export const checkString = (value, name) => {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TypeError(`${name} must be a non-empty string`);
  }
};


/* True when a value can be an environment variable name or a prefix for one:
 * a non-empty string without whitespace or '='. */
export const isValidEnvName = value =>
  typeof value === 'string' && value !== '' && /[\s=]/.test(value) === false;


/* Check that a value is an object that can hold named members; null and an
 * array are never used for that in this library. */
export const checkObject = (value, name) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value) === true) {
    throw new TypeError(`${name} must be an object`);
  }
};


/* Check that a value is a plain object, such as the values layer. A Map, a Set,
 * an array and a class instance are refused. */
export const checkPlainObject = (value, name) => {
  if (isPlainObject(value) === false) {
    throw new TypeError(`${name} must be an object`);
  }
};


/* Check that a value can hold environment variables. Plain objects can but
 * process.env has a special prototype, so isPlainObject() returns false for
 * it. */
export const checkEnvironment = (value, name) => {
  if (value !== process.env) {
    checkPlainObject(value, name);
  }
};


/* Check that a value is a boolean, and throw an error when it is not. The value
 * is for the named property, which is included in the error that is thrown. */
export const checkBoolean = (value, name) => {
  if (typeof value !== 'boolean') {
    throw new TypeError(`${name} must be a boolean`);
  }
};


/* Check that a value is one of the allowed values, and throw an error when it
 * is not. The value is for the named property, which is included in the error
 * that is thrown. */
export const checkOneOf = (value, allowed, name) => {
  if (allowed.has(value) === false) {
    throw new TypeError(`${name} must be one of: ${[...allowed].join(', ')}`);
  }
};


/* Get the usable range of a port field, narrowed by min/max and allowZero. */
export const portBounds = field => {
  const low = field.allowZero === true ? 0 : 1;

  return {
    min: field.min === undefined ? low : Math.max(field.min, low),
    max: field.max === undefined ? 65535 : Math.min(field.max, 65535),
  };
};


/* Check that an options object is a plain object and that every key in it is
 * one that the caller knows about.
 *
 * A misspelled option should fail loudly rather than quietly do nothing, which
 * is the same reason that a field rejects an unknown property. */
export const checkOptions = (options, allowed, noun) => {
  checkPlainObject(options, `${noun} options`);

  for (const key of Object.keys(options)) {
    if (allowed.has(key) === false) {
      throw new TypeError(`unknown ${noun} option '${key}'`);
    }
  }
};


/******************************************************************************/


/* Normalize a files option into entries with a path and required flag.
 *
 * The noun names the kind of file in the error message. An entry can be a
 * filename or an object with a path and an optional required flag.
 *
 * The resolve callback turns a caller-specific entry form into either of those,
 * and withFormat also keeps and validates the format name. */
export function normalizeFileEntries(files, options = {}) {
  const {
    noun,
    required = false,
    resolve = entry => entry,
    withFormat = false,
  } = options;
  const list = Array.isArray(files) === true ? files : [files];

  return list.map(item => {
    const entry = resolve(item);

    if (typeof entry === 'string' && entry !== '') {
      return { path: entry, required };
    }

    if (isPlainObject(entry) === true && typeof entry.path === 'string' && entry.path !== '') {
      if (entry.required !== undefined) {
        checkBoolean(entry.required, `the required flag for '${entry.path}'`);
      }

      const normalized = {
        path: entry.path,
        required: entry.required === undefined ? required : entry.required,
      };

      if (withFormat === true) {
        if (entry.format !== undefined) {
          if (typeof entry.format !== 'string') {
            throw new TypeError(`the format for '${entry.path}' must be a string`);
          }

          if (entry.format.trim() === '') {
            throw new TypeError(`the format for '${entry.path}' must be a non-empty string`);
          }
        }

        normalized.format = entry.format;
      }

      return normalized;
    }

    throw new TypeError(`${noun} must contain filenames or objects with a path`);
  });
}


/******************************************************************************/


/* Read one text file for a loader, returning null when the file does not exist
 * and is allowed to be missing.
 *
 * The noun names the kind of file in the message ("configuration" or "env"), so
 * that both loaders report a missing or unreadable file the same way. The
 * filename comes back with the content because a caller reports where a value
 * came from, and because a parser is chosen from the extension.
 *
 * A file is read as UTF-8 and one leading byte order mark (U+FEFF) is
 * removed here, before any parser sees the text. That covers the built-in
 * parsers and custom parsers alike. A U+FEFF anywhere else in the file is
 * left alone. */
export function readTextFile(name, options = {}) {
  const { cwd, required = false, noun } = options;
  const filename = path.resolve(cwd, name);

  try {
    const text = fs.readFileSync(filename, 'utf8');
    const content = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;

    return { filename, content };
  } catch (error) {
    // A file that is not there is only a problem when it was required.
    if (error.code === 'ENOENT') {
      if (required === true) {
        throw new Error(`cannot read required ${noun} file: ${name}`, { cause: error });
      }

      return null;
    }

    throw new Error(`cannot read ${noun} file '${name}': ${error.message}`, { cause: error });
  }
}


/******************************************************************************/


/* Read, parse and report one loader file. A missing or empty file returns null
 * or an undefined parsed value; a prepare or parse error goes to the caller's
 * fail sink, which throws or records it. */
export function readParsedFile(entry, options = {}) {
  const { cwd, noun, prepare, parse, fail } = options;
  const file = readTextFile(entry.path, { cwd, required: entry.required, noun });

  if (file === null) {
    return null;
  }

  if (file.content.trim() === '') {
    return { filename: file.filename, parsed: undefined };
  }

  let stage = 'prepare';

  try {
    const parser = prepare === undefined ? undefined : prepare(file.filename);
    stage = 'parse';
    return { filename: file.filename, parsed: parse(file.content, parser) };
  } catch (error) {
    fail(error, stage);
    return null;
  }
}


/******************************************************************************/


/* The message from an error that was caught, even when what was thrown is not
 * an Error instance. */
export const errorMessage = error =>
  error instanceof Error ? error.message : String(error);


/* True when a thrown error names the exact value that failed, so that a report
 * can show it instead of the whole field value. */
const hasErrorValue = error =>
  error !== null && typeof error === 'object' && Object.hasOwn(error, 'value');


/* Build an error that carries the exact value that failed. */
export const errorWithValue = (message, value) => {
  const error = new Error(message);
  error.value = value;
  return error;
};


/* The value that a thrown error names, or the fallback when it names none. */
export const errorValue = (error, fallback) =>
  hasErrorValue(error) === true ? error.value : fallback;


/******************************************************************************/
