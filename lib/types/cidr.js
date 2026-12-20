/******************************************************************************/


import { isIP } from 'node:net';

import { isPlainObject } from '../util.js';


/******************************************************************************/


/* A network in the one text form that is in common use: an address, a slash,
 * and a prefix length. */
const CIDR_TEXT = /^(.+)\/(\d{1,3})$/;
const CIDR_MESSAGE = 'expected a network such as 172.16.1.0/24';


/******************************************************************************/


/* A network: an address and a prefix length, stored as { address, prefix }.
 *
 * "172.16.1.0/24" is the form that people write, and the object form is what a
 * JSON file can hold. The address does not have to be the network address, so
 * "10.0.0.5/24" is a host address with a useful prefix. The prefix limit
 * follows the address family: 32 for IPv4 and 128 for IPv6. */
export const cidrType = {
  coerce(value) {
    // Only text can be split into an address and prefix.
    if (typeof value !== 'string') {
      return value;
    }

    const match = CIDR_TEXT.exec(value.trim());

    if (match === null) {
      return value;
    }

    return { address: match[1], prefix: Number(match[2]) };
  },
  validate(value) {
    // Accept only an object with a string address that is an IP address.
    if (isPlainObject(value) === false || typeof value.address !== 'string') {
      return CIDR_MESSAGE;
    }

    const family = isIP(value.address);

    if (family === 0) {
      return CIDR_MESSAGE;
    }

    // The address family sets the largest valid prefix length.
    const max = family === 4 ? 32 : 128;

    if (Number.isInteger(value.prefix) === false ||
        value.prefix < 0 ||
        value.prefix > max
       )
    {
      return `expected a prefix length from 0 to ${max}`;
    }

    return true;
  },
};


/******************************************************************************/
