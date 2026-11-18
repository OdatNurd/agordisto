/******************************************************************************/


// If true, then console.log statements that are in the test files will be shown
// in the console while the tests are running. If false, the logs will not be
// shown during the runtime. Regardless of the value, all the logs are available
// in arrays in the results objects.
export const logOutput = false;


/******************************************************************************/


// Aegis 0.4 no longer takes setup or teardown hooks in this file; those belong
// to the test files that need them. The list is explicit so that the set being
// exercised is visible in one place.
export const files = [
  "test/package.test.js",
  "test/security.test.js",
  "test/paths.test.js",
  "test/schema.test.js",
  "test/types.test.js",
  "test/parsers.test.js",
  "test/env.test.js",
  "test/cli.test.js",
  "test/config.test.js",
  "test/redaction.test.js",
];


// The runner needs the shared hooks to report failures and timeouts with a
// failing exit status.
export { hooks } from './aegis.hooks.js';


/******************************************************************************/
