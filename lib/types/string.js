/******************************************************************************/


import { checkBounds } from './common.js';


/******************************************************************************/


/* A string, optionally with a length range. */
export const stringType = {
  bounds: true,

  validate(value, { field }) {
    if (typeof value !== 'string') {
      return 'expected a string';
    }

    return checkBounds(value.length, field, 'characters', { count: true });
  },
};


/******************************************************************************/
