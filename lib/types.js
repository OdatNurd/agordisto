/******************************************************************************/


import JSON5 from 'json5';

import { createRegistry } from './registry.js';
import {
  checkString, errorMessage, errorValue, errorWithValue, isPlainObject,
} from './util.js';


/******************************************************************************/


/* This helper is used to set up to dump the allowed values of an enum for error
 * messages. */
const renderValues = values => values.map(value => JSON.stringify(value)).join(', ');


/* This helper describes a numeric range in error messages. */
const rangeMessage = (noun, min, max) => {
  if (min !== undefined && max !== undefined) {
    return `expected ${noun} between ${min} and ${max}`;
  }

  if (min !== undefined) {
    return `expected ${noun} of at least ${min}`;
  }

  if (max !== undefined) {
    return `expected ${noun} of at most ${max}`;
  }

  return `expected ${noun}`;
};


/* This helper converts a value from a string layer into a number.
 *
 * An empty string is left alone so that the type check reports it as a number
 * problem rather than silently turning it into zero. */
const coerceNumber = (value, { fromString }) => {
  if (fromString !== true || typeof value !== 'string') {
    return value;
  }

  const text = value.trim();
  if (text === '') {
    return value;
  }

  // Keep the text when it is not a finite number, so that an array item error
  // shows what the user typed instead of NaN.
  const number = Number(text);
  return Number.isFinite(number) === true ? number : value;
};


/******************************************************************************/


/* The list of built in types that are available without requiring any user
 * registration.
 *
 * Each entry is called with a context that carries the originating layer,
 * the field descriptor and the type registry, so an array can find its item
 * type. */
const BUILTIN_TYPES = {
  // A string, optionally with a length range.
  string: {
    bounds: true,
    validate(value, { field }) {
      if (typeof value !== 'string') {
        return 'expected a string';
      }

      if (field.min !== undefined && value.length < field.min) {
        return `expected at least ${field.min} characters`;
      }

      if (field.max !== undefined && value.length > field.max) {
        return `expected at most ${field.max} characters`;
      }

      return true;
    },
  },

  // A boolean. Strings from the environment or the command line accept the
  // forms that people actually type; a value from a file has to be a real
  // boolean so that "true" in a file is caught for the nonsense it is.
  boolean: {
    coerce(value, { fromString }) {
      if (fromString !== true || typeof value !== 'string') {
        return value;
      }

      const text = value.trim().toLowerCase();
      if (['true', '1', 'yes', 'on', 'enabled'].includes(text) === true) {
        return true;
      }

      if (['false', '0', 'no', 'off', 'disabled'].includes(text) === true) {
        return false;
      }

      return value;
    },
    validate(value) {
      return typeof value === 'boolean'
        ? true
        : 'expected a boolean (true, false, 1, 0, yes or no, on or off, enabled or disabled)';
    },
  },

  // Any finite number.
  number: {
    bounds: true,
    coerce: coerceNumber,
    validate(value, { field }) {
      if (typeof value !== 'number' || Number.isFinite(value) === false) {
        return 'expected a finite number';
      }

      if (field.min !== undefined && value < field.min) {
        return rangeMessage('a number', field.min, field.max);
      }

      if (field.max !== undefined && value > field.max) {
        return rangeMessage('a number', field.min, field.max);
      }

      return true;
    },
  },

  /// A whole number. A string such as "3000.5" fails rather than being blasted
   // by parseInt(), because that is almost certainly not what the author meant.
  integer: {
    bounds: true,
    coerce: coerceNumber,
    validate(value, { field }) {
      if (typeof value !== 'number' || Number.isFinite(value) === false || Number.isInteger(value) === false) {
        return 'expected an integer';
      }

      if (field.min !== undefined && value < field.min) {
        return rangeMessage('an integer', field.min, field.max);
      }

      if (field.max !== undefined && value > field.max) {
        return rangeMessage('an integer', field.min, field.max);
      }

      return true;
    },
  },

  // An integer that is a usable TCP/IP port.
  //
  // Zero is only allowed when the field says so, because a server that binds to
  // zero gets an ephemeral port and that is a deliberate choice rather than a
  // default.
  port: {
    bounds: true,
    coerce: coerceNumber,
    validate(value, { field }) {
      if (typeof value !== 'number' || Number.isInteger(value) === false) {
        return 'expected a port number';
      }

      const low = field.allowZero === true ? 0 : 1;
      const min = field.min === undefined ? low : Math.max(field.min, low);
      const max = field.max === undefined ? 65535 : Math.min(field.max, 65535);

      if (value < min || value > max) {
        return rangeMessage('a port number', min, max);
      }

      return true;
    },
  },

  // A native URL instance.
  //
  // A string is accepted from any layer, because a URL is a structured value
  // that has a single obvious string form; an existing URL instance is cloned
  // so that the configuration cannot be changed by mutating the object that was
  // given to it.
  url: {
    coerce(value) {
      if (typeof value === 'string') {
        try {
          return new URL(value);
        } catch {
          return value;
        }
      }

      if (value instanceof URL) {
        return new URL(value.href);
      }

      if (value !== null && typeof value === 'object' && typeof value.href === 'string') {
        try {
          return new URL(value.href);
        } catch {
          return value;
        }
      }

      return value;
    },
    validate(value, { field }) {
      if ((value instanceof URL) === false) {
        return 'expected a URL';
      }

      if (field.protocols !== undefined && field.protocols.includes(value.protocol) === false) {
        return `the protocol ${JSON.stringify(value.protocol)} is not allowed (expected one of: ${field.protocols.join(', ')})`;
      }

      return true;
    },
  },

  // One of a fixed set of option values.
  //
  // A numeric value from the environment is converted before the membership
  // check, because every environment value is a string and "2" should be able
  // to select the number 2.
  enum: {
    coerce(value, { fromString, field }) {
      if (fromString !== true || typeof value !== 'string') {
        return value;
      }

      if (field.values.includes(value) === true) {
        return value;
      }

      const text = value.trim();
      if (text === '') {
        return value;
      }

      const number = Number(text);
      return field.values.includes(number) === true ? number : value;
    },
    validate(value, { field }) {
      return field.values.includes(value) === true
        ? true
        : `expected one of: ${renderValues(field.values)}`;
    },
  },

  // A list of values of a single type.
  //
  // Files must contain a real array; a string from the environment can be JSON
  // (when it starts with "[") or a separated list; the command line builds the
  // list from repeated options.
  array: {
    bounds: true,
    coerce(value, { fromString, field, types }) {
      const itemType = types.get(field.items ?? 'string');

      // An item that cannot be coerced should name its position, so the
      // conversion is wrapped rather than left as a bare map.
      const convert = (items, itemFromString) => items.map((item, index) => {
        try {
          return itemType.coerce(item, { fromString: itemFromString, field: {}, types });
        } catch (err) {
          const failed = errorValue(err, item);
          throw errorWithValue(`item ${index}: ${errorMessage(err)}`, failed);
        }
      });

      if (fromString === true && typeof value === 'string') {
        const text = value.trim();

        if (text === '') {
          return [];
        }

        if (text.startsWith('[') === true) {
          let parsed;

          try {
            parsed = JSON5.parse(text);
          } catch {
            return value;
          }

          return Array.isArray(parsed) === true ? convert(parsed, false) : parsed;
        }

        const separator = field.separator ?? ',';
        const items = text.split(separator).map(item => item.trim());

        // A trailing separator is not an issue and rarely, if ever, intended to
        // mean a list should have an empty item. So drop the empty item that
        // one might leave behind.
        while (items.length > 0 && items[items.length - 1] === '') {
          items.pop();
        }

        return convert(items, true);
      }

      if (Array.isArray(value) === false) {
        return value;
      }

      return convert(value, fromString === true);
    },
    validate(value, { field, types }) {
      if (Array.isArray(value) === false) {
        return 'expected an array';
      }

      if (field.min !== undefined && value.length < field.min) {
        return `expected at least ${field.min} items`;
      }

      if (field.max !== undefined && value.length > field.max) {
        return `expected at most ${field.max} items`;
      }

      // Length errors above return a message, so the whole array is shown. An
      // item error throws with the item attached, so only that item is shown.
      const itemType = types.get(field.items ?? 'string');

      for (let index = 0; index < value.length; index += 1) {
        let verdict;

        try {
          verdict = itemType.validate(value[index], { field: {}, types });
        } catch (err) {
          const item = errorValue(err, value[index]);
          throw errorWithValue(`at index ${index}: ${errorMessage(err)}`, item);
        }

        if (verdict !== true) {
          throw errorWithValue(`at index ${index}: ${verdict}`, value[index]);
        }
      }

      return true;
    },
  },

  // Any value that is not undefined. The field is still required or optional in
  // the usual way, and a custom validate call still runs.
  '*': {
    validate() {
      return true;
    },
  },
};


/******************************************************************************/


/* A small helper that checks to see that a name can be used as a type name. */
const checkName = name => {
  checkString(name, 'a type name');

  if (/\s/.test(name) === true) {
    throw new TypeError(`the type name '${name}' must not contain whitespace`);
  }

  return name;
};


/* A helper that normalizes a type option by filling in the optional parts of a
 * definition that are missing, and checking the rest for validity. */
const normalizeType = (name, definition) => {
  if (isPlainObject(definition) === false) {
    throw new TypeError(`the '${name}' type requires a definition object`);
  }

  const { bounds, coerce, validate } = definition;

  if (bounds !== undefined && typeof bounds !== 'boolean') {
    throw new TypeError(`the bounds member of the '${name}' type must be a boolean`);
  }

  if (coerce !== undefined && typeof coerce !== 'function') {
    throw new TypeError(`the coerce member of the '${name}' type must be a function`);
  }

  if (validate !== undefined && typeof validate !== 'function') {
    throw new TypeError(`the validate member of the '${name}' type must be a function`);
  }

  return {
    bounds: bounds === true,
    coerce: coerce ?? (value => value),
    validate: validate ?? (() => true),
  };
};


/* The registry of types that every config instance starts with. The built in
 * types are registered before any config is created, so a schema can use them
 * directly. */
const typeRegistry = createRegistry({
  normalize: checkName,
  prepare: normalizeType,
  localError: 'types must be an object',
  duplicateError: name => `the '${name}' type is already registered`,
  unknownError: name => `unknown configuration type '${name}'`,
});

for (const [name, definition] of Object.entries(BUILTIN_TYPES)) {
  typeRegistry.register(name, definition);
}


/******************************************************************************/


/* Register a new type in the global registry so that it can be used by every
 * config instance created after this call.
 *
 * A type is an object with an optional coerce(value, context) function and an
 * optional validate(value, context) function.
 *
 * coerce turns a value into the runtime form; validate returns true, or a
 * message that says what rule was broken. Throwing from either function is also
 * a failure, and the thrown message is used.
 *
 * Built-in names cannot be replaced, because a package that quietly changed the
 * meaning of "string" would be a very unpleasant dependency indeed, and I for
 * one do not want to be the recipient of the sack of doorknobs to the head. */
export function registerType(name, definition) {
  typeRegistry.register(name, definition);
}


/******************************************************************************/


/* Create a view of the type registry that any one config instance uses. It
 * starts with the global types and may add or replace them with the entries
 * given here. */
export function createTypeRegistry(local) {
  return typeRegistry.view(local);
}


/******************************************************************************/
