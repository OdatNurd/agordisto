/******************************************************************************/


import { checkBounds, coerceNumber } from './common.js';


/******************************************************************************/


/* A whole number. A string such as "3000.5" fails rather than being blasted
 * by parseInt(), because that is almost certainly not what the author meant. */
export const integerType = {
  bounds: true,
  coerce: coerceNumber,

  validate(value, { field }) {
    if (Number.isInteger(value) === false) {
      return 'expected an integer';
    }

    return checkBounds(value, field, 'an integer');
  },
};


/******************************************************************************/
