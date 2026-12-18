/******************************************************************************/


const files = new Map();
const byBasename = new Map();


/******************************************************************************/


/* Return the last path part, accepting either slash style. */
function basename(name) {
  const slash = name.lastIndexOf('/');
  const backslash = name.lastIndexOf('\\');
  return name.slice(Math.max(slash, backslash) + 1);
}


/******************************************************************************/


/* Replace the virtual files used by the next load. */
export function setFiles(entries = {}) {
  files.clear();
  byBasename.clear();

  for (const [name, content] of Object.entries(entries)) {
    if (content !== undefined && content !== null) {
      const key = String(name);
      const value = String(content);
      files.set(key, value);
      const base = basename(key);

      if (byBasename.has(base) === false) {
        byBasename.set(base, value);
      }
    }
  }
}


/******************************************************************************/


/* Read a virtual file by full path, falling back to a file with the same base
 * name. */
export function readFileSync(filename) {
  const key = String(filename);
  if (files.has(key) === true) {
    return files.get(key);
  }

  const base = basename(key);
  if (byBasename.has(base) === true) {
    return byBasename.get(base);
  }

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
