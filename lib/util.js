/******************************************************************************/


import fs from 'node:fs';
import path from 'node:path';


/******************************************************************************/


/* True if the value is a plain object; a plain object is an object whose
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


/* Define an own property on an object, rather than assigning to it.
 *
 * A key such as "__proto__" is an own property when it comes from a parsed
 * file, but a plain assignment would change the prototype of the target object
 * instead of storing the value.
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


/* Check that a value is a non-empty string, and name the option in the error
 * when it is not. */
export const checkString = (value, name) => {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TypeError(`${name} must be a non-empty string`);
  }
};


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


/* Check that a value can hold environment variables: a plain object or the
 * process environment. process.env has a special prototype, so isPlainObject()
 * returns false for it. */
export const checkEnvironment = (value, name) => {
  if (value !== process.env) {
    checkPlainObject(value, name);
  }
};


/* Check that a value is a boolean, and name the option in the error. */
export const checkBoolean = (value, name) => {
  if (typeof value !== 'boolean') {
    throw new TypeError(`${name} must be a boolean`);
  }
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
 * kept as content. */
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
