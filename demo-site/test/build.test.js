import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { aegis, $ } from '@axel669/aegis';

import './aegis_setup.js';
import { sharedProcessShim } from '../tools/processShim.js';


/******************************************************************************/


export const name = 'Build and process shim';


/******************************************************************************/


const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

/* Read a file relative to the demo-site root. */
const read = file => fs.readFileSync(path.join(root, file), 'utf8');


/******************************************************************************/


/* Recursively list file paths under a directory, relative to that directory. */
function listFiles(directory) {
  const files = [];

  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);

    if (entry.isDirectory() === true) {
      files.push(...listFiles(full).map(file => path.join(entry.name, file)));
    }
    else {
      files.push(entry.name);
    }
  }

  return files;
}


/******************************************************************************/


/* Collect relative static import specifiers from JavaScript text. */
const staticImports = code => [...code.matchAll(/(?:from|import)\s*["'](\.\/[^"']+)["']/g)]
  .map(match => match[1]);


/******************************************************************************/


/* Collect relative dynamic import specifiers from JavaScript text. */
const dynamicImports = code => [...code.matchAll(/import\(\s*["'](\.\/[^"']+)["']\s*\)/g)]
  .map(match => match[1]);


/******************************************************************************/


/* Collect every file reachable through static relative imports from one
 * file. */
function staticGraph(startFile) {
  const seen = new Set();
  const queue = [startFile];

  while (queue.length > 0) {
    const file = queue.shift();
    if (seen.has(file) === true) {
      continue;
    }

    seen.add(file);

    for (const target of staticImports(read(`output/client/${file}`))) {
      const next = path.posix.normalize(path.posix.join(path.posix.dirname(file), target));
      if (seen.has(next) === false) {
        queue.push(next);
      }
    }
  }

  return [...seen];
}


/******************************************************************************/


aegis.test`Production output is cleaned, maps stay off, and build is the default`(() => {
  const pkg = JSON.parse(read('package.json'));
  const rollup = read('rollup.config.js');
  const wrangler = JSON.parse(read('wrangler.jsonc').replace(/^\s*\/\/.*$/gm, ''));

  $.check`build and deploy force production, dev forces development, and Wrangler runs the build`(
    $.eq(pkg.scripts.build, 'pnpm build:production'),
    $.eq(pkg.scripts['build:dev'], 'BUILD_TYPE=development rollup -c'),
    $.eq(pkg.scripts['build:production'], 'BUILD_TYPE=production rollup -c'),
    $.eq(pkg.scripts.deploy, 'BUILD_TYPE=production wrangler deploy'),
    $.eq(pkg.scripts.dev, 'BUILD_TYPE=development wrangler dev'),
    $.deepEquals(wrangler.build, {
      command: 'rollup -c',
      watch_dir: ['./src', './static', '../lib'],
    }),
    $.eq(rollup.includes("const production = process.env.BUILD_TYPE !== 'development';"), true),
    $.eq(rollup.includes("rm(path.join(here, 'output/client'), { recursive: true, force: true })"), true),
    $.eq(rollup.includes('await syncStyles();'), true),
    $.eq(rollup.includes('sourcemap: production === false'), true),
    $.eq(rollup.includes('processBanner'), false),
    $.eq(fs.existsSync(path.join(root, 'tools/processBanner.js')), false)
  );
});


/******************************************************************************/


aegis.test`The worker owns engine work and asset URLs are relative`(() => {
  const clientRoot = path.join(root, 'output/client');
  const files = listFiles(clientRoot);
  const rootJs = files.filter(file => file.includes('/') === false && file.endsWith('.js'));
  const sharedFile = rootJs.find(file => file.startsWith('shared-'));
  const editorFile = rootJs.find(file => file.startsWith('code-editor-runtime-'));
  const html = read('output/client/index.html');
  const scriptTag = html.match(/<script\b[^>]*\bdata-main\b[^>]*>/)?.[0] ?? '';
  const entrySrc = scriptTag.match(/\bsrc="([^"]+)"/)?.[1] ?? '';
  const entryFile = entrySrc.startsWith('./') === true ? entrySrc.slice(2) : '';
  const appCode = entryFile === '' ? '' : read(`output/client/${entryFile}`);
  const appGraph = entryFile === '' ? [] : staticGraph(entryFile);
  const appGraphCode = appGraph.map(file => read(`output/client/${file}`)).join('\n');
  const editorGraph = typeof editorFile === 'string' ? staticGraph(editorFile) : [];
  const workerFile = 'engine-worker.js';
  const workerCode = rootJs.includes(workerFile) ? read(`output/client/${workerFile}`) : '';
  const workerStatic = staticImports(workerCode);
  const workerDynamic = dynamicImports(workerCode);
  const engineTarget = workerDynamic.find(target => target.startsWith('./engine-'));
  const engineFile = typeof engineTarget === 'string' ? engineTarget.slice(2) : '';
  const engineCode = engineFile === '' ? '' : read(`output/client/${engineFile}`);
  const engineImports = engineCode === '' ? [] : staticImports(engineCode);
  const scriptTags = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  const inlineScripts = scriptTags.filter(match => /\bsrc\s*=/.test(match[0]) === false);
  const themeTag = html.match(/<script\b[^>]*\bsrc="\.\/theme-init\.js"[^>]*><\/script>/)?.[0] ?? '';
  const assetsIgnore = read('static/.assetsignore');
  /* Report whether a file must not load for the app entry. */
  const forbiddenFile = file => file.startsWith('engine-') === true ||
    file.startsWith('yaml-') === true ||
    file.startsWith('json5-') === true ||
    file === workerFile;
  const rootUrls = files
    .filter(file => file.endsWith('.html') === true || file.endsWith('.css') === true)
    .filter(file => {
      const text = read(`output/client/${file}`);
      return /href="\//.test(text) || /src="\//.test(text) || /url\(\s*["']?\//.test(text);
    });

  $.check`the HTML uses the hashed app entry, has no inline script, and does not load the worker`(
    $.eq(/^\.\/app-[A-Za-z0-9_-]+\.js$/.test(entrySrc), true),
    $.eq(inlineScripts.length, 0),
    $.eq(themeTag !== '', true),
    $.eq(scriptTags.some(match => match[0].includes('engine-worker.js')), false)
  );

  $.check`the app entry graph excludes engine, shims and parser chunks`(
    $.eq(typeof sharedFile, 'string'),
    $.eq(typeof editorFile, 'string'),
    $.eq(appGraph.includes(sharedFile), true),
    $.eq(appGraph.some(forbiddenFile), false),
    $.eq(appGraphCode.includes('Unclosed'), true),
    // The JSON5 editor chunk uses the json5 package for syntax highlighting,
    // but it must not load the engine, YAML, shims, or worker.
    $.eq(editorGraph.some(file => file.startsWith('engine-') === true || file.startsWith('yaml-') === true || file === workerFile), false),
    $.eq(appCode.includes('new Worker(new URL("./engine-worker.js",import.meta.url),{type:"module"})'), true)
  );

  $.check`only the worker loads the engine and its lazy parser chunks`(
    $.eq(rootJs.includes(workerFile), true),
    $.eq(rootJs.some(file => file.startsWith('engine-worker-')), false),
    $.eq(typeof engineFile, 'string'),
    $.eq(workerStatic.some(forbiddenFile), false),
    $.eq(workerDynamic.some(target => target.startsWith('./engine-')), true),
    $.eq(engineImports.some(target => target.startsWith('./json5-')), true),
    $.eq(engineImports.some(target => target.startsWith('./yaml-')), true),
    $.eq(engineCode.includes('evaluateSchema'), true)
  );

  $.check`static assets, ignore rules, and source map exclusion are intact`(
    $.eq(files.includes('theme-init.js'), true),
    $.eq(files.includes('_headers'), true),
    $.eq(read('output/client/theme-init.js'), read('static/theme-init.js')),
    $.eq(read('output/client/_headers'), read('static/_headers')),
    $.eq(files.some(file => file.endsWith('.map')), false),
    $.eq(assetsIgnore.includes('*.map'), true),
    $.eq(read('output/client/.assetsignore'), assetsIgnore),
    $.deepEquals(rootUrls, [])
  );
});


/******************************************************************************/


aegis.test`Shared process shim binds only library modules that use process`(() => {
  const libraryRoot = path.resolve(root, '../lib');
  const plugin = sharedProcessShim(libraryRoot);

  const bound = plugin.transform(
    'export const cwd = process.cwd();\nexport const env = process.env;\n',
    path.join(libraryRoot, 'config.js')
  );
  const bare = plugin.transform(
    'export const captured = process;\n',
    path.join(libraryRoot, 'env.js')
  );
  const version = plugin.transform(
    'export const version = process.version;\nprocess.exit(1);\n',
    path.join(libraryRoot, 'paths.js')
  );
  const template = plugin.transform(
    'export const text = `${process.version}`;\n',
    path.join(libraryRoot, 'paths.js')
  );
  const thirdParty = plugin.transform(
    'export const cwd = process.cwd();\n',
    path.join(root, 'node_modules/svelte/src/runtime/index.js')
  );
  const clean = plugin.transform(
    '// process.cwd() is only a comment here.\nexport const text = "process.env";\n',
    path.join(libraryRoot, 'schema.js')
  );
  const keyOnly = plugin.transform(
    'export const data = { process: 1 };\n',
    path.join(libraryRoot, 'schema.js')
  );
  const propertyOnly = plugin.transform(
    'export const value = source.process;\n',
    path.join(libraryRoot, 'schema.js')
  );
  const localOnly = plugin.transform(
    'export const value = (() => { const process = 1; return process; })();\n',
    path.join(libraryRoot, 'schema.js')
  );
  const parameterOnly = plugin.transform(
    'export function run(process) { return process; }\n',
    path.join(libraryRoot, 'schema.js')
  );

  $.check`only a root lib module with a free process reference gets the import`(
    $.eq(typeof bound, 'object'),
    $.eq(bound.code.startsWith('import { browserProcess as process } from '), true),
    $.eq(bound.code.includes('process.cwd()'), true),
    $.eq(typeof bare, 'object'),
    $.eq(bare.code.startsWith('import { browserProcess as process } from '), true),
    $.eq(typeof version, 'object'),
    $.eq(version.code.startsWith('import { browserProcess as process } from '), true),
    $.eq(typeof template, 'object'),
    $.eq(template.code.startsWith('import { browserProcess as process } from '), true),
    $.eq(thirdParty, null),
    $.eq(clean, null),
    $.eq(keyOnly, null),
    $.eq(propertyOnly, null),
    $.eq(localOnly, null),
    $.eq(parameterOnly, null)
  );
});


/******************************************************************************/
