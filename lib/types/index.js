/******************************************************************************/


import { createRegistry } from '../registry.js';
import { checkBoolean, checkFunction, checkString, isPlainObject } from '../util.js';
import { anyType } from './any.js';
import { arrayType, checkArrayField } from './array.js';
import { booleanType } from './boolean.js';
import { cidrType } from './cidr.js';
import { durationType } from './duration.js';
import { emailType } from './email.js';
import { enumType, checkEnumField } from './enum.js';
import { integerType } from './integer.js';
import { ipType } from './ip.js';
import { netmaskType } from './netmask.js';
import { numberType } from './number.js';
import { portType, checkPortField } from './port.js';
import { stringType } from './string.js';
import { urlType, checkUrlField } from './url.js';


/******************************************************************************/


/* The list of built in types that are available without requiring any user
 * registration. Each entry pairs the type name with its module definition.
 *
 * Each type definition is called with a context that carries the originating
 * layer, the field descriptor and the type registry, so an array can find its
 * item type. */
const BUILTIN_TYPES = [
  ['string', stringType],
  ['boolean', booleanType],
  ['number', numberType],
  ['integer', integerType],
  ['port', portType],
  ['duration', durationType],
  ['ip', ipType],
  ['netmask', netmaskType],
  ['cidr', cidrType],
  ['email', emailType],
  ['url', urlType],
  ['enum', enumType],
  ['array', arrayType],
  ['*', anyType],
];


/* The type-specific field schema checks, in the order that they run. Each check
 * validates its own type's options and refuses them on another type. */
const FIELD_CHECKS = [
  ['enum', checkEnumField],
  ['array', checkArrayField],
  ['url', checkUrlField],
  ['port', checkPortField],
];


/******************************************************************************/


/* A small helper that checks to see that a name can be used as a type name. */
const checkTypeName = name => {
  checkString(name, 'a type name');

  if (/\s/.test(name) === true) {
    throw new TypeError(`the type name '${name}' must not contain whitespace`);
  }

  return name;
};


/* A helper that normalizes a type option by filling in the optional parts of a
 * definition that are missing, and checking the rest for validity. */
const normalizeType = (name, definition) => {
  // The definition must be a plain object before its members are inspected.
  if (isPlainObject(definition) === false) {
    throw new TypeError(`the '${name}' type requires a definition object`);
  }

  const { bounds, coerce, validate } = definition;

  // Check optional members for the right types.
  if (bounds !== undefined) {
    checkBoolean(bounds, `the bounds member of the '${name}' type`);
  }

  if (coerce !== undefined) {
    checkFunction(coerce, `the coerce member of the '${name}' type`);
  }

  if (validate !== undefined) {
    checkFunction(validate, `the validate member of the '${name}' type`);
  }

  // Fill in no-op defaults so callers can invoke both members directly.
  return {
    bounds: bounds === true,
    coerce: coerce ?? (value => value),
    validate: validate ?? (() => true),
  };
};


/******************************************************************************/


/* The registry of types that every config instance starts with. The built in
 * types are registered before any config is created, so a schema can use them
 * directly. */
const typeRegistry = createRegistry({
  normalize: checkTypeName,
  prepare: normalizeType,
  localError: 'types must be an object',
  duplicateError: name => `the '${name}' type is already registered`,
  unknownError: name => `unknown configuration type '${name}'`,
});

// Register every built-in type once when the module loads.
for (const [name, definition] of BUILTIN_TYPES) {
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


/* Check the field options that belong to a type. The schema calls this once for
 * every field, with the error helper, field path and type registry view that
 * the checks need. */
export function checkFieldOptions(field, context) {
  for (const [name, check] of FIELD_CHECKS) {
    check(field, { ...context, active: field.type === name });
  }
}


/******************************************************************************/
