import { extname as sharedExtname } from './extname.js';
import { browserProcess } from './process.js';


/******************************************************************************/


const BS = String.fromCharCode(92);
const TWO_BS = BS + BS;


/******************************************************************************/


/* Report whether a character is a Windows path separator. */
const isSepChar = char => char === '/' || char === BS;


/******************************************************************************/


/* Throw a TypeError when a path argument is not a string. */
function assertString(value, name) {
  if (typeof value !== 'string') {
    throw new TypeError(`The "${name}" argument must be of type string`);
  }
}


/******************************************************************************/


/* Replace forward slashes with backslashes in a Windows path. */
function toBackslashes(value) {
  return value.split('/').join(BS);
}


/******************************************************************************/


/* Return the index after a run of path separators. */
function skipSeparators(value, index) {
  let position = index;

  while (position < value.length && isSepChar(value[position]) === true) {
    position += 1;
  }

  return position;
}


/******************************************************************************/


/* Read one path segment and return it with the index where it ends. */
function readSegment(value, index) {
  let position = index;

  while (position < value.length && isSepChar(value[position]) === false) {
    position += 1;
  }

  return { segment: value.slice(index, position), next: position };
}


/******************************************************************************/


/* Report whether a Windows path is absolute, including drive, UNC and device
 * roots. */
export function isAbsolute(path) {
  assertString(path, 'path');
  if (path.length === 0) {
    return false;
  }

  const first = path[0];
  if (first === '/' || first === BS) {
    return true;
  }

  return path.length > 2 &&
    /[A-Za-z]/.test(first) === true &&
    path[1] === ':' &&
    isSepChar(path[2]) === true;
}


/******************************************************************************/


/* Split a Windows path into its root (with a trailing backslash) and the rest.
 *
 * Recognised roots:
 *   C:\                 drive
 *   C:                  drive-relative (driveOnly)
 *   \\server\share\     UNC share
 *   \\?\C:\  \\.\C:\    extended-length / device drive
 *   \\?\UNC\s\share\    extended-length UNC
 *   \                   rooted path with no drive
 */
function splitRoot(input) {
  const path = toBackslashes(input);

  // Handle extended-length/device roots first, then plain UNC, drive and root.
  if (path.length >= 4 && isSepChar(path[0]) === true && isSepChar(path[1]) === true &&
      (path[2] === '?' || path[2] === '.') && isSepChar(path[3]) === true) {
    const marker = path[2];
    let index = 4;

    // Check for an extended-length drive root.
    if (index + 2 < path.length && /[A-Za-z]/.test(path[index]) === true &&
        path[index + 1] === ':' && isSepChar(path[index + 2]) === true) {
      return {
        root: `${TWO_BS}${marker}${BS}${path.slice(index, index + 2)}${BS}`,
        rest: path.slice(index + 3),
      };
    }

    // Extended-length UNC roots carry a server and share.
    if (path.slice(index, index + 3).toLowerCase() === 'unc' &&
        index + 3 < path.length && isSepChar(path[index + 3]) === true) {
      index = skipSeparators(path, index + 3);
      const serverPart = readSegment(path, index);
      index = serverPart.next;

      if (index < path.length && isSepChar(path[index]) === true) {
        index = skipSeparators(path, index);
        const sharePart = readSegment(path, index);
        index = sharePart.next;

        if (serverPart.segment !== '' && sharePart.segment !== '') {
          if (index < path.length && isSepChar(path[index]) === true) {
            index += 1;
          }

          return {
            root: `${TWO_BS}${marker}${BS}UNC${BS}${serverPart.segment}${BS}${sharePart.segment}${BS}`,
            rest: path.slice(index),
          };
        }
      }
    }
  }

  // Plain UNC paths start with two separators and have a server/share pair.
  if (path.length >= 2 && isSepChar(path[0]) === true && isSepChar(path[1]) === true) {
    let index = 2;
    const serverPart = readSegment(path, index);
    index = serverPart.next;

    if (serverPart.segment === '') {
      return { root: TWO_BS, rest: path.slice(index) };
    }

    if (index >= path.length) {
      return { root: `${TWO_BS}${serverPart.segment}${BS}`, rest: '' };
    }

    if (isSepChar(path[index]) === true) {
      index = skipSeparators(path, index);
      const sharePart = readSegment(path, index);
      index = sharePart.next;

      if (sharePart.segment !== '') {
        if (index < path.length && isSepChar(path[index]) === true) {
          index += 1;
        }

        return {
          root: `${TWO_BS}${serverPart.segment}${BS}${sharePart.segment}${BS}`,
          rest: path.slice(index),
        };
      }
    }

    return { root: `${TWO_BS}${serverPart.segment}${BS}`, rest: path.slice(index) };
  }

  // Drive-relative roots keep C: and optional drive-absolute prefixes.
  if (path.length >= 2 && /[A-Za-z]/.test(path[0]) === true && path[1] === ':') {
    if (path.length >= 3 && isSepChar(path[2]) === true) {
      return { root: `${path[0]}:${BS}`, rest: path.slice(3) };
    }

    return { root: `${path[0]}:`, rest: path.slice(2), driveOnly: true };
  }

  // A single leading separator roots the path on the current drive.
  if (path.length >= 1 && isSepChar(path[0]) === true) {
    return { root: BS, rest: path.slice(1) };
  }

  // No root pattern matched, so the whole path is relative.
  return { root: '', rest: path };
}


/******************************************************************************/


/* Return the extension of a Windows path. */
export function extname(path) {
  assertString(path, 'path');
  return sharedExtname(path, isSepChar, true);
}


/******************************************************************************/


/* Port of Node's win32.parse. It keeps the separators as written (forward or
 * backward) and recognises drive, UNC and device roots. */
export function parse(path) {
  assertString(path, 'path');

  const ret = { root: '', dir: '', base: '', ext: '', name: '' };
  if (path.length === 0) {
    return ret;
  }

  const len = path.length;
  let rootEnd = 0;
  let code = path[0];

  if (len === 1) {
    if (isSepChar(code) === true) {
      ret.root = path;
      ret.dir = path;
      return ret;
    }

    ret.base = path;
    ret.name = path;
    return ret;
  }

  if (isSepChar(code) === true) {
    rootEnd = 1;

    // Two leading separators start a UNC root; walk server and share segments.
    if (isSepChar(path[1]) === true) {
      let j = 2;
      let last = j;

      while (j < len && isSepChar(path[j]) === false) {
        j += 1;
      }

      if (j < len && j !== last) {
        last = j;
        while (j < len && isSepChar(path[j]) === true) {
          j += 1;
        }

        if (j < len && j !== last) {
          last = j;
          while (j < len && isSepChar(path[j]) === false) {
            j += 1;
          }

          if (j === len) {
            // A UNC root with nothing after it.
            rootEnd = j;
          }
          else if (j !== last) {
            // A UNC root with leftovers.
            rootEnd = j + 1;
          }
        }
      }
    }
  }
  else if (/[A-Za-z]/.test(code) === true && path[1] === ':') {
    // A drive letter with a separator is absolute; a bare drive is
    // drive-relative.
    if (len <= 2) {
      ret.root = path;
      ret.dir = path;

      return ret;
    }

    rootEnd = 2;
    if (isSepChar(path[2]) === true) {
      if (len === 3) {
        ret.root = path;
        ret.dir = path;

        return ret;
      }
      rootEnd = 3;
    }
  }

  if (rootEnd > 0) {
    ret.root = path.slice(0, rootEnd);
  }

  let startDot = -1;
  let startPart = rootEnd;
  let end = -1;
  let matchedSlash = true;
  let preDotState = 0;

  // Scan backwards from the end for the final segment and its extension.
  for (let index = len - 1; index >= rootEnd; index -= 1) {
    const current = path[index];

    if (isSepChar(current) === true) {
      if (matchedSlash === false) {
        startPart = index + 1;
        break;
      }

      continue;
    }

    if (end === -1) {
      matchedSlash = false;
      end = index + 1;
    }

    if (current === '.') {
      if (startDot === -1) {
        startDot = index;
      }
      else if (preDotState !== 1) {
        preDotState = 1;
      }
    }
    else if (startDot !== -1) {
      preDotState = -1;
    }
  }

  // Dot-only names such as '.profile' have no extension.
  if (end !== -1) {
    if (startDot === -1 || preDotState === 0 ||
        (preDotState === 1 && startDot === end - 1 && startDot === startPart + 1)) {
      ret.base = path.slice(startPart, end);
      ret.name = ret.base;
    }
    else {
      ret.name = path.slice(startPart, startDot);
      ret.base = path.slice(startPart, end);
      ret.ext = path.slice(startDot, end);
    }
  }

  // Keep the directory as written, including its original separators.
  if (startPart > 0 && startPart !== rootEnd) {
    ret.dir = path.slice(0, startPart - 1);
  }
  else {
    ret.dir = ret.root;
  }

  return ret;
}


/******************************************************************************/


/* Normalize the tail of a win32 path. Absolute tails drop '..' at the root;
 * relative tails keep leading '..' segments. */
function normalizeTail(value, allowAboveRoot) {
  const segments = [];

  // Resolve segments in place, allowing leading '..' only for relative tails.
  for (const piece of toBackslashes(value).split(BS)) {
    if (piece === '' || piece === '.') {
      continue;
    }

    if (piece === '..') {
      // Pop the previous segment, or keep '..' when above-root is allowed.
      if (segments.length > 0 && segments[segments.length - 1] !== '..') {
        segments.pop();
      }
      else if (allowAboveRoot === true) {
        segments.push('..');
      }
    }
    else {
      segments.push(piece);
    }
  }

  return segments.join(BS);
}


/******************************************************************************/


/* Port of Node's win32.resolve. Relative paths resolve against the shared
 * browser process cwd, which is /app. */
export function resolve(...paths) {
  let resolvedDevice = '';
  let resolvedTail = '';
  let resolvedAbsolute = false;

  // Walk right to left and track the device, absolute flag and tail.
  for (let index = paths.length - 1; index >= -1; index -= 1) {
    let value;

    // Arguments come first; past the start, fall back to cwd or env root.
    if (index >= 0) {
      value = paths[index];
      assertString(value, `paths[${index}]`);
      if (value.length === 0) {
        continue;
      }
    }
    else if (resolvedDevice.length === 0) {
      value = browserProcess.cwd();
      if (paths.length === 0 ||
          (paths.length === 1 && (paths[0] === '' || paths[0] === '.') &&
           isSepChar(value[0]) === true)) {
        return value.split('/').join(BS);
      }
    }
    else {
      value = browserProcess.env[`=${resolvedDevice}`] || browserProcess.cwd();
      if (typeof value !== 'string' ||
          (value.slice(0, 2).toLowerCase() !== resolvedDevice.toLowerCase() && value[2] === BS)) {
        value = `${resolvedDevice}${BS}`;
      }
    }

    const len = value.length;
    let rootEnd = 0;
    let device = '';
    let isAbsolute = false;
    const first = value[0];

    if (len === 1) {
      if (isSepChar(first) === true) {
        rootEnd = 1;
        isAbsolute = true;
      }
    }
    else if (isSepChar(first) === true) {
      isAbsolute = true;

      if (isSepChar(value[1]) === true) {
        let cursor = 2;
        let last = cursor;

        while (cursor < len && isSepChar(value[cursor]) === false) {
          cursor += 1;
        }

        if (cursor < len && cursor !== last) {
          const firstPart = value.slice(last, cursor);
          last = cursor;

          while (cursor < len && isSepChar(value[cursor]) === true) {
            cursor += 1;
          }

          if (cursor < len && cursor !== last) {
            last = cursor;

            while (cursor < len && isSepChar(value[cursor]) === false) {
              cursor += 1;
            }

            if (cursor === len || cursor !== last) {
              if (firstPart !== '.' && firstPart !== '?') {
                device = `${TWO_BS}${firstPart}${BS}${value.slice(last, cursor)}`;
                rootEnd = cursor;
              }
              else {
                device = `${TWO_BS}${firstPart}`;
                rootEnd = 4;
              }
            }
          }
        }
      }
      else {
        rootEnd = 1;
      }
    }
    else if (/[A-Za-z]/.test(first) === true && value[1] === ':') {
      device = value.slice(0, 2);
      rootEnd = 2;

      if (len > 2 && isSepChar(value[2]) === true) {
        isAbsolute = true;
        rootEnd = 3;
      }
    }

    // Keep the first device; a later piece from another drive is ignored.
    if (device.length > 0) {
      if (resolvedDevice.length > 0) {
        if (device.toLowerCase() !== resolvedDevice.toLowerCase()) {
          continue;
        }
      }
      else {
        resolvedDevice = device;
      }
    }

    // Absolute pieces need only a device; relative pieces prepend to the tail.
    if (resolvedAbsolute === true) {
      if (resolvedDevice.length > 0) {
        break;
      }
    }
    else {
      resolvedTail = `${value.slice(rootEnd)}${BS}${resolvedTail}`;
      resolvedAbsolute = isAbsolute;
      if (isAbsolute === true && resolvedDevice.length > 0) {
        break;
      }
    }
  }

  // Normalize the collected tail and restore the device prefix.
  const tail = normalizeTail(resolvedTail, resolvedAbsolute === false);
  if (resolvedAbsolute === true) {
    return `${resolvedDevice}${BS}${tail}`;
  }

  const joined = `${resolvedDevice}${tail}`;
  return joined.length === 0 ? '.' : joined;
}


/******************************************************************************/


/* Normalize a Windows path, preserving its root and an optional trailing
 * separator. */
export function normalize(input) {
  assertString(input, 'path');
  if (input.length === 0) {
    return '.';
  }

  const parsed = splitRoot(input);
  const hasTrailingSeparator = isSepChar(input[input.length - 1]) === true;

  // Rootless paths normalize like relative tails, keeping leading '..'.
  if (parsed.root === '') {
    const tail = normalizeTail(parsed.rest, true);

    if (tail === '') {
      return hasTrailingSeparator === true ? `.${BS}` : '.';
    }

    return hasTrailingSeparator === true ? `${tail}${BS}` : tail;
  }

  // Drive-only paths keep their drive and add a dot when the tail is empty.
  if (parsed.driveOnly === true) {
    const tail = normalizeTail(parsed.rest, true);

    if (tail === '') {
      return `${parsed.root}.`;
    }

    return hasTrailingSeparator === true ? `${parsed.root}${tail}${BS}` : `${parsed.root}${tail}`;
  }

  // Rooted paths collapse above-root segments and keep a trailing slash on the
  // root portion.
  const tail = normalizeTail(parsed.rest, false);
  if (tail === '') {
    return parsed.root;
  }

  const root = parsed.root.endsWith(BS) === true ? parsed.root : `${parsed.root}${BS}`;
  return hasTrailingSeparator === true ? `${root}${tail}${BS}` : `${root}${tail}`;
}


/******************************************************************************/


/* Join Windows path parts and normalize the result. */
export function join(...paths) {
  const parts = [];

  // Validate each part and join non-empty pieces with backslashes.
  for (const value of paths) {
    assertString(value, 'paths');
    if (value.length > 0) {
      parts.push(value);
    }
  }

  return normalize(parts.length > 0 ? parts.join(BS) : '.');
}


/******************************************************************************/


const win32 = { normalize, isAbsolute, resolve, join, extname, parse };

export default win32;


/******************************************************************************/
