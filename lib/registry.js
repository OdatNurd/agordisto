/******************************************************************************/


import { isPlainObject } from './util.js';


/******************************************************************************/


/* Create the machinery that a named registry needs: a global map that the
 * register function writes to, and the view of that map which one config
 * instance uses.
 *
 * Only the parts that differ are supplied by the caller: how a name is
 * normalized, how one definition is checked, and the messages that name the
 * kind of entry and its problems. The storage, the duplicate check and the
 * per-instance copy live here so that the type and parser registries cannot
 * drift apart. */
export function createRegistry(options) {
  const {
    normalize,
    prepare,
    localError,
    duplicateError,
    unknownError,
  } = options;

  // The entries that every config instance starts with.
  const global = new Map();

  return {
    /* Add one entry to the global registry. A duplicate is refused, because
     * quietly replacing a global entry would change the meaning of every
     * configuration in the process. */
    register(name, definition) {
      const key = normalize(name);
      const entry = prepare(key, definition);

      if (global.has(key) === true) {
        throw new Error(duplicateError(key));
      }

      global.set(key, entry);
    },

    /* Create the view of the registry that one config instance uses. It starts
     * with every global entry and may add or replace entries for that instance
     * only. */
    view(local) {
      if (local !== undefined && isPlainObject(local) === false) {
        throw new TypeError(localError);
      }

      const entries = new Map(global);

      for (const [name, definition] of Object.entries(local ?? {})) {
        const key = normalize(name);
        entries.set(key, prepare(key, definition));
      }

      return {
        has: name => entries.has(name),
        get(name) {
          const entry = entries.get(name);

          if (entry === undefined) {
            throw new Error(unknownError(name));
          }

          return entry;
        },
      };
    },
  };
}


/******************************************************************************/
