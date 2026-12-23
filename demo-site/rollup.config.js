import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import commonjs from '@rollup/plugin-commonjs';
import replace from '@rollup/plugin-replace';
import resolve from '@rollup/plugin-node-resolve';
import terser from '@rollup/plugin-terser';
import del from 'rollup-plugin-delete';
import svelte from 'rollup-plugin-svelte';

import { htmlEntry } from './tools/rollupHtmlEntry.js';
import { nodeShims } from './tools/nodeShims.js';
import { readmeDocs } from './tools/readmeDocs.js';
import { sharedProcessShim } from './tools/processShim.js';
import { syncAssets } from './tools/syncWebAwesomeAssets.js';


/******************************************************************************/


// Capture the current path and the root of the repository in general, since we
// reach out to grab the code that we're bundling.
const here = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(here, '..');

/* Normalize path separators so module ID checks work on every platform. */
const normalizeId = value => value.split(path.sep).join('/');

// Key directories that we use during bundling
const repositoryLib = `${normalizeId(path.resolve(here, '../lib'))}/`;
const shimsDirectory = `${normalizeId(path.join(here, 'src/lib/shims'))}/`;

// The locations of key files that we bundle up.
const engineFile = normalizeId(path.join(here, 'src/lib/engine.js'));
const workerFile = normalizeId(path.join(here, 'src/lib/engine-worker.js'));
const apiNamesFile = normalizeId(path.join(here, 'src/lib/api-names.js'));
const argumentsFile = normalizeId(path.join(here, 'src/lib/arguments.js'));
const configFormatsFile = normalizeId(path.join(here, 'src/lib/config-formats.js'));
const formatFile = normalizeId(path.join(here, 'src/lib/format.js'));
const platformFile = normalizeId(path.join(here, 'src/lib/platform.js'));
const envSyntaxFile = normalizeId(path.join(repositoryRoot, 'lib/env-syntax.js'));
const inspectShimFile = normalizeId(path.join(here, 'src/lib/shims/inspect.js'));

// Small modules shared by the app shell and the engine worker. They stay in an
// eager shared chunk so the app never needs to fetch the worker or engine up
// front.
const sharedFiles = new Set([
  apiNamesFile,
  argumentsFile,
  configFormatsFile,
  formatFile,
  platformFile,
  envSyntaxFile,
  inspectShimFile,
]);


/******************************************************************************/


// Indicate what build type this is.
const production = process.env.BUILD_TYPE !== 'development';
console.log(`build mode: ${production ? 'production' : 'development'}`);


/******************************************************************************/


/* The root package version is a placeholder that the release workflow fills in.
 * Use the newest v* tag from git instead, and fall back to the last known
 * release when git has no matching tag, just in case.
 *
 * Here, last known means "last time I remembered to update this". */
function getLibraryVersion() {
  // Ask git for the newest version tags; ignore errors when git is absent.
  try {
    const tags = execFileSync(
      'git',
      ['-C', repositoryRoot, 'tag', '--list', 'v*', '--sort=-version:refname'],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    ).trim();
    const tag = tags.split('\n')[0];
    if (tag !== '') {
      return tag.replace(/^v/, '');
    }
  }
  catch {
    // Fall through to a known published version.
  }

  return '0.1.30';
}

const libraryVersion = getLibraryVersion();
console.log(`library version: ${libraryVersion}`);


/******************************************************************************/


/* Clean the client folder before a build. Old hashed chunks, old CSS, renamed
 * static files and source maps get whacked, or we get incredibly confused
 * later. */
const prepareClientOutput = {
  name: 'prepare-client-output',

  // Clean the client folder and refresh the copied Web Awesome styles and
  // grammar assets before each build.
  async buildStart() {
    await rm(path.join(here, 'output/client'), { recursive: true, force: true });
    await syncAssets();
  },
};


/******************************************************************************/


/* Emit the files in a static folder as assets, keeping their folder shape.
 * We don't use Axel's library here, since his does not pick up dotfiles. */
function emitStatic(directory) {
  return {
    name: 'emit-static',

    // Emit every file in the static folder as an asset, keeping dotfiles and
    // folder structure.
    generateBundle() {
      // Recursively collect the paths of all files under a directory.
      const walk = dir => {
        const files = [];

        for (const entry of readdirSync(dir)) {
          const full = path.join(dir, entry);

          if (statSync(full).isDirectory() === true) {
            files.push(...walk(full));
          }
          else {
            files.push(full);
          }
        }

        return files;
      };

      // Emit each file relative to the static root with forward slashes.
      for (const file of walk(directory)) {
        this.emitFile({
          type: 'asset',
          fileName: path.relative(directory, file).split(path.sep).join('/'),
          source: readFileSync(file),
        });
      }
    },
  };
}


/******************************************************************************/


/* The list of environment variables that are replaced in file content,
 * regardless of the build type. */
const replaceConstants = () => replace({
  preventAssignment: true,
  __AGORDISTO_VERSION__: JSON.stringify(libraryVersion),
});


/******************************************************************************/


/* The client build. */
const clientBuild = {
  input: {
    app: './src/index.html',
    'engine-worker': './src/lib/engine-worker.js',
  },
  output: {
    dir: './output/client',
    entryFileNames: chunkInfo => (
      chunkInfo.name === 'engine-worker' || normalizeId(chunkInfo.facadeModuleId ?? '') === workerFile
        ? 'engine-worker.js'
        : 'app-[hash].js'
    ),
    chunkFileNames: '[name]-[hash].js',
    assetFileNames: 'assets/[name]-[hash][extname]',
    format: 'esm',
    sourcemap: production === false,

    // Split vendor libraries, shared modules, the engine and shims into stable
    // chunks to help with load times and caching.
    manualChunks(id) {
      const normalized = normalizeId(id);

      // Report whether a module path belongs to the named package or not, for
      // bundling reasons.
      const isPackage = name => normalized.includes(`/node_modules/${name}/`) === true ||
        normalized.includes(`/node_modules/.pnpm/${name}@`) === true;

      if (isPackage('yaml') === true) {
        return 'yaml';
      }

      if (isPackage('json5') === true) {
        return 'json5';
      }

      if (sharedFiles.has(normalized) === true) {
        return 'shared';
      }

      if (normalized === engineFile ||
          normalized.startsWith(shimsDirectory) === true ||
          normalized.startsWith(repositoryLib) === true) {
        return 'engine';
      }

      return undefined;
    },
  },

  // Ignore Svelte's circular dependency warnings and pass all others to Rollup.
  onwarn(warning, handler) {
    if (warning.code === 'CIRCULAR_DEPENDENCY' &&
        warning.message.includes('node_modules/svelte/') === true) {
      return;
    }

    handler(warning);
  },
  plugins: [
    prepareClientOutput,
    emitStatic(path.join(here, 'static')),
    htmlEntry(),
    replaceConstants(),
    readmeDocs(),
    sharedProcessShim(path.resolve(here, '../lib')),
    svelte({ emitCss: false }),
    nodeShims(),
    resolve({
      browser: true,
      extensions: ['.js', '.mjs', '.svelte'],
    }),
    commonjs(),
  ],
};


// Use terser in production.
if (production === true) {
  clientBuild.plugins.push(terser());
}


/******************************************************************************/


/* The test build exposes the browser runtime and shims to Node's test runner.
 * It is built from the same source and shims as the client, so testing this
 * bundle exercises what the browser actually runs. */
const testBuild = {
  input: './test/browser-entry.js',
  output: {
    dir: './output/test',
    entryFileNames: 'agordisto.js',
    format: 'es',
    sourcemap: false,
  },
  plugins: [
    del({
      targets: ['./output/test'],
      force: true,
    }),
    replaceConstants(),
    sharedProcessShim(path.resolve(here, '../lib')),
    nodeShims(),
    resolve({
      browser: true,
      extensions: ['.js'],
    }),
    commonjs(),
  ],
};


/******************************************************************************/


export default [clientBuild, testBuild];


/******************************************************************************/
