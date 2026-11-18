import fs from 'node:fs';
import path from 'node:path';

import { aegis, $ } from '@axel669/aegis';

import './aegis_setup.js';


/******************************************************************************/


export const name = 'Security Scans';


/* These scans are offline. There is a dependency audit in the separate
 * `pnpm check:security` command. */
const root = process.cwd();
const libDir = path.join(root, 'lib');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

const libSource = fs.readdirSync(libDir)
  .filter(entry => entry.endsWith('.js'))
  .sort()
  .map(entry => [entry, fs.readFileSync(path.join(libDir, entry), 'utf8')]);


/* Every module specifier that a source file imports, including a bare import
 * for its side effect. */
function importsOf(source) {
  const names = new Set();
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];

  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      names.add(match[1]);
    }
  }

  return [...names];
}


/******************************************************************************/


/* No module may contain a construct that runs text or starts a process. */
aegis.test`Dangerous Constructs`(() => {
  const forbidden = [
    'eval(',
    'new Function(',
    'child_process',
    'process.exit(',
    'require(',
    'node:vm',
  ];

  const found = [];

  for (const [file, source] of libSource) {
    for (const needle of forbidden) {
      if (source.includes(needle) === true) {
        found.push(`${file}: ${needle}`);
      }
    }
  }

  // No forbidden needle appears in any lib module.
  $.check`the library does not evaluate text, start processes or use require`(
    $.deepEquals(found, [])
  );
});


/******************************************************************************/


/* Environment writes must go through the env object that load() was given. */
aegis.test`Environment Writes`(() => {
  /* Writes go through the env object that load() was given, never through the
   * process environment directly; that is what lets a test use its own map. */
  const assignment = /process\.env(\s*\[[^\]]*\]|\.[A-Za-z_$][\w$]*)\s*=/;

  const offenders = libSource
    .filter(([, source]) => assignment.test(source) === true)
    .map(([file]) => file);

  // No lib module assigns to process.env.
  $.check`the library does not assign to process.env`(
    $.deepEquals(offenders, [])
  );
});


/******************************************************************************/


/* A module may import node builtins and the two parsers, and nothing else. */
aegis.test`Imports`(() => {
  const declared = new Set(Object.keys(pkg.dependencies));

  const bare = libSource.flatMap(([file, source]) =>
    importsOf(source)
      .filter(specifier => specifier.startsWith('.') === false && specifier.startsWith('node:') === false)
      .map(specifier => [file, specifier])
  );

  const undeclared = bare.filter(([, specifier]) => declared.has(specifier) === false);

  // No import names a package that is not in dependencies.
  $.check`every third party import is a declared runtime dependency`(
    $.deepEquals(undeclared, [])
  );

  // aegis stays a dev dependency.
  $.check`the test runner is not imported by the library`(
    $.eq(bare.some(([, specifier]) => specifier === '@axel669/aegis'), false)
  );

  // json5 and yaml are the whole list.
  $.check`the only third party imports are the two parsers`(
    $.deepEquals(
      [...new Set(bare.map(([, specifier]) => specifier))].sort(),
      ['json5', 'yaml']
    )
  );
});


/******************************************************************************/


/* No source may carry a plain http address. */
aegis.test`Insecure URLs`(() => {
  const insecure = libSource
    .filter(([, source]) => /http:\/\//.test(source) === true)
    .map(([file]) => file);

  // No lib module has a http:// string.
  $.check`the library does not contain an insecure URL`(
    $.deepEquals(insecure, [])
  );
});


/******************************************************************************/


/* The lockfile must pin every dependency that the package declares. */
aegis.test`Lockfile`(() => {
  const lock = read('pnpm-lock.yaml');

  // Each dependency appears in pnpm-lock.yaml.
  $.check`the lockfile pins every dependency`(
    $.includes(lock, 'json5'),
    $.includes(lock, 'yaml'),
    $.includes(lock, '@axel669/aegis')
  );
});


/******************************************************************************/
