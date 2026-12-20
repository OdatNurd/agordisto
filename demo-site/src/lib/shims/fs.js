/******************************************************************************/


const files = new Map();
const byBasename = new Map();


/******************************************************************************/


/* Return the last path part, accepting either slash style. */
function basename(name) {
  // Find the last slash of either style; the basename starts just after it.
  const slash = name.lastIndexOf('/');
  const backslash = name.lastIndexOf('\\');
  return name.slice(Math.max(slash, backslash) + 1);
}


/******************************************************************************/


/* Replace the virtual files used by the next load. */
export function setFiles(entries = {}) {
  // Start clean so files from an earlier demo load cannot leak into this one.
  files.clear();
  byBasename.clear();

  // Load each provided entry into the lookup maps.
  for (const [name, content] of Object.entries(entries)) {
    // Nullish entries are treated as absent from the virtual filesystem.
    if (content !== undefined && content !== null) {
      // Normalize entries to strings so lookups match the real fs API.
      const key = String(name);
      const value = String(content);
      files.set(key, value);
      const base = basename(key);

      if (byBasename.has(base) === false) {
        // Keep the first path with this basename as the fallback match.
        byBasename.set(base, value);
      }
    }
  }
}


/******************************************************************************/


/* Read a virtual file by full path, falling back to a file with the same base
 * name. */
export function readFileSync(filename) {
  // Try the exact path first, then a file with the same basename.
  const key = String(filename);
  if (files.has(key) === true) {
    return files.get(key);
  }

  const base = basename(key);
  if (byBasename.has(base) === true) {
    return byBasename.get(base);
  }

  // Match Node's ENOENT shape so callers can inspect code and errno.
  const error = new Error(`ENOENT: no such file or directory, open '${key}'`);
  error.code = 'ENOENT';
  error.errno = -2;
  error.syscall = 'open';
  error.path = key;

  throw error;
}


/******************************************************************************/


const fs = { readFileSync };

export default fs;


/******************************************************************************/
