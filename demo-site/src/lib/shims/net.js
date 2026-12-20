/******************************************************************************/


/* Report whether a string is a valid IPv4 address without leading zeroes. */
function isIPv4(value) {
  // An IPv4 address must have four dot-separated decimal octets.
  if (value.length === 0) {
    return false;
  }

  const parts = value.split('.');
  if (parts.length !== 4) {
    return false;
  }

  // Check each octet for the exact decimal form and range.
  for (const part of parts) {
    // Reject leading zeroes and numbers above 255.
    if (/^(?:0|[1-9][0-9]{0,2})$/.test(part) === false) {
      return false;
    }
    if (Number(part) > 255) {
      return false;
    }
  }

  return true;
}


/******************************************************************************/


/* Report whether a string is a one to four digit hexadecimal group. */
function isHexGroup(part) {
  return /^[0-9A-Fa-f]{1,4}$/.test(part);
}


/******************************************************************************/


/* Report whether a string is a valid IPv6 address, with an optional scope
 * zone. */
function isIPv6(value) {
  let address = value;
  // Peel off an optional scope zone before checking the address itself.
  const zoneStart = address.indexOf('%');

  if (zoneStart !== -1) {
    const zone = address.slice(zoneStart + 1);

    if (zone.length === 0 || /[\s%]/.test(zone) === true) {
      return false;
    }

    address = address.slice(0, zoneStart);
  }

  // An address with only a zone is not valid.
  if (address.length === 0) {
    return false;
  }

  // Only one '::' compression marker can appear in the address.
  const doubleColon = address.indexOf('::');
  if (doubleColon !== -1 && address.indexOf('::', doubleColon + 2) !== -1) {
    return false;
  }

  // A single leading or trailing colon is never valid; only '::' may be bare.
  if (address[0] === ':' && address.startsWith('::') === false) {
    return false;
  }

  if (address.endsWith(':') && address.endsWith('::') === false) {
    return false;
  }

  // Count the 16-bit groups on one side of an IPv6 address. An IPv4 tail is
  // allowed there when allowIPv4 is true.
  const readParts = (text, allowIPv4) => {
    // An empty side of '::' has no groups to count.
    if (text === '') {
      return [];
    }

    // Count groups on this side, with an optional IPv4 tail on the right.
    const parts = text.split(':');
    let groups = 0;

    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];
      const last = index === parts.length - 1;

      if (part.includes('.') === true) {
        // An IPv4 tail counts as two groups and has to be the final part.
        if (allowIPv4 === false || last === false || isIPv4(part) === false) {
          return null;
        }
        groups += 2;
      }
      else if (isHexGroup(part) === false) {
        // Any other part has to be a valid hexadecimal group.
        return null;
      }
      else {
        // A valid hex group counts as one 16-bit group.
        groups += 1;
      }
    }

    return groups;
  };

  // Without a compression marker, all eight groups must be present.
  if (doubleColon === -1) {
    return readParts(address, true) === 8;
  }

  const headGroups = readParts(address.slice(0, doubleColon), false);
  const tailGroups = readParts(address.slice(doubleColon + 2), true);

  // Reject malformed halves before checking that the marker omits a group.
  if (headGroups === null || tailGroups === null) {
    return false;
  }

  // '::' has to stand for at least one omitted group.
  return headGroups + tailGroups < 8;
}


/******************************************************************************/


/* Return 4 or 6 for an IP address family, and 0 for anything else. */
export function isIP(value) {
  // Non-string inputs are not IP addresses, so report the unknown family.
  if (typeof value !== 'string') {
    return 0;
  }

  // Try IPv4 first, then IPv6, and report 0 when neither matches.
  if (isIPv4(value) === true) {
    return 4;
  }

  if (isIPv6(value) === true) {
    return 6;
  }

  return 0;
}


/******************************************************************************/


const net = { isIP };

export default net;


/******************************************************************************/
