import fs from 'node:fs';
import path from 'node:path';

import { aegis, $ } from '@axel669/aegis';

import './aegis_setup.js';


/******************************************************************************/


export const name = 'Dependency Imports';


const root = process.cwd();
const libDir = path.join(root, 'lib');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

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


/* A module may import node builtins and declared runtime dependencies, and
 * nothing else. */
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
