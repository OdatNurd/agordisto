/******************************************************************************/


import { checkBounds, coerceNumber } from './common.js';


/******************************************************************************/


/* Any finite number. */
export const numberType = {
  bounds: true,
  coerce: coerceNumber,

  validate(value, { field }) {
    if (Number.isFinite(value) === false) {
      return 'expected a finite number';
    }

    return checkBounds(value, field, 'a number');
  },
};


/******************************************************************************/
