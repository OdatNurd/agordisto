/******************************************************************************/


/* The shared process object used by the bundled library and the shims. */
export const browserProcess = {
  env: {},
  argv: [],
  platform: 'linux',

  // Return the fixed demo working directory.
  cwd() {
    return '/app';
  },
};


/******************************************************************************/


export default browserProcess;


/******************************************************************************/
