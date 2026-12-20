import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { docsLanguageAssets } from './docsLanguages.js';


/******************************************************************************/


const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const source = path.join(root, 'node_modules/@awesome.me/webawesome/dist/styles');
const target = path.join(root, 'output/client/styles');
const grammarSource = path.join(root, 'node_modules/@awesome.me/webawesome/dist/assets/grammars');
const grammarTarget = path.join(root, 'output/client/assets/grammars');
const grammarFiles = new Set(
  [...docsLanguageAssets.values()].filter(asset => asset !== null)
);


/******************************************************************************/


/* Recursively collect the paths of all CSS files under a directory. */
async function findCss(directory) {
  const files = [];

  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);

    // Recurse into folders; keep only CSS files at this level.
    if (entry.isDirectory() === true) {
      files.push(...await findCss(full));
    }
    else if (entry.name.endsWith('.css') === true) {
      files.push(full);
    }
  }

  return files;
}


/******************************************************************************/


/* Replace output/client/styles with a copy of the Web Awesome styles, remove
 * remote font imports from the copied CSS files, and copy only the grammar
 * assets that the enabled docs languages load on demand. */
export async function syncAssets() {
  // Start each build from fresh copies of the bundled styles and grammars.
  await rm(target, { recursive: true, force: true });
  await cp(source, target, { recursive: true });
  await rm(grammarTarget, { recursive: true, force: true });
  await mkdir(grammarTarget, { recursive: true });
  for (const file of grammarFiles) {
    await cp(path.join(grammarSource, file), path.join(grammarTarget, file));
  }

  // Drop remote font imports, which cannot load reliably in the demo.
  let rewritten = 0;
  for (const file of await findCss(target)) {
    const css = await readFile(file, 'utf8');
    const cleaned = css
      .split('\n')
      .filter(line => /@import\s+url\(\s*['"]?https?:\/\//.test(line) === false)
      .join('\n');

    if (cleaned !== css) {
      await writeFile(file, cleaned);
      rewritten += 1;
    }
  }

  console.log(`webawesome assets synced to output/client${rewritten > 0 ? ` (${rewritten} remote font import removed)` : ''}`);
}


/******************************************************************************/


if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await syncAssets();
}


/******************************************************************************/
