import fs from 'node:fs';
import path from 'node:path';

import { aegis, $ } from '@axel669/aegis';

import * as agordisto from '../lib/index.js';
import './aegis_setup.js';


/******************************************************************************/


export const name = 'Package Metadata';


const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

/* Every JavaScript file in a folder, as project-relative paths. */
const walk = relative => fs.readdirSync(path.join(root, relative), { recursive: true })
  .map(entry => path.join(relative, entry))
  .filter(entry => entry.endsWith('.js'));

const libFiles = fs.readdirSync(path.join(root, 'lib'))
  .filter(entry => entry.endsWith('.js'))
  .sort()
  .map(entry => path.join('lib', entry));


/******************************************************************************/


/* The fields that name and license the package. */
aegis.test`Package Identity`(() => {
  // The name is the scoped package name.
  $.check`the package is scoped to odatnurd`(
    $.eq(pkg.name, '@odatnurd/agordisto')
  );

  // The package type is module.
  $.check`the package is native ESM`(
    $.eq(pkg.type, 'module')
  );

  // The license field matches the LICENSE file.
  $.check`the license is MIT`(
    $.eq(pkg.license, 'MIT')
  );

  // The repository, homepage and bugs links name the package.
  $.check`the repository points at this package`(
    $.includes(pkg.repository.url, 'agordisto'),
    $.includes(pkg.homepage, 'agordisto'),
    $.includes(pkg.bugs, 'agordisto')
  );

  // The keyword list mentions configuration.
  $.check`the keywords describe the package`(
    $.includes(pkg.keywords.join(' '), 'configuration')
  );
});


/******************************************************************************/


/* The entry point and the files that a user installs. */
aegis.test`Entry Points`(() => {
  // The main field points at lib/index.js.
  $.check`main is the library index`(
    $.eq(pkg.main, 'lib/index.js')
  );

  // The only export maps "." to the index.
  $.check`the "." export is the library index`(
    $.eq(pkg.exports['.'], './lib/index.js')
  );

  // No other export is declared.
  $.check`there is no second export`(
    $.deepEquals(Object.keys(pkg.exports), ['.'])
  );

  // files holds lib and LICENSE only.
  $.check`the package publishes the library and the license`(
    $.deepEquals(pkg.files, ['lib', 'LICENSE'])
  );
});


/******************************************************************************/


/* The Node version that the package needs. */
aegis.test`Runtime Floor`(() => {
  /* The package uses util.parseEnv and util.parseArgs with allowNegative, and
   * the shared workflows test and publish on node 24. The floor is enforced
   * here rather than being a note in the readme. */
  $.check`node 24 is the enforced floor`(
    $.eq(pkg.engines.node, '>=24.0.0')
  );

  // The publish workflow tests on node 24.
  $.check`the publish workflow uses the floor`(
    $.includes(read('.github/workflows/npm-publish.yml'), 'node-version: 24')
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


/* The commands a maintainer runs. */
aegis.test`Scripts`(() => {
  // test starts the aegis runner with its config.
  $.check`the tests run through aegis`(
    $.eq(pkg.scripts.test, 'aegis -c test/aegis.config.js')
  );

  // lint checks the library, the tests and the linter config itself.
  $.check`the linter is available as a script`(
    $.eq(pkg.scripts.lint, 'eslint "lib/**/*.js" "test/**/*.js" "eslint.config.js" --max-warnings=0')
  );

  // check:security runs the dependency audit.
  $.check`the security scan is available as a script`(
    $.eq(pkg.scripts['check:security'], 'pnpm audit')
  );
});


/******************************************************************************/


/* The module surface that a user sees. */
aegis.test`Public Exports`(() => {
  const names = Object.keys(agordisto).sort();

  // The index exports the eight documented names.
  $.check`the public surface is exactly the documented exports`(
    $.deepEquals(names, [
      'ConfigValidationError',
      'defineConfig',
      'formatDuration',
      'getOsConfigDir',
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

  // A thrown instance is an Error with its own name.
  $.check`the validation error is an Error subclass`(
    $.instanceof(new agordisto.ConfigValidationError([]), Error),
    $.eq(new agordisto.ConfigValidationError([]).name, 'ConfigValidationError')
  );
});


/******************************************************************************/


/* The shared workflows that this package copies. */
aegis.test`Workflows`(() => {
  const workflows = fs.readdirSync(path.join(root, '.github/workflows')).sort();

  // The workflow folder holds exactly the two files.
  $.check`both shared workflows are copied`(
    $.deepEquals(workflows, ['npm-publish.yml', 'update-site.yml'])
  );

  const publish = read('.github/workflows/npm-publish.yml');
  // Publishing calls the shared workflow with this package test script.
  $.check`publishing uses the shared workflow`(
    $.includes(publish, 'npm-publish-v2.0.0'),
    $.includes(publish, "test-script: 'test'"),
    $.includes(publish, 'create-release: true')
  );

  const site = read('.github/workflows/update-site.yml');
  // The site workflow calls the shared updater for this package.
  $.check`the site update names this package`(
    $.includes(site, "@odatnurd/agordisto"),
    $.includes(site, 'update-site-v1.0.0')
  );
});


/******************************************************************************/


/* The modules that lib contains. */
aegis.test`Source Layout`(() => {
  const expected = [
    'cli.js',
    'config.js',
    'env-syntax.js',
    'env.js',
    'errors.js',
    'index.js',
    'parsers.js',
    'paths.js',
    'registry.js',
    'schema.js',
    'types.js',
    'util.js',
  ];

  // The twelve modules are present with these names.
  $.check`the library has the expected modules`(
    $.deepEquals(libFiles.map(file => path.basename(file)), expected)
  );

  /* The documentation comments are part of the house style, and each module
   * carries the same banner so the files read the same way. */
  const banner = '/******************************************************************************/';
  const missingBanner = libFiles.filter(file => read(file).includes(banner) === false);

  // Each module carries the banner comment.
  $.check`every module has the documentation banner`(
    $.eq(missingBanner.length, 0)
  );
});


/******************************************************************************/


/* The suite uses aegis rather than the built-in test runner. */
aegis.test`No Built-in Test Runner`(() => {
  const builtinTest = ['node', 'test'].join(':');
  const builtinAssert = ['node', 'assert'].join(':');

  const sources = [...libFiles, ...walk('test')]
    .map(file => [file, read(file)]);

  const offenders = sources
    .filter(([, text]) => text.includes(builtinTest) || text.includes(builtinAssert))
    .map(([file]) => file);

  // No source file uses the built in runner or its assert module.
  $.check`nothing uses the built-in test runner or asserts`(
    $.eq(offenders.length, 0)
  );

  const testFiles = walk('test').filter(file => file.endsWith('.test.js'));
  const withoutAegis = testFiles.filter(file => read(file).includes("@axel669/aegis") === false);

  // There are at least ten test files and each imports aegis.
  $.check`every test file uses aegis`(
    $.gte(testFiles.length, 10),
    $.eq(withoutAegis.length, 0)
  );
});


/******************************************************************************/


/* The readme and the license that ship with the package. */
aegis.test`Documentation`(() => {
  const readme = read('README.md');

  // The readme opens with a title and an install section.
  $.check`the readme has a title and an installation section`(
    $.includes(readme, '# '),
    $.includes(readme, '## Installation')
  );

  // The readme has a public API section.
  $.check`the readme documents the public API`(
    $.includes(readme, '## Public API')
  );

  // The LICENSE file holds the MIT text.
  $.check`the license is present`(
    $.includes(read('LICENSE'), 'MIT License')
  );
});


/******************************************************************************/
