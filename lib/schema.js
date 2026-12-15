/******************************************************************************/


import { isPlainObject } from './util.js';


/******************************************************************************/


/* The list of all properties that a field description can have.
 *
 * This is used so that we can enforce directly that something is hinky, rather
 * than just blindling ignoring keys we do not underatand, which may lead to a
 * typo causing a default to be used in an unexpected way.
 *
 * Lessons learned the hard way... */
const FIELD_KEYS = new Set([
  'type', 'doc', 'default', 'required', 'nullable', 'env', 'arg', 'short',
  'sensitive', 'min', 'max', 'values', 'items', 'separator', 'protocols',
  'allowZero', 'runtime', 'validate',
]);


/* Names that would let a schema, a file or a resolution walk change the shape
 * of an ordinary object. None of them are useful as configuration keys. */
const RESERVED_NAMES = new Set(['__proto__', 'constructor', 'prototype']);


/* The form that URL.protocol uses: a lowercase scheme followed by a colon, such
 * as 'https:'. A value is compared with URL.protocol as it is, so every entry
 * has to be in exactly this form. */
const URL_PROTOCOL = /^[a-z][a-z0-9+.-]*:$/;


/******************************************************************************/


/* Helper to verify that a a key can be used as a field or group name. */
const checkName = (fail, name, prefix) => {
  const shown = prefix === '' ? name : `${prefix}.${name}`;

  // Can't be empty.
  if (name === '') {
    fail(`'${shown}' has an empty name`);
  }

  // Can't have periods in them because that messes up object navigation later.
  if (name.includes('.') === true) {
    fail(`the name '${name}' must not contain a period; use a nested group instead`);
  }

  // The name has to be a valid identifier, since it's used as the key in an
  // object at runtime (and we want to use dot notation to access it).
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) === false) {
    fail(`the name '${name}' must be an identifier (letters, digits and underscores, not starting with a digit)`);
  }

  // Can't be a reserved name.
  if (RESERVED_NAMES.has(name) === true) {
    fail(`the name '${name}' is reserved`);
  }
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


/* Read the content of a field. This will check and normalize the field
 * description used, but keep it as witten.
 *
 * Checks here ensure that a bad schema fails while the schema is still being
 * defined rather than at the first time that the schema is actualy loaded. */
function readField(fail, fieldPath, field, types, envNames, argNames, shortNames) {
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

  // If there is a type, but we don't know what it is, then complain./
  if (types.has(field.type) === false) {
    fail(`'${fieldPath}' uses the unknown type '${field.type}'`);
  }

  // The document field has to be a string.
  if (field.doc !== undefined && typeof field.doc !== 'string') {
    fail(`'${fieldPath}' has a non-string doc`);
  }

  // There are a set of keys that require a boolean value because they are all
  // toggles. If any are not, then that's an issue.
  for (const key of ['required', 'nullable', 'sensitive', 'allowZero', 'runtime']) {
    if (field[key] !== undefined && typeof field[key] !== 'boolean') {
      fail(`'${fieldPath}' has a non-boolean '${key}'`);
    }
  }

  // A runtime field is derived by the program from the load context, so it has
  // no wiring to a layer that could supply a value, and its value has to be
  // produced when the configuration loads.
  if (field.runtime === true) {
    if (field.env !== undefined) {
      fail(`'${fieldPath}' is a runtime field and must not have an env name`);
    }

    if (field.arg !== undefined) {
      fail(`'${fieldPath}' is a runtime field and must not have an arg name`);
    }

    if (field.short !== undefined) {
      fail(`'${fieldPath}' is a runtime field and must not have a short name`);
    }

    if (typeof field.default !== 'function') {
      fail(`'${fieldPath}' is a runtime field and needs a function default`);
    }
  }

  // An environment name has to be a string, and one that holds whitespace or
  // '=' can never be looked up, so the schema is wrong rather than the value.
  if (field.env !== undefined &&
      (typeof field.env !== 'string' || field.env === '' || /[\s=]/.test(field.env) === true)
     )
  {
    fail(`'${fieldPath}' has an invalid env name`);
  }

  // If there is a command line argument, it has to be a non empty string that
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
  if (field.validate !== undefined && typeof field.validate !== 'function') {
    fail(`'${fieldPath}' has a non-function validate`);
  }

  // If a key has a minimum and maximum value, it has to represent a numeric
  // field; otherwise it makes no sense.
  for (const key of ['min', 'max']) {
    if (field[key] !== undefined &&
        (typeof field[key] !== 'number' || Number.isFinite(field[key]) === false)
       )
    {
      fail(`'${fieldPath}' has a non-numeric '${key}'`);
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

  // If a field is an enumeration, its value has to be an an array that has some
  // actual values in it.
  if (field.type === 'enum') {
    if (Array.isArray(field.values) === false || field.values.length === 0) {
      fail(`'${fieldPath}' is an enum without values`);
    }

    // All of the values of an enum has to be strings.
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

  // When a field is an array, it needs to specify what kind of items it
  // contains.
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

      /* An item type is used without field options, so an enum has nowhere to
       * get its values from and would fail at the first value. */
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
    // Get cranky if a field type is not URL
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
    const low = field.allowZero === true ? 0 : 1;
    const min = field.min === undefined ? low : Math.max(field.min, low);
    const max = field.max === undefined ? 65535 : Math.min(field.max, 65535);

    if (min > max) {
      fail(`'${fieldPath}' has port bounds with no allowed value`);
    }
  }

  // The same environment variable or command line flag on two fields would
  // quietly give both fields the same value, which is never what was meant.
  if (field.env !== undefined) {
    if (envNames.has(field.env) === true) {
      fail(`the env name '${field.env}' is used by both '${envNames.get(field.env)}' and '${fieldPath}'`);
    }

    envNames.set(field.env, fieldPath);
  }

  if (field.arg !== undefined) {
    if (argNames.has(field.arg) === true) {
      fail(`the arg name '${field.arg}' is used by both '${argNames.get(field.arg)}' and '${fieldPath}'`);
    }

    if (shortNames.has(field.arg) === true) {
      fail(`the arg name '${field.arg}' conflicts with the short name of '${shortNames.get(field.arg)}'`);
    }

    argNames.set(field.arg, fieldPath);
  }

  if (field.short !== undefined) {
    if (shortNames.has(field.short) === true) {
      fail(`the short name '${field.short}' is used by both '${shortNames.get(field.short)}' and '${fieldPath}'`);
    }

    if (argNames.has(field.short) === true) {
      fail(`the short name '${field.short}' conflicts with the arg name of '${argNames.get(field.short)}'`);
    }

    shortNames.set(field.short, fieldPath);
  }

  return field;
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
  if (field.nullable === true) {
    return false;
  }

  if (field.required !== undefined) {
    return field.required === true;
  }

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
export function buildSchema(schema, types) {
  // The schema needs to be an object.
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

  // Helper that dfoes the bulk of the work. This will walk the schema, doing a
  // recursive descent on children. Assuming it does not throw, it updates the
  // values above as needed.
  const walk = (node, prefix) => {
    // Iterate over all of the entries in the the passed in node, handling them
    // as needed.
    const names = [];
    for (const [name, descriptor] of Object.entries(node)) {
      // Verify that this name is good, then make the field path out of it.
      checkName(fail, name, prefix);
      const fieldPath = prefix === '' ? name : `${prefix}.${name}`;

      // The descriptor has to point at an actual field, not a child or object
      // or etc.
      if (isPlainObject(descriptor) === false) {
        fail(`'${fieldPath}' must be a field (an object with a type) or a group of fields`);
      }

      // If this descriptor represents a field, then handle it.
      if (isFieldDescriptor(descriptor) === true) {
        // Pull the field values out now; this does the validation needed to
        // ensure that the schema entry is correct.
        const field = readField(fail, fieldPath, descriptor, types, envNames, argNames, shortNames);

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
