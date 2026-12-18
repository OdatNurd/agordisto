/******************************************************************************/


export const logOutput = false;


/******************************************************************************/


/* The test files that aegis runs, in the order they run. */
export const files = [
  'test/parity.test.js',
  'test/engine.test.js',
  'test/dotenv-mode.test.js',
  'test/theme.test.js',
  'test/build.test.js',
  'test/security.test.js',
];


/******************************************************************************/


/* Report failing checks and timeouts with a failing exit status. */
export { hooks } from './aegis.hooks.js';


/******************************************************************************/
