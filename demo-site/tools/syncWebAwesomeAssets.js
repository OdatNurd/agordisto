import { cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';


/******************************************************************************/


const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const source = path.join(root, 'node_modules/@awesome.me/webawesome/dist/styles');
const target = path.join(root, 'output/client/styles');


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


/* Replace output/client/styles with a copy of the Web Awesome styles and remove
 * remote font imports from the copied CSS files. */
export async function syncStyles() {
  // Start each build from a fresh copy of the bundled styles.
  await rm(target, { recursive: true, force: true });
  await cp(source, target, { recursive: true });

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

  console.log(`webawesome styles synced to ${path.relative(root, target)}${rewritten > 0 ? ` (${rewritten} remote font import removed)` : ''}`);
}


/******************************************************************************/


if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await syncStyles();
}


/******************************************************************************/
