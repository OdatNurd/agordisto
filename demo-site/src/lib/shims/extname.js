/******************************************************************************/


/* Return the extension of a path, including the leading dot, or an empty string
 * when the path has none.
 *
 * A Windows drive prefix is skipped when the caller passes hasDriveLetter. */
export function extname(path, isSeparator, hasDriveLetter = false) {
  // Track the last segment, its final dot and whether it looks like a dotfile.
  let start = 0;
  let startPart = 0;
  let startDot = -1;
  let end = -1;
  let matchedSlash = true;
  let preDotState = 0;

  // Skip a drive letter prefix so it cannot pollute the basename state.
  if (hasDriveLetter === true &&
      path.length >= 2 &&
      path[1] === ':' &&
      /[A-Za-z]/.test(path[0]) === true) {
    start = 2;
    startPart = 2;
  }

  // Scan backward to capture the last path segment and its dot state.
  for (let index = path.length - 1; index >= start; index -= 1) {
    const char = path[index];
    if (isSeparator(char) === true) {
      if (matchedSlash === false) {
        // Stop at the boundary of the last path segment.
        startPart = index + 1;
        break;
      }
      continue;
    }

    // Record the end of the last segment on the first non-separator.
    if (end === -1) {
      matchedSlash = false;
      end = index + 1;
    }

    if (char === '.') {
      // Track whether the final dot starts a dotfile or follows another dot.
      if (startDot === -1) {
        startDot = index;
      }
      else if (preDotState !== 1) {
        preDotState = 1;
      }
    }
    else if (startDot !== -1) {
      // A non-dot character after a dot means it is not a dotfile prefix.
      preDotState = -1;
    }
  }

  // No usable dot or segment means there is no extension to return.
  if (startDot === -1 || end === -1 || preDotState === 0 ||
      (preDotState === 1 && startDot === end - 1 && startDot === startPart + 1)) {
    return '';
  }

  // The extension runs from the final dot to the end of the last segment.
  return path.slice(startDot, end);
}


/******************************************************************************/
