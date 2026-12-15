/******************************************************************************/


import { isIP } from 'node:net';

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


/* The units that a duration can name, in milliseconds, largest first so that a
 * value is written with the biggest unit that fits. */
const DURATION_UNITS = { d: 86400000, h: 3600000, m: 60000, s: 1000, ms: 1 };

/* The same units as text. The order matters here, and only here: "ms" has to
 * be tried before "m", or "5ms" reads as five minutes. */
const DURATION_TOKEN = /(\d+(?:\.\d+)?|\.\d+)(ms|s|m|h|d)/g;


/* Turn duration text into milliseconds, or return the text when it is not made
 * only of a number and a unit, one pair after another. */
const readDuration = text => {
  const trimmed = text.trim();

  if (trimmed === '') {
    return text;
  }

  let total = 0;
  let end = 0;

  // Each match has to start where the previous one ended, so "1h 30m" and "1x"
  // fail rather than being read as the parts that happen to match.
  for (const match of trimmed.matchAll(DURATION_TOKEN)) {
    if (match.index !== end) {
      return text;
    }

    total += Number(match[1]) * DURATION_UNITS[match[2]];
    end = match.index + match[0].length;
  }

  if (end !== trimmed.length) {
    return text;
  }

  return Math.round(total);
};


/* Turn a whole number of milliseconds back into duration text.
 *
 * The largest unit that fits comes first, and a part with a count of zero is
 * left out, so 5400000 becomes "1h30m". Every text that this returns is one
 * that the duration type reads back as the same number of milliseconds. */
export const formatDuration = milliseconds => {
  if (Number.isSafeInteger(milliseconds) === false || milliseconds < 0) {
    throw new TypeError('formatDuration() needs a whole number of milliseconds, zero or more');
  }

  let text = '';
  let left = milliseconds;

  for (const [unit, size] of Object.entries(DURATION_UNITS)) {
    const count = Math.floor(left / size);

    if (count > 0) {
      text += `${count}${unit}`;
      left -= count * size;
    }
  }

  return text === '' ? '0ms' : text;
};


/* Turn 32 bits, written as ones and zeroes, into the dotted quad form. */
const quadFromBits = bits => [0, 8, 16, 24]
  .map(shift => Number.parseInt(bits.slice(shift, shift + 8), 2))
  .join('.');


/* Turn a prefix length into the dotted quad form of a netmask. */
const maskFromPrefix = prefix => quadFromBits('1'.repeat(prefix) + '0'.repeat(32 - prefix));


/* Read a netmask that is a dotted quad or a prefix length, and return the
 * dotted quad form, or null when it is not a usable mask. */
const readNetmask = value => {
  if (typeof value === 'number') {
    return Number.isInteger(value) === true && value >= 0 && value <= 32
      ? maskFromPrefix(value)
      : null;
  }

  if (typeof value !== 'string') {
    return null;
  }

  const text = value.trim();
  const prefix = text.startsWith('/') === true ? text.slice(1) : text;

  // A prefix length is a small number; "24" and "/24" mean the same thing.
  if (/^\d{1,2}$/.test(prefix) === true) {
    return Number(prefix) <= 32 ? maskFromPrefix(Number(prefix)) : null;
  }

  const parts = text.split('.');
  if (parts.length !== 4 || parts.some(part => /^\d{1,3}$/.test(part) === false)) {
    return null;
  }

  const octets = parts.map(Number);
  if (octets.some(octet => octet > 255) === true) {
    return null;
  }

  // The bits have to be a run of ones and then a run of zeroes. A quad such as
  // 255.0.255.0 has every octet in range and is still not a netmask.
  const bits = octets.map(octet => octet.toString(2).padStart(8, '0')).join('');

  return /^1*0*$/.test(bits) === true ? quadFromBits(bits) : null;
};


/* Read either form of an email value: a bare address, or a name with the
 * address in angle brackets. */
const readEmail = text => {
  const trimmed = text.trim();
  const match = /^(.*?)\s*<([^<>]*)>$/.exec(trimmed);

  if (match === null) {
    return { address: trimmed, name: null };
  }

  let name = match[1].trim();

  // A quoted name is what a comma or a comment in the name needs. The quotes
  // are part of the syntax, not part of the name.
  if (name.length >= 2 &&
      ((name.startsWith('"') === true && name.endsWith('"') === true) ||
       (name.startsWith("'") === true && name.endsWith("'") === true))
     )
  {
    name = name.slice(1, -1).trim();
  }

  return { address: match[2].trim(), name: name === '' ? null : name };
};


/* A practical check for an address: one @, no spaces, a dot in the domain, and
 * no part that starts or ends with a dot, so "a@b..c" and "a@b.c." fail. This
 * is not the RFC grammar, and it is not meant to be. */
const EMAIL_ADDRESS = /^[^\s@<>.]+(\.[^\s@<>.]+)*@[^\s@<>.]+(\.[^\s@<>.]+)+$/;


/* A network in the one text form that is in common use: an address, a slash,
 * and a prefix length. */
const CIDR_TEXT = /^(.+)\/(\d{1,3})$/;

const CIDR_MESSAGE = 'expected a network such as 172.16.1.0/24';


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


/* Split a text list on a separator. A backslash before the separator keeps the
 * separator as part of the item, and two backslashes give one backslash. A
 * backslash before anything else stays as it is. */
const splitList = (text, separator) => {
  const items = [];
  let item = '';
  let index = 0;

  while (index < text.length) {
    if (text.startsWith(separator, index) === true) {
      items.push(item);
      item = '';
      index += separator.length;
    } else if (text[index] === '\\' && text.startsWith(separator, index + 1) === true) {
      item += separator;
      index += separator.length + 1;
    } else if (text[index] === '\\' && text[index + 1] === '\\') {
      item += '\\';
      index += 2;
    } else {
      item += text[index];
      index += 1;
    }
  }

  items.push(item);
  return items;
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

  // A length of time, stored as an integer number of milliseconds.
  //
  // A string has to name its unit, because a bare "30" is a guess, and a wrong
  // guess in a timeout is expensive. Grouped forms such as "3d4h" and
  // "1h25m15s" are the ones that people write in a runbook. A number is taken
  // as milliseconds, which is what a value computed in code means.
  duration: {
    bounds: true,
    coerce(value) {
      return typeof value === 'string' ? readDuration(value) : value;
    },
    validate(value, { field }) {
      // A value past the exact range of a JavaScript number cannot be held as
      // a whole number, so it is refused rather than rounded in silence.
      if (Number.isSafeInteger(value) === false || value < 0) {
        return 'expected a duration such as 30s, 5m, 1h30m or 3d4h';
      }

      if (field.min !== undefined && value < field.min) {
        return `expected a duration of at least ${field.min} milliseconds`;
      }

      if (field.max !== undefined && value > field.max) {
        return `expected a duration of at most ${field.max} milliseconds`;
      }

      return true;
    },
  },

  // An IPv4 or IPv6 address, taken as the text that the platform accepts.
  ip: {
    coerce(value) {
      return typeof value === 'string' ? value.trim() : value;
    },
    validate(value) {
      return typeof value === 'string' && isIP(value) !== 0
        ? true
        : 'expected an IPv4 or IPv6 address';
    },
  },

  // A netmask, stored as a dotted quad.
  //
  // A prefix length such as 24 or /24 is accepted and turned into the dotted
  // quad form, so the rest of the program sees one shape. A mask whose bits are
  // not a run of ones and then zeroes is refused.
  netmask: {
    coerce(value) {
      const mask = readNetmask(value);
      return mask === null ? value : mask;
    },
    validate(value) {
      return typeof value === 'string' && readNetmask(value) !== null
        ? true
        : 'expected a netmask such as 255.255.255.0 or /24';
    },
  },

  // A network: an address and a prefix length, stored as { address, prefix }.
  //
  // "172.16.1.0/24" is the form that people write, and the object form is what
  // a JSON file can hold. The address does not have to be the network address,
  // so "10.0.0.5/24" is a host address with a useful prefix. The prefix limit
  // follows the address family: 32 for IPv4 and 128 for IPv6.
  cidr: {
    coerce(value) {
      if (typeof value !== 'string') {
        return value;
      }

      const match = CIDR_TEXT.exec(value.trim());

      if (match === null) {
        return value;
      }

      return { address: match[1], prefix: Number(match[2]) };
    },
    validate(value) {
      if (isPlainObject(value) === false || typeof value.address !== 'string') {
        return CIDR_MESSAGE;
      }

      const family = isIP(value.address);

      if (family === 0) {
        return CIDR_MESSAGE;
      }

      const max = family === 4 ? 32 : 128;

      if (Number.isInteger(value.prefix) === false ||
          value.prefix < 0 ||
          value.prefix > max
         )
      {
        return `expected a prefix length from 0 to ${max}`;
      }

      return true;
    },
  },

  // An email address, stored as { address, name }.
  //
  // The name is null when the value is a bare address. The forms are
  // "user@example.com" and "Name <user@example.com>".
  email: {
    coerce(value) {
      return typeof value === 'string' ? readEmail(value) : value;
    },
    validate(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value) === true ||
          typeof value.address !== 'string' || EMAIL_ADDRESS.test(value.address) === false
         )
      {
        return 'expected an email address, or a name with the address in angle brackets';
      }

      if (value.name !== null && (typeof value.name !== 'string' || value.name === '')) {
        return 'expected a name or null';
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

          // JSON elements keep their JSON types and are not coerced from text.
          return Array.isArray(parsed) === true ? convert(parsed, false) : parsed;
        }

        const separator = field.separator ?? ',';
        return convert(splitList(value, separator).map(item => item.trim()), true);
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
