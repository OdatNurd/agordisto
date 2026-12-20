/******************************************************************************/


import { isPlainObject } from '../util.js';


/******************************************************************************/


/* Read either form of an email value: a bare address, or a name with the
 * address in angle brackets. */
const readEmail = text => {
  const trimmed = text.trim();

  // Split a display name from the address only when angle brackets exist.
  const match = /^(.*?)\s*<([^<>]*)>$/.exec(trimmed);

  if (match === null) {
    return { address: trimmed, name: null };
  }

  let name = match[1].trim();

  // A quoted name is what a comma or a comment in the name needs. The quotes
  // are part of the syntax, not part of the name.
  if (name.length >= 2 &&
      ((name.startsWith('"') === true && name.endsWith('"') === true) ||
       (name.startsWith("'") === true && name.endsWith("'") === true))
     )
  {
    name = name.slice(1, -1).trim();
  }

  return { address: match[2].trim(), name: name === '' ? null : name };
};


/* A practical check for an address: one @, no spaces, a dot in the domain, and
 * no part that starts or ends with a dot, so "a@b..c" and "a@b.c." fail. This
 * is not the RFC grammar, and it is not meant to be. */
const EMAIL_ADDRESS = /^[^\s@<>.]+(\.[^\s@<>.]+)*@[^\s@<>.]+(\.[^\s@<>.]+)+$/;


/******************************************************************************/


/* An email address, stored as { address, name }.
 *
 * The name is null when the value is a bare address. The forms are
 * "user@example.com" and "Name <user@example.com>". */
export const emailType = {
  coerce(value) {
    return typeof value === 'string' ? readEmail(value) : value;
  },

  validate(value) {
    // Require a plain object with a valid address string.
    if (isPlainObject(value) === false ||
        typeof value.address !== 'string' || EMAIL_ADDRESS.test(value.address) === false
       )
    {
      return 'expected an email address, or a name with the address in angle brackets';
    }

    // The optional display name must be non-empty text or null.
    if (value.name !== null && (typeof value.name !== 'string' || value.name === '')) {
      return 'expected a name or null';
    }

    return true;
  },
};


/******************************************************************************/
