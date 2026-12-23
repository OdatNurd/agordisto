import { concretePlatform, DEFAULT_PLATFORM, platformCwd } from '../platform.js';


/******************************************************************************/


/* The current simulated platform name, one of win32, linux or darwin. */
let currentPlatform = DEFAULT_PLATFORM;


/******************************************************************************/


/* Set the simulated platform used by process.platform, cwd() and the path
 * shims. Unknown names fall back to Linux. */
export function setPlatform(value) {
  currentPlatform = concretePlatform(value);
}


/******************************************************************************/


/* Replace the simulated process environment with a shallow copy of the given
 * values. A missing or odd value leaves the environment empty. */
export function setEnvironment(env) {
  // Copy the object so later changes to the caller's data cannot leak in.
  browserProcess.env = env !== null && typeof env === 'object' ? { ...env } : {};
}


/******************************************************************************/


/* The shared process object used by the bundled library and the shims. */
export const browserProcess = {
  env: {},
  argv: [],

  // Read the simulated platform so every consumer follows the selector.
  get platform() {
    return currentPlatform;
  },

  // Return the working directory for the simulated platform.
  cwd() {
    return platformCwd(currentPlatform);
  },
};


/******************************************************************************/


export default browserProcess;


/******************************************************************************/
