/******************************************************************************/


import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';


/******************************************************************************/


/* Create a fresh temporary directory for one test file. Aegis runs files in
 * worker threads, so tests that run at the same time must not share a folder;
 * mkdtemp gives each file its own. The folder lives in the system temporary
 * directory rather than in the project. */
export function tempDir(label) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `agordisto-${label}-`));
}


/******************************************************************************/


/* Write a file into a directory, creating any missing folders.
 * The name can contain slashes so that a test can build a nested folder without
 * a second helper. */
export function writeFile(dir, name, content) {
  const filename = path.join(dir, name);
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, content);

  return filename;
}


/******************************************************************************/


/* Remove a temporary directory and everything in it. */
export function removeDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}


/******************************************************************************/


/* Options for a load that reads only the layers a test gives it: no .env file,
 * no real environment and no command line. An option passed here wins over
 * the defaults, so a test can still say envFiles: '.env' when it needs to. */
export const isolatedOptions = (options = {}) => ({
  envFiles: false,
  env: {},
  argv: [],
  ...options,
});


/******************************************************************************/
