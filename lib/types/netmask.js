/******************************************************************************/


/* Turn 32 bits, written as ones and zeroes, into the dotted quad form. */
const quadFromBits = bits => [0, 8, 16, 24]
  .map(shift => Number.parseInt(bits.slice(shift, shift + 8), 2))
  .join('.');


/* Turn a prefix length into the dotted quad form of a netmask. */
const maskFromPrefix = prefix => quadFromBits('1'.repeat(prefix) + '0'.repeat(32 - prefix));


/* Every usable netmask as a dotted quad. coerce() returns one of these, so
 * validate() can check membership instead of parsing the mask again. */
const NETMASK_QUADS = new Set(
  Array.from({ length: 33 }, (_, prefix) => maskFromPrefix(prefix))
);


/* Read a netmask that is a dotted quad or a prefix length, and return the
 * dotted quad form, or null when it is not a usable mask. */
const readNetmask = value => {
  // A bare number is a prefix length when it is in range.
  if (typeof value === 'number') {
    return Number.isInteger(value) === true && value >= 0 && value <= 32
      ? maskFromPrefix(value)
      : null;
  }

  if (typeof value !== 'string') {
    return null;
  }

  const text = value.trim();
  const prefix = text.startsWith('/') === true ? text.slice(1) : text;

  // A prefix length is a small number; "24" and "/24" mean the same thing.
  if (/^\d{1,2}$/.test(prefix) === true) {
    return Number(prefix) <= 32 ? maskFromPrefix(Number(prefix)) : null;
  }

  const parts = text.split('.');
  if (parts.length !== 4 || parts.some(part => /^\d{1,3}$/.test(part) === false)) {
    return null;
  }

  const octets = parts.map(Number);
  if (octets.some(octet => octet > 255) === true) {
    return null;
  }

  // The bits have to be a run of ones and then a run of zeroes. A quad such as
  // 255.0.255.0 has every octet in range and is still not a netmask.
  const bits = octets.map(octet => octet.toString(2).padStart(8, '0')).join('');

  return /^1*0*$/.test(bits) === true ? quadFromBits(bits) : null;
};


/******************************************************************************/


/* A netmask, stored as a dotted quad.
 *
 * A prefix length such as 24 or /24 is accepted and turned into the dotted quad
 * form, so the rest of the program sees one shape. A mask whose bits are not a
 * run of ones and then zeroes is refused. */
export const netmaskType = {
  coerce(value) {
    // Keep invalid input unchanged so validation can report it.
    const mask = readNetmask(value);
    return mask === null ? value : mask;
  },

  validate(value) {
    // coerce() turns a usable mask into one of these values and leaves any
    // other input unchanged, so membership is the whole check.
    return NETMASK_QUADS.has(value) === true
      ? true
      : 'expected a netmask such as 255.255.255.0 or /24';
  },
};


/******************************************************************************/
