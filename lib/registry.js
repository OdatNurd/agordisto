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
    // Add one entry to the global registry. A duplicate is refused, because
    // quietly replacing a global entry would change the meaning of every
    // configuration in the process.
    register(name, definition) {
      // Normalize the name and prepare the definition before checking for a
      // duplicate, so a malformed definition fails at its own source.
      const key = normalize(name);
      const entry = prepare(key, definition);

      // Refuse a key that already has a global meaning.
      if (global.has(key) === true) {
        throw new Error(duplicateError(key));
      }

      // Store the validated entry in the global map.
      global.set(key, entry);
    },

    // Create the view of the registry that one config instance uses. It starts
    // with every global entry and may add or replace entries for that instance
    // only.
    view(local) {
      // A local overlay must be a plain object of names and definitions.
      if (local !== undefined && isPlainObject(local) === false) {
        throw new TypeError(localError);
      }

      // Copy the global map so local entries stay private to this view.
      const entries = new Map(global);

      // Normalize and prepare every local entry before storing it.
      for (const [name, definition] of Object.entries(local ?? {})) {
        const key = normalize(name);
        entries.set(key, prepare(key, definition));
      }

      // Normalize a lookup name into its registry key. A name that cannot be
      // normalized cannot be in the registry, so lookup treats it as missing
      // rather than throwing a validation error.
      const keyFor = name => {
        try {
          return normalize(name);
        } catch {
          return undefined;
        }
      };

      // Expose only lookup operations; the view cannot mutate the registry.
      // Both take a name as callers write it, not a pre-normalized key.
      return {
        has(name) {
          const key = keyFor(name);

          return key !== undefined && entries.has(key) === true;
        },
        get(name) {
          const key = keyFor(name);
          const entry = key === undefined ? undefined : entries.get(key);

          // Use the registry-specific error when the name is unknown. Name the
          // normalized key when there is one, or the original input when not.
          if (entry === undefined) {
            throw new Error(unknownError(key ?? name));
          }

          return entry;
        },
      };
    },
  };
}


/******************************************************************************/
