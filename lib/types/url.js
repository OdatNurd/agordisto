/******************************************************************************/


/* The form that URL.protocol uses: a lowercase scheme followed by a colon, such
 * as 'https:'. A value is compared with URL.protocol as it is, so every entry
 * has to be in exactly this form. */
const URL_PROTOCOL = /^[a-z][a-z0-9+.-]*:$/;


/* Parse text as a URL, or return the fallback when it is not one. */
const tryUrl = (text, fallback) => {
  try {
    return new URL(text);
  } catch {
    return fallback;
  }
};


/******************************************************************************/


/* A native URL instance.
 *
 * A string is accepted from any layer, because a URL is a structured value that
 * has a single obvious string form; an existing URL instance is cloned so that
 * the configuration cannot be changed by mutating the object that was given to
 * it. */
export const urlType = {
  coerce(value) {
    // Text and object forms are parsed into a URL when possible.
    if (typeof value === 'string') {
      return tryUrl(value, value);
    }

    // Clone an existing URL so later mutation cannot change the config.
    if (value instanceof URL) {
      return new URL(value.href);
    }

    if (value !== null && typeof value === 'object' && typeof value.href === 'string') {
      return tryUrl(value.href, value);
    }

    // Leave other values for validation.
    return value;
  },

  validate(value, { field }) {
    if ((value instanceof URL) === false) {
      return 'expected a URL';
    }

    if (field.protocols !== undefined && field.protocols.includes(value.protocol) === false) {
      return `the protocol ${JSON.stringify(value.protocol)} is not allowed (expected one of: ${field.protocols.join(', ')})`;
    }

    return true;
  },
};


/******************************************************************************/


/* Check the schema options for a url field, and keep them off other fields. */
export const checkUrlField = (field, { active, fail, fieldPath }) => {
  if (field.protocols === undefined) {
    return;
  }

  // Get cranky if the field type is not 'url'.
  if (active === false) {
    fail(`'${fieldPath}' has protocols but is not a url`);
    return;
  }

  // The list of protocols has to be a non-empty array.
  if (Array.isArray(field.protocols) === false || field.protocols.length === 0) {
    fail(`'${fieldPath}' has invalid protocols`);
  }

  // Every protocol has to have the form that URL.protocol uses, and a name may
  // appear only once. Check this here so that a typo fails when the config is
  // defined, not on the first load.
  const seen = new Set();
  for (const protocol of field.protocols) {
    if (typeof protocol !== 'string' || URL_PROTOCOL.test(protocol) === false) {
      fail(
        `'${fieldPath}' has an invalid protocol '${String(protocol)}' ` +
        "(expected a lowercase scheme followed by a colon, such as 'https:')"
      );
    }

    if (seen.has(protocol) === true) {
      fail(`'${fieldPath}' has a duplicate protocol '${protocol}'`);
    }

    seen.add(protocol);
  }
};


/******************************************************************************/
