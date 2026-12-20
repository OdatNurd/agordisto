/******************************************************************************/


import { isStringInput } from './common.js';


/******************************************************************************/


/* A boolean. Strings from the environment or the command line accept the forms
 * that people actually type; a value from a file has to be a real boolean so
 * that "true" in a file is caught for the nonsense it is. */
export const booleanType = {
  coerce(value, { fromString }) {
    if (isStringInput(value, fromString) === false) {
      return value;
    }

    // Text layers accept the common true and false spellings.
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
};


/******************************************************************************/
