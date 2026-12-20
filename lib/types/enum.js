/******************************************************************************/


import { isStringInput, numberFromText } from './common.js';


/******************************************************************************/


/* This helper formats the allowed values of an enum for error messages. */
const renderValues = values => values.map(value => JSON.stringify(value)).join(', ');


/******************************************************************************/


/* One of a fixed set of option values.
 *
 * A numeric value from the environment is converted before the membership
 * check, because every environment value is a string and "2" should be able to
 * select the number 2. */
export const enumType = {
  coerce(value, { fromString, field }) {
    if (isStringInput(value, fromString) === false) {
      return value;
    }

    // A listed string value wins before any numeric conversion.
    if (field.values.includes(value) === true) {
      return value;
    }

    const number = numberFromText(value);
    return number !== undefined && field.values.includes(number) === true ? number : value;
  },

  validate(value, { field }) {
    return field.values.includes(value) === true
      ? true
      : `expected one of: ${renderValues(field.values)}`;
  },
};


/******************************************************************************/


/* Check the schema options for an enum field, and keep them off other
 * fields. */
export const checkEnumField = (field, { active, fail, fieldPath }) => {
  // Don't allow values in a place that is not an enum; that is someone that has
  // borked their schema.
  if (active === false) {
    if (field.values !== undefined) {
      fail(`'${fieldPath}' has values but is not an enum`);
    }

    return;
  }

  // An enum needs an array with at least one actual value in it.
  if (Array.isArray(field.values) === false || field.values.length === 0) {
    fail(`'${fieldPath}' is an enum without values`);
  }

  // Every value of an enum has to be a string or a number.
  for (const value of field.values) {
    if (typeof value !== 'string' && typeof value !== 'number') {
      fail(`'${fieldPath}' has an enum value that is not a string or a number`);
    }
  }
};


/******************************************************************************/
