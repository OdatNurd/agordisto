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
  // Reject values that cannot be plain key bags before checking prototypes.
  if (value === null || typeof value !== 'object' || Array.isArray(value) === true) {
    return false;
  }

  // Plain objects have Object.prototype or no prototype at all.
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
 * The name labels the value in the error message. */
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


/* Check that a value is a boolean, and throw an error when it is not. The name
 * labels the value in the error message. */
export const checkBoolean = (value, name) => {
  if (typeof value !== 'boolean') {
    throw new TypeError(`${name} must be a boolean`);
  }
};


/* Check that a value is an array of strings, and throw an error when it is
 * not. The name labels the value in the error message. */
export const checkArrayOfStrings = (value, name) => {
  if (Array.isArray(value) === false ||
      value.every(item => typeof item === 'string') === false)
  {
    throw new TypeError(`${name} must be an array of strings`);
  }
};


/* Check that a value is a function, and throw an error when it is not. The
 * name labels the value in the error message. A caller with its own error
 * style can pass fail to report the problem instead of throwing. */
export const checkFunction = (value, name, fail) => {
  if (typeof value !== 'function') {
    if (fail === undefined) {
      throw new TypeError(`${name} must be a function`);
    }

    fail();
  }
};


/* Check that a value is a finite number, and throw an error when it is not.
 * The name labels the value in the error message. A caller with its own error
 * style can pass fail to report the problem instead of throwing. */
export const checkFiniteNumber = (value, name, fail) => {
  if (Number.isFinite(value) === false) {
    if (fail === undefined) {
      throw new TypeError(`${name} must be a finite number`);
    }

    fail();
  }
};


/* Check that a value is one of the allowed values, and throw an error when it
 * is not. The name labels the value in the error message. */
export const checkOneOf = (value, allowed, name) => {
  if (allowed.has(value) === false) {
    throw new TypeError(`${name} must be one of: ${[...allowed].join(', ')}`);
  }
};


/* Check that an options object is a plain object and that every key in it is
 * one that the caller knows about.
 *
 * A misspelled option should fail loudly rather than quietly do nothing, which
 * is the same reason that a field rejects an unknown property. */
export const checkOptions = (options, allowed, noun) => {
  checkPlainObject(options, `${noun} options`);

  // Refuse any option name the caller did not declare.
  for (const key of Object.keys(options)) {
    if (allowed.has(key) === false) {
      throw new TypeError(`unknown ${noun} option '${key}'`);
    }
  }
};


/******************************************************************************/


/* The message from an error that was caught, even when what was thrown is not
 * an Error instance. */
export const errorMessage = error =>
  error instanceof Error ? error.message : String(error);


/******************************************************************************/
