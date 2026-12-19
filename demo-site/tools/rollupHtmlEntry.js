import { promises as fs } from 'node:fs';
import path from 'node:path';


/******************************************************************************/


const scriptTagPattern = /<script\b[^>]*\bdata-main\b[^>]*>[\s\S]*?<\/script>/i;
const srcPattern = /\bsrc\s*=\s*(?:"[^"]*"|'[^']*')/i;

/* Normalize path separators so facade module IDs compare on every platform. */
const normalizeId = value => value.split(path.sep).join('/');


/******************************************************************************/


/* Create the Rollup plugin that uses the HTML file's data-main script as the
 * entry and emits the HTML with the hashed entry name substituted. */
export function htmlEntry(options = {}) {
  let htmlSource = null;
  let htmlFileName = null;
  let entryId = null;

  return {
    name: 'html-entry',

    // Read an HTML entry, find the script named by data-main, and resolve that
    // script as the Rollup entry.
    async resolveId(id) {
      // Only HTML entry IDs belong to this plugin.
      if (id.endsWith('.html') === false) {
        return null;
      }

      // Read the page once so the bundle step can rewrite it later.
      htmlSource = await fs.readFile(id, 'utf8');
      htmlFileName = options.fileName ?? path.basename(id);

      // Find the data-main script tag and pull the src attribute out of it.
      const tag = htmlSource.match(scriptTagPattern)?.[0];
      const src = tag?.match(srcPattern)?.[0];
      if (!src) {
        this.error(`HTML entry ${id} is missing a data-main script with a src attribute`);
      }

      // Strip the attribute name and surrounding quotes to get the path.
      const scriptPath = src
        .replace(/^src\s*=\s*/, '')
        .replace(/^(['"])(.*)\1$/, '$2');

      entryId = path.resolve(path.dirname(id), scriptPath);
      return entryId;
    },

    // Replace the data-main src attribute with the emitted entry chunk name
    // and emit the rewritten HTML as an asset.
    generateBundle(outputOptions, bundle) {
      if (htmlSource === null) {
        this.error('No HTML source was read before generateBundle');
      }

      // Match the entry chunk by normalized facade ID on every platform.
      const wantedId = normalizeId(entryId ?? '');
      const entry = Object.values(bundle).find(
        item => item.type === 'chunk' &&
          item.isEntry === true &&
          normalizeId(item.facadeModuleId ?? '') === wantedId
      );

      if (!entry) {
        this.error('Unable to find the entry chunk for the HTML output');
      }

      // Point the data-main script at the hashed chunk name in the copy.
      const html = htmlSource.replace(
        scriptTagPattern,
        tag => tag.replace(srcPattern, `src="./${entry.fileName}"`)
      );

      this.emitFile({
        type: 'asset',
        fileName: htmlFileName,
        source: html,
      });
    },
  };
}


/******************************************************************************/
