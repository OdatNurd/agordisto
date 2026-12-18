/******************************************************************************/


/* Report whether a string is a valid IPv4 address without leading zeroes. */
function isIPv4(value) {
  if (value.length === 0) {
    return false;
  }

  const parts = value.split('.');
  if (parts.length !== 4) {
    return false;
  }

  for (const part of parts) {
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
  const zoneStart = address.indexOf('%');

  if (zoneStart !== -1) {
    const zone = address.slice(zoneStart + 1);

    if (zone.length === 0 || /[\s%]/.test(zone) === true) {
      return false;
    }

    address = address.slice(0, zoneStart);
  }

  if (address.length === 0) {
    return false;
  }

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

  /* Count the 16-bit groups in one side of an IPv6 address, accepting an IPv4
   * tail when allowed. */
  const readParts = (text, allowIPv4) => {
    if (text === '') {
      return [];
    }

    const parts = text.split(':');
    let groups = 0;

    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];
      const last = index === parts.length - 1;

      if (part.includes('.') === true) {
        if (allowIPv4 === false || last === false || isIPv4(part) === false) {
          return null;
        }
        groups += 2;
      }
      else if (isHexGroup(part) === false) {
        return null;
      }
      else {
        groups += 1;
      }
    }

    return groups;
  };

  if (doubleColon === -1) {
    return readParts(address, true) === 8;
  }

  const head = address.slice(0, doubleColon);
  const tail = address.slice(doubleColon + 2);
  const headGroups = readParts(head, false);
  const tailGroups = readParts(tail, true);

  if (headGroups === null || tailGroups === null) {
    return false;
  }

  // '::' has to stand for at least one omitted group.
  return headGroups + tailGroups < 8;
}


/******************************************************************************/


/* Return 4 or 6 for an IP address family, and 0 for anything else. */
export function isIP(value) {
  if (typeof value !== 'string') {
    return 0;
  }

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
