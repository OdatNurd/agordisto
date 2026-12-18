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
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const full = path.join(directory, entry.name);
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
  await rm(target, { recursive: true, force: true });
  await cp(source, target, { recursive: true });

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
