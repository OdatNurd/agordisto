/******************************************************************************/


export const logOutput = false;


/******************************************************************************/


/* The test files that aegis runs, in the order they run. */
export const files = [
  'test/parity.test.js',
  'test/engine.test.js',
];


/******************************************************************************/


/* Report failing checks and timeouts with a failing exit status. */
export { hooks } from './aegis.hooks.js';


/******************************************************************************/
