import fs from 'node:fs';
import path from 'node:path';

import { aegis, $ } from '@axel669/aegis';

import * as agordisto from '../lib/index.js';
import './aegis_setup.js';


/******************************************************************************/


export const name = 'Package and Runtime Contract';


const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));


/******************************************************************************/


/* The Node version that the package needs. */
aegis.test`Runtime Floor`(() => {
  $.check`node 24 is the enforced floor`(
    $.eq(pkg.engines.node, '>=24.0.0')
  );
});


/******************************************************************************/


/* What the package installs at run time and for development. */
aegis.test`Dependencies`(() => {
  // json5 and yaml are the only runtime packages.
  $.check`only the two parsing libraries are runtime dependencies`(
    $.deepEquals(Object.keys(pkg.dependencies).sort(), ['json5', 'yaml'])
  );

  // The test runner and the linter are not installed by a user.
  $.check`the test runner and linter are dev dependencies only`(
    $.deepEquals(Object.keys(pkg.devDependencies).sort(), [
      '@axel669/aegis',
      '@eslint/js',
      '@stylistic/eslint-plugin',
      'eslint',
      'globals',
    ]),
    $.eq(pkg.dependencies['@axel669/aegis'], undefined),
    $.eq(pkg.peerDependencies, undefined)
  );

  // Each runtime version is a caret range.
  $.check`the runtime versions are caret ranges`(
    $.eq(
      Object.values(pkg.dependencies).every(version => /^\^\d+\.\d+\.\d+$/.test(version)),
      true
    )
  );

  // The scripts have no install step.
  $.check`there are no install hooks`(
    $.eq(
      Object.keys(pkg.scripts).filter(key => ['preinstall', 'install', 'postinstall'].includes(key)).length,
      0
    )
  );
});


/******************************************************************************/


/* The module surface that a user sees. */
aegis.test`Public Exports`(() => {
  const names = Object.keys(agordisto).sort();

  // The index exports the nine documented names.
  $.check`the public surface is exactly the documented exports`(
    $.deepEquals(names, [
      'ConfigValidationError',
      'defineConfig',
      'formatDuration',
      'getOsConfigDir',
      'infer',
      'loadEnv',
      'parserError',
      'registerParser',
      'registerType',
    ])
  );

  // A default import would not resolve.
  $.check`there is no default export`(
    $.eq(Object.hasOwn(agordisto, 'default'), false)
  );

  // Each export is callable.
  $.check`the factories and helpers are functions`(
    $.eq(typeof agordisto.defineConfig, 'function'),
    $.eq(typeof agordisto.formatDuration, 'function'),
    $.eq(typeof agordisto.loadEnv, 'function'),
    $.eq(typeof agordisto.getOsConfigDir, 'function'),
    $.eq(typeof agordisto.registerType, 'function'),
    $.eq(typeof agordisto.registerParser, 'function')
  );

  // The infer sentinel is shared through the global symbol registry.
  $.check`infer is the shared symbol sentinel`(
    $.eq(typeof agordisto.infer, 'symbol'),
    $.eq(agordisto.infer, Symbol.for('@odatnurd/agordisto.inferEnvVar'))
  );

  // A thrown instance is an Error with its own name.
  $.check`the validation error is an Error subclass`(
    $.instanceof(new agordisto.ConfigValidationError([]), Error),
    $.eq(new agordisto.ConfigValidationError([]).name, 'ConfigValidationError')
  );
});


/******************************************************************************/
