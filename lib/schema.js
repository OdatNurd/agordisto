/******************************************************************************/


import { IDENTIFIER } from './env-syntax.js';
import { portBounds } from './types.js';
import {
  checkFiniteNumber, checkFunction, isPlainObject, isValidEnvName,
  joinFieldPath,
} from './util.js';


/******************************************************************************/


/* Every property that a field description can have, and how describe() copies
 * it: "copy" keeps the value, "list" makes a new array, and false means
 * describe() builds the property in its fixed output or omits it.
 *
 * This is used so that we can enforce directly that something is hinky, rather
 * than just blindly ignoring keys we do not understand, which may lead to a
 * typo causing a default to be used in an unexpected way.
 *
 * Lessons learned the hard way... */
export const FIELD_PROPERTIES = {
  type: false,
  doc: false,
  default: false,
  required: false,
  nullable: false,
  env: false,
  arg: false,
  short: false,
  sensitive: false,
  values: 'list',
  items: 'copy',
  separator: 'copy',
  min: 'copy',
  max: 'copy',
  protocols: 'list',
  allowZero: 'copy',
  runtime: false,
  validate: false,
};


/* Every property name that a field description can use. */
const FIELD_KEYS = new Set(Object.keys(FIELD_PROPERTIES));


/* Names that would let a schema, a file or a resolution walk change the shape
 * of an ordinary object. None of them are useful as configuration keys. */
const RESERVED_NAMES = new Set(['__proto__', 'constructor', 'prototype']);


/* The form that URL.protocol uses: a lowercase scheme followed by a colon, such
 * as 'https:'. A value is compared with URL.protocol as it is, so every entry
 * has to be in exactly this form. */
const URL_PROTOCOL = /^[a-z][a-z0-9+.-]*:$/;


/* The sentinel that asks for an environment variable name derived from the
 * field path. Symbol.for() shares the same symbol between separate copies of
 * the library in one process, so a schema and the config that reads it agree
 * even when each one loaded its own copy. */
export const infer = Symbol.for('@odatnurd/agordisto.inferEnvVar');


/******************************************************************************/


/* Resolve the final env name for a field, or undefined when it has no env
 * wiring. The infer sentinel derives the base name from the field path, and the
 * instance prefix is added last to explicit and inferred names alike. */
const resolveEnvName = (fail, fieldPath, value, envPrefix) => {
  // No env wiring means there is no name to resolve.
  if (value === undefined) {
    return undefined;
  }

  // Only explicit names need validation; inferred ones are identifiers.
  if (value !== infer && isValidEnvName(value) === false) {
    fail(`'${fieldPath}' has an invalid env name`);
  }

  // The instance prefix applies to both explicit and inferred names.
  return envPrefix + (value === infer
    ? fieldPath.toUpperCase().replaceAll('.', '_')
    : value);
};


/* Helper to verify that a key can be used as a field or group name. */
const checkName = (fail, name, prefix) => {
  // Can't be empty.
  if (name === '') {
    fail(`'${joinFieldPath(prefix, name)}' has an empty name`);
  }

  // Can't have periods in them because that messes up object navigation later.
  if (name.includes('.') === true) {
    fail(`the name '${name}' must not contain a period; use a nested group instead`);
  }

  // The name has to be a valid identifier, since it's used as the key in an
  // object at runtime (and we want to use dot notation to access it).
  const identifier = IDENTIFIER.exec(name);
  if (identifier === null || identifier[0] !== name) {
    fail(`the name '${name}' must be an identifier (letters, digits and underscores, not starting with a digit)`);
  }

  // Can't be a reserved name.
  if (RESERVED_NAMES.has(name) === true) {
    fail(`the name '${name}' is reserved`);
  }
};


/* Check that an optional field property has the expected type. */
const checkOptionType = (fail, fieldPath, field, key, type, label = key) => {
  if (field[key] === undefined || typeof field[key] === type) {
    return;
  }

  fail(`'${fieldPath}' has a non-${type} ${label}`);
};


/* A helper to test if a field description represents a field rather than a
 * group of items.
 *
 * A group is an object of children, so it normally has no "type" key. A group
 * can still have a child named "type"; that child is itself an object, which is
 * what tells the two cases apart. */
const isFieldDescriptor = descriptor =>
  Object.hasOwn(descriptor, 'type') === true &&
  (typeof descriptor.type === 'string' || isPlainObject(descriptor.type) === false);


/******************************************************************************/


/* Read the content of a field. This checks the field description and returns
 * the field as written, with the resolved env name set.
 *
 * Checks here ensure that a bad schema fails while the schema is still being
 * defined rather than at the first time that the schema is actually loaded. */
function readField(fail, fieldPath, field, types, envNames, argNames, shortNames, envPrefix) {
  // Verify that everything actually exists.
  for (const key of Object.keys(field)) {
    if (FIELD_KEYS.has(key) === false) {
      fail(`'${fieldPath}' has an unknown property '${key}'`);
    }
  }

  // All fields need to have a type, so that we know how to process it.
  if (typeof field.type !== 'string' || field.type === '') {
    fail(`'${fieldPath}' must name a type`);
  }

  // If there is a type, but we don't know what it is, then complain.
  if (types.has(field.type) === false) {
    fail(`'${fieldPath}' uses the unknown type '${field.type}'`);
  }

  // The doc field has to be a string.
  checkOptionType(fail, fieldPath, field, 'doc', 'string');

  // There is a set of keys that require a boolean value because they are all
  // toggles. If any are not, then that's an issue.
  for (const key of ['required', 'nullable', 'sensitive', 'allowZero', 'runtime']) {
    checkOptionType(fail, fieldPath, field, key, 'boolean', `'${key}'`);
  }

  // A runtime field is derived by the program from the load context, so it has
  // no wiring to a layer that could supply a value, and its value has to be
  // produced when the configuration loads.
  if (field.runtime === true) {
    for (const key of ['env', 'arg', 'short']) {
      if (field[key] !== undefined) {
        fail(`'${fieldPath}' is a runtime field and must not have ${key === 'short' ? 'a' : 'an'} ${key} name`);
      }
    }

    checkFunction(field.default, 'default', () => fail(
      `'${fieldPath}' is a runtime field and needs a function default`
    ));
  }

  // Resolve the final environment name, or undefined when the field has no
  // env wiring. Explicit and inferred names both get the instance prefix.
  const env = resolveEnvName(fail, fieldPath, field.env, envPrefix);

  // If there is a command line argument, it has to be a non-empty string that
  // starts with the appropriate character and does not contain anything hinky.
  if (field.arg !== undefined) {
    if (typeof field.arg !== 'string' || field.arg === '' || field.arg.startsWith('-') === true ||
        /\s/.test(field.arg) === true || field.arg.includes('=') === true
       )
    {
      fail(`'${fieldPath}' has an invalid arg name`);
    }
  }

  // Same as above, but related to the short option instead; has to be a single
  // ASCII letter, so that a digit or punctuation cannot be mistaken for a flag
  // or for a negative number.
  if (field.short !== undefined) {
    if (typeof field.short !== 'string' || /^[A-Za-z]$/.test(field.short) === false) {
      fail(`'${fieldPath}' has an invalid short name`);
    }

    if (field.arg === undefined) {
      fail(`'${fieldPath}' has a short name but no arg name`);
    }
  }

  // If there is a validator, but it's not a function, that is a boo boo.
  if (field.validate !== undefined) {
    checkFunction(field.validate, 'validate', () => fail(
      `'${fieldPath}' has a non-function validate`
    ));
  }

  // A minimum or maximum has to be a finite number, and the field type has to
  // accept bounds; otherwise it makes no sense.
  for (const key of ['min', 'max']) {
    if (field[key] !== undefined) {
      checkFiniteNumber(field[key], key, () => fail(
        `'${fieldPath}' has a non-numeric '${key}'`
      ));
    }
  }

  // Only a type that reads the bounds may have them. A type definition opts in
  // with bounds: true, and a custom type decides what the bounds mean.
  if ((field.min !== undefined || field.max !== undefined) &&
      types.get(field.type).bounds !== true)
  {
    fail(`'${fieldPath}' has min or max but the '${field.type}' type does not accept bounds`);
  }

  // If we have a valid min and max, but they're in the wrong order, then moan.
  // We could swap them, but I would rather people do things correctly.
  if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
    fail(`'${fieldPath}' has a min that is larger than its max`);
  }

  // If a field is an enumeration, its value has to be an array that has some
  // actual values in it.
  if (field.type === 'enum') {
    if (Array.isArray(field.values) === false || field.values.length === 0) {
      fail(`'${fieldPath}' is an enum without values`);
    }

    // Every value of an enum has to be a string or a number.
    for (const value of field.values) {
      if (typeof value !== 'string' && typeof value !== 'number') {
        fail(`'${fieldPath}' has an enum value that is not a string or a number`);
      }
    }

  // Don't allow values in a place that is not an enum; that is someone that has
  // borked their schema.
  } else if (field.values !== undefined) {
    fail(`'${fieldPath}' has values but is not an enum`);
  }

  // When a field is an array, it may name the type of its items; a string item
  // is the default.
  if (field.type === 'array') {
    if (field.items !== undefined) {
      // The field that names the type of objects has to exist and be a string.
      if (typeof field.items !== 'string' || field.items === '') {
        fail(`'${fieldPath}' has an invalid item type`);
      }

      // The type of an item has to be known.
      if (types.has(field.items) === false) {
        fail(`'${fieldPath}' uses the unknown item type '${field.items}'`);
      }

      // An item type is used without field options, so an enum has nowhere to
      // get its values from and would fail at the first value.
      if (field.items === 'enum') {
        fail(`'${fieldPath}' cannot use 'enum' as an item type; an enum needs its own values`);
      }
    }

    // If an item separator is given, it has to be a non-empty string without a
    // backslash, because a backslash escapes the separator.
    if (field.separator !== undefined && (
      typeof field.separator !== 'string'
      || field.separator === ''
      || field.separator.includes('\\') === true
    )) {
      fail(`'${fieldPath}' has an invalid separator`);
    }
  } else {
    // If there is an items field but this is not an array, that's bad.
    if (field.items !== undefined) {
      fail(`'${fieldPath}' has items but is not an array`);
    }

    // If there is a separator, but this is not an array, that's bad.
    if (field.separator !== undefined) {
      fail(`'${fieldPath}' has a separator but is not an array`);
    }
  }

  // Verify a field that specifies a URL protocol.
  if (field.protocols !== undefined) {
    // Get cranky if the field type is not 'url'
    if (field.type !== 'url') {
      fail(`'${fieldPath}' has protocols but is not a url`);
    }

    // The list of protocols has to be a non-empty array.
    if (Array.isArray(field.protocols) === false || field.protocols.length === 0) {
      fail(`'${fieldPath}' has invalid protocols`);
    }

    // Every protocol has to have the form that URL.protocol uses, and a name
    // may appear only once. Check this here so that a typo fails when the
    // config is defined, not on the first load.
    const seen = new Set();
    for (const protocol of field.protocols) {
      if (typeof protocol !== 'string' || URL_PROTOCOL.test(protocol) === false) {
        fail(
          `'${fieldPath}' has an invalid protocol '${String(protocol)}' ` +
          "(expected a lowercase scheme followed by a colon, such as 'https:')"
        );
      }

      if (seen.has(protocol) === true) {
        fail(`'${fieldPath}' has a duplicate protocol '${protocol}'`);
      }

      seen.add(protocol);
    }
  }

  // allowZero is a specific value that allows a port designation to be 0 in the
  // config (indicating that the underlying code using the config will allow an
  // automatically bound port); this can only be done on port fields.
  if (field.allowZero !== undefined && field.type !== 'port') {
    fail(`'${fieldPath}' has allowZero but is not a port`);
  }

  // A port is clamped to 1..65535 (or 0..65535), so bounds that leave no usable
  // value would reject every input forever.
  if (field.type === 'port') {
    const { min, max } = portBounds(field);

    if (min > max) {
      fail(`'${fieldPath}' has port bounds with no allowed value`);
    }
  }

  // Claim a wiring name for this field, refusing a duplicate or a clash with
  // the other kind of command line name.
  const claimName = (names, name, label, other, otherLabel) => {
    // Reject a name already used by another field of the same kind.
    if (names.has(name) === true) {
      fail(`the ${label} name '${name}' is used by both '${names.get(name)}' and '${fieldPath}'`);
    }

    // Also reject a clash between long and short command line names.
    if (other !== undefined && other.has(name) === true) {
      fail(`the ${label} name '${name}' conflicts with the ${otherLabel} name of '${other.get(name)}'`);
    }

    // Record the owner so a later field can name the conflict.
    names.set(name, fieldPath);
  };

  // The same environment variable or command line flag on two fields would
  // quietly give both fields the same value, which is never what was meant.
  // Env names are claimed after the prefix, so a collision names the final
  // variable that both fields would read.
  if (env !== undefined) {
    claimName(envNames, env, 'env');
  }

  if (field.arg !== undefined) {
    claimName(argNames, field.arg, 'arg', shortNames, 'short');
  }

  if (field.short !== undefined) {
    claimName(shortNames, field.short, 'short', argNames, 'arg');
  }

  // Keep the caller's schema untouched; the resolved name lives on a copy.
  return env === field.env ? field : { ...field, env };
}


/******************************************************************************/


/* Helper to determine if a field is required or not.
 *
 * A nullable field is never required: it resolves to null when no layer
 * supplies a value, so load() has nothing to report, even when the field says
 * required: true.
 *
 * For a field that is not nullable, an explicit required wins. Otherwise a
 * static default is a value and makes the field optional, while a dynamic
 * default is not a value until it runs: if the function produces nothing, the
 * field is missing, so the field counts as required here as well. That is what
 * makes describe() agree with load().
 *
 * An explicit required: false allows the value to be left out entirely, in
 * which case get() returns undefined and dump() omits it. */
export const isRequiredField = field => {
  // A nullable field is always optional because missing values become null.
  if (field.nullable === true) {
    return false;
  }

  // An explicit required flag decides directly.
  if (field.required !== undefined) {
    return field.required === true;
  }

  // A static default counts as a value; a dynamic default must run first.
  return field.default === undefined || typeof field.default === 'function';
};


/******************************************************************************/


/* The main entry point to a schema definition.
 *
 * This walks a nested schema and builds the maps that the resolver and the
 * accessors use. This sets up every field, every group, the child order of each
 * group, and the field order for reports.
 *
 * This specifically does not do any IO and doesn't look at any values; it only
 * worries about the shape of the schema. */
export function buildSchema(schema, types, envPrefix = '') {
  // The schema needs to be a plain object.
  if (isPlainObject(schema) === false) {
    throw new Error('invalid schema: expected an object');
  }

  // Get ready for all of the values.
  const fields = new Map();
  const groups = new Set(['']);
  const children = new Map([['', []]]);
  const order = [];
  const envNames = new Map();
  const argNames = new Map();
  const shortNames = new Map();

  // Helper to throw errors when something is invalid.
  const fail = message => {
    throw new Error(`invalid schema: ${message}`);
  };

  // Helper that does the bulk of the work. This will walk the schema, doing a
  // recursive descent on children. Assuming it does not throw, it updates the
  // values above as needed.
  const walk = (node, prefix) => {
    // Iterate over all of the entries in the passed-in node, handling them as
    // needed.
    const names = [];
    for (const [name, descriptor] of Object.entries(node)) {
      // Verify that this name is good, then make the field path out of it.
      checkName(fail, name, prefix);
      const fieldPath = joinFieldPath(prefix, name);

      // The descriptor has to be a plain object, either a field or a group of
      // fields.
      if (isPlainObject(descriptor) === false) {
        fail(`'${fieldPath}' must be a field (an object with a type) or a group of fields`);
      }

      // If this descriptor represents a field, then handle it.
      if (isFieldDescriptor(descriptor) === true) {
        // Pull the field values out now; this does the validation needed to
        // ensure that the schema entry is correct.
        const field = readField(fail, fieldPath, descriptor, types, envNames, argNames, shortNames, envPrefix);

        // Add the information for this field to the schema.
        fields.set(fieldPath, {
          path: fieldPath,
          field,
          typeDef: types.get(field.type),
        });

        // Store and continue.
        order.push(fieldPath);
        names.push(name);
        continue;
      }

      // If we get here, this is an object that has no fields inside; that is an
      // issue. Empty groups are not allowed.
      if (Object.keys(descriptor).length === 0) {
        fail(`group '${fieldPath}' has no fields`);
      }

      // Add the data we gathered.
      groups.add(fieldPath);
      children.set(fieldPath, []);
      names.push(name);

      // Recurse into the child to gather the content there.
      walk(descriptor, fieldPath);
    }

    // All good; set up our children.
    children.set(prefix, names);
  };

  // Kick off the schema walk at the root and return the result.
  walk(schema, '');
  return { fields, groups, children, order };
}


/******************************************************************************/
