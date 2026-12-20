/******************************************************************************/


import { checkBounds, coerceNumber } from './common.js';


/******************************************************************************/


/* Get the usable range of a port field, narrowed by min/max and allowZero. */
export const portBounds = field => {
  // Zero is allowed only when the field opts in; otherwise ports start at 1.
  const low = field.allowZero === true ? 0 : 1;

  return {
    min: field.min === undefined ? low : Math.max(field.min, low),
    max: field.max === undefined ? 65535 : Math.min(field.max, 65535),
  };
};


/******************************************************************************/


/* An integer that is a usable TCP/IP port.
 *
 * Zero is only allowed when the field says so, because a server that binds to
 * zero gets an ephemeral port and that is a deliberate choice rather than a
 * default. */
export const portType = {
  bounds: true,
  coerce: coerceNumber,

  validate(value, { field }) {
    if (Number.isInteger(value) === false) {
      return 'expected a port number';
    }

    return checkBounds(value, portBounds(field), 'a port number');
  },
};


/******************************************************************************/


/* Check the schema options for a port field, and keep them off other fields. */
export const checkPortField = (field, { active, fail, fieldPath }) => {
  // allowZero is a specific value that allows a port designation to be 0 in the
  // config (indicating that the underlying code using the config will allow an
  // automatically bound port); this can only be done on port fields.
  if (field.allowZero !== undefined && active === false) {
    fail(`'${fieldPath}' has allowZero but is not a port`);
  }

  if (active === false) {
    return;
  }

  // A port is clamped to 1..65535 (or 0..65535), so bounds that leave no usable
  // value would reject every input forever.
  const { min, max } = portBounds(field);

  if (min > max) {
    fail(`'${fieldPath}' has port bounds with no allowed value`);
  }
};


/******************************************************************************/
