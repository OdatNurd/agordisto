/******************************************************************************/


/* The following describes the type module.
 *
 * Each built-in type has one file in this folder and exports one definition
 * object, such as stringType or urlType. lib/types/index.js registers those
 * objects by name in BUILTIN_TYPES. The registerType() function accepts the
 * same shape from callers, so the rules here apply to both. The definition is a
 * plain object with optional members:
 *
 *   export const thingType = {
 *     bounds: true, coerce(value, { fromString, field, types }) { ... },
 *     validate(value, { field, types }) { ... },
 *   };
 *
 * bounds
 *   A boolean, false by default. Set it to true when the type reads min and
 *   max; schema.js refuses bounds on any type that has not opted in. The type
 *   then checks the limits itself, usually with checkBounds() from this file.
 *
 * coerce(value, context)
 *   Turns the raw value from a layer into the runtime form that validate()
 *   sees. It runs for every layer, not just environment and command line
 *   values. If it is left out, the value passes through unchanged.
 *
 *   context has three members:
 *     fromString: true only for text that came from the environment or the
 *                 command line (and for items of a text list), so a type can
 *                 accept friendly spellings there without relaxing files.
 *     field: the field descriptor, for type options such as values or
 *                 separator. An array passes an empty object for its items.
 *     types: the type registry view, with has(name) and get(name), so an
 *                 array can look up the type of its items.
 *
 *   Invalid input should normally come back unchanged so validate() can report
 *   the original value. Throwing is allowed and is reported as a failure; throw
 *   an error with a value property to name the exact value.
 *
 * validate(value, context)
 *   Returns true when the value is good, or a message that says what is wrong.
 *   Throwing is also a failure and the message is used. If it is left out, a
 *   type with no check accepts everything. context has field and types as
 *   above. Both functions are synchronous.
 *
 * normalizeType() in lib/types/index.js checks the members and fills in the
 * defaults, so a definition never has to supply all of them.
 *
 * If a type owns extra field options, such as enum values or array items, the
 * module also exports a function:
 *     check<Name>Field(field, { active, fail, fieldPath, * types })
 *
 * and lib/types/index.js lists it in FIELD_CHECKS. With active true it
 * validates the options for its own type; with active false it calls fail()
 * when another type has used one of them. Add the option to FIELD_PROPERTIES in
 * lib/schema.js as well, or the schema will call it an unknown property and
 * describe() will not copy it.
 *
 * The helpers in this file do the boring parts: checkBounds() formats and
 * checks min and max, isStringInput() identifies text layer input,
 * numberFromText() reads a number from text and coerceNumber() is the common
 * coerce() for numeric types. */


/******************************************************************************/


/* Describe a value that failed a lower or upper bound.
 *
 * By default a field with both limits shows them as a closed range. A count
 * puts the noun after its limit, as in "at least 2 characters". A unit goes
 * after the number and names one side, as in "at least 5000 milliseconds". */
const boundsMessage = (noun, min, max, side, style = {}) => {
  const { count = false, unit = '' } = style;
  const limit = side === 'min' ? min : max;
  const phrase = side === 'min' ? 'at least' : 'at most';

  // A count keeps its noun after the limit.
  if (count === true) {
    return `expected ${phrase} ${limit} ${noun}`;
  }

  // Both limits read as one closed range when no unit is given.
  if (unit === '' && min !== undefined && max !== undefined) {
    return `expected ${noun} between ${min} and ${max}`;
  }

  const suffix = unit === '' ? '' : ` ${unit}`;
  return `expected ${noun} of ${phrase} ${limit}${suffix}`;
};


/* Check a value against a field's bounds and return true or a message. */
export const checkBounds = (value, field, noun, style = {}) => {
  if (field.min !== undefined && value < field.min) {
    return boundsMessage(noun, field.min, field.max, 'min', style);
  }

  if (field.max !== undefined && value > field.max) {
    return boundsMessage(noun, field.min, field.max, 'max', style);
  }

  return true;
};


/******************************************************************************/


/* True when a value comes from a text layer as a string. */
export const isStringInput = (value, fromString) =>
  fromString === true && typeof value === 'string';


/* Turn text into a number, or undefined when the text is empty. A value that
 * has no numeric form becomes NaN, so the caller decides what to accept. */
export const numberFromText = text => {
  const trimmed = text.trim();
  return trimmed === '' ? undefined : Number(trimmed);
};


/* This helper converts a value from a string layer into a number.
 *
 * An empty string or a value that is not a finite number is left alone, so the
 * type check reports the original text rather than silently turning it into
 * zero or NaN. */
export const coerceNumber = (value, { fromString }) => {
  // Only text layers can be parsed as numbers.
  if (isStringInput(value, fromString) === false) {
    return value;
  }

  // Empty or non-finite text stays as it is for validation to report.
  const number = numberFromText(value);
  return number !== undefined && Number.isFinite(number) === true ? number : value;
};


/******************************************************************************/
