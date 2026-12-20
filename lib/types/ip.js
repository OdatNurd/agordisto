/******************************************************************************/


import { isIP } from 'node:net';


/******************************************************************************/


/* An IPv4 or IPv6 address, taken as the text that the platform accepts. */
export const ipType = {
  coerce(value) {
    return typeof value === 'string' ? value.trim() : value;
  },

  validate(value) {
    return typeof value === 'string' && isIP(value) !== 0
      ? true
      : 'expected an IPv4 or IPv6 address';
  },
};


/******************************************************************************/
