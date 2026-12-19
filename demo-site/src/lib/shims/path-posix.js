import { extname as sharedExtname } from './extname.js';
import { browserProcess } from './process.js';


/******************************************************************************/


const SLASH = 47;
const DOT = 46;


/******************************************************************************/


/* Throw a TypeError when a path argument is not a string. */
function assertString(value, name) {
  if (typeof value !== 'string') {
    throw new TypeError(`The "${name}" argument must be of type string`);
  }
}


/******************************************************************************/


/* Normalize a slash-separated path for the posix shim, keeping above-root
 * parts only when allowed. */
function normalizePosix(input, allowAboveRoot) {
  const absolute = input.startsWith('/');
  const output = [];

  // Walk each segment, dropping empty and current-directory entries.
  for (const part of input.split('/')) {
    if (part === '' || part === '.') {
      continue;
    }

    if (part === '..') {
      // Pop a previous segment, or keep '..' when above-root parts are allowed.
      if (output.length > 0 && output[output.length - 1] !== '..') {
        output.pop();
      }
      else if (allowAboveRoot === true && absolute === false) {
        output.push('..');
      }
    }
    else {
      output.push(part);
    }
  }

  // Rebuild the path string and restore the leading slash when absolute.
  const body = output.join('/');
  if (absolute === true) {
    return `/${body}`;
  }

  return body;
}


/******************************************************************************/


/* Normalize a posix path, preserving a trailing slash and returning a dot for
 * an empty result. */
export function normalize(path) {
  assertString(path, 'path');
  if (path.length === 0) {
    return '.';
  }

  const trailingSlash = path.endsWith('/');
  let normalized = normalizePosix(path, true);

  // Empty results and trailing slashes follow the platform conventions.
  if (normalized.length === 0) {
    normalized = path.startsWith('/') === true ? '/' : '.';
  }
  else if (trailingSlash === true && normalized !== '/' && normalized !== '.' && normalized.endsWith('/') === false) {
    // Preserve one trailing slash, except for root and dot.
    normalized += '/';
  }

  return normalized;
}


/******************************************************************************/


/* Report whether a posix path starts with a slash. */
export function isAbsolute(path) {
  assertString(path, 'path');
  return path.length > 0 && path.startsWith('/');
}


/******************************************************************************/


/* Resolve posix path parts from right to left against the demo working
 * directory. */
export function resolve(...paths) {
  let resolvedPath = '';
  let resolvedAbsolute = false;

  // Walk right to left so the first absolute piece anchors the result.
  for (let index = paths.length - 1; index >= -1 && resolvedAbsolute === false; index -= 1) {
    // Fall back to the shared browser cwd when the walk runs past arguments.
    const value = index >= 0 ? paths[index] : browserProcess.cwd();

    assertString(value, index >= 0 ? 'paths' : 'cwd');

    if (value.length === 0) {
      continue;
    }

    resolvedPath = resolvedPath.length === 0 ? value : `${value}/${resolvedPath}`;
    resolvedAbsolute = value.startsWith('/');
  }

  // Normalize the combined path, keeping leading '..' only when relative.
  const output = normalizePosix(resolvedPath, resolvedAbsolute === false);
  if (resolvedAbsolute === true) {
    return output.length > 0 ? output : '/';
  }

  return output.length > 0 ? output : '.';
}


/******************************************************************************/


/* Join posix path parts and normalize the result. */
export function join(...paths) {
  let joined = '';

  // Validate each part and stitch non-empty pieces together with slashes.
  for (const value of paths) {
    assertString(value, 'paths');

    if (value.length > 0) {
      joined = joined.length === 0 ? value : `${joined}/${value}`;
    }
  }

  return normalize(joined.length > 0 ? joined : '.');
}


/******************************************************************************/


/* Return the extension of a posix path. */
export function extname(path) {
  assertString(path, 'path');
  return sharedExtname(path, char => char === '/');
}


/******************************************************************************/


/* Split a posix path into root, directory, base, extension and name. */
export function parse(path) {
  assertString(path, 'path');
  if (path.length === 0) {
    return { root: '', dir: '', base: '', ext: '', name: '' };
  }

  const absolute = path.charCodeAt(0) === SLASH;
  const root = absolute === true ? '/' : '';
  const start = absolute === true ? 1 : 0;

  let startDot = -1;
  let startPart = 0;
  let end = -1;
  let matchedSlash = true;
  let preDotState = 0;

  // Scan backwards so the final part and dot state fall out of one pass.
  for (let index = path.length - 1; index >= start; index -= 1) {
    const code = path.charCodeAt(index);
    if (code === SLASH) {
      // The first separator after a base name marks where that part starts.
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

    if (code === DOT) {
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

  const baseStart = startPart === 0 && absolute === true ? 1 : startPart;
  let base = '';
  let ext = '';
  let name = '';

  // Dot-only names such as '.profile' have no extension; any other final dot
  // separates the extension from the name.
  if (end !== -1) {
    if (startDot === -1 || preDotState === 0 ||
        (preDotState === 1 && startDot === end - 1 && startDot === baseStart + 1)) {
      base = path.slice(baseStart, end);
      name = base;
    }
    else {
      name = path.slice(baseStart, startDot);
      base = path.slice(baseStart, end);
      ext = path.slice(startDot, end);
    }
  }

  // The directory is the text before the last separator; use the root when
  // there is no other directory text.
  let dir;
  if (startPart > 0) {
    dir = path.slice(0, startPart - 1);
  }
  else if (absolute === true) {
    dir = '/';
  }
  else {
    dir = '';
  }

  return { root, dir, base, ext, name };
}


/******************************************************************************/


const posix = { normalize, isAbsolute, resolve, join, extname, parse };

export default posix;


/******************************************************************************/
