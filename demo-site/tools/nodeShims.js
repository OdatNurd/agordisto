import path from 'node:path';
import { fileURLToPath } from 'node:url';


/******************************************************************************/


const here = path.dirname(fileURLToPath(import.meta.url));
const shimsDirectory = path.resolve(here, '../src/lib/shims');

const shimFiles = {
  'node:fs': 'fs.js',
  'node:os': 'os.js',
  'node:path': 'path.js',
  'node:util': 'util.js',
  'node:net': 'net.js',
};


/******************************************************************************/


/* Create the Rollup plugin that resolves supported node:* imports to the
 * browser shims and fails the build for unsupported node:* modules. */
export function nodeShims() {
  return {
    name: 'node-shims',

    // Map a supported node:* module ID to its shim file, reject an unknown
    // node:* module ID, and leave every other import unchanged.
    resolveId(id) {
      // A registered shim maps to its file; unknown node:* modules error.
      const file = shimFiles[id] ?? (id.startsWith('node:') === false ? null : undefined);
      if (file === undefined) {
        this.error(`No browser shim is registered for ${id}`);
      }
      if (file === null) {
        // Leave non-node imports for the other plugins.
        return null;
      }
      // Point the import at the matching file in the shims folder.
      return path.join(shimsDirectory, file);
    },
  };
}


/******************************************************************************/
