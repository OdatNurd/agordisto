/******************************************************************************/


export const SCHEMA_GLOBAL_NAMES = [
  'defineConfig',
  'infer',
  'registerType',
  'registerParser',
  'loadEnv',
  'getOsConfigDir',
  'resolve',
  'formatDuration',
  'parserError',
  'ConfigValidationError',
];


/******************************************************************************/


/* Console helpers in the order the hint shows them. Each entry names one
 * parameter passed to the console function; hint is the example shown for
 * it. */
export const CONSOLE_HELPERS = [
  { name: 'get', hint: "get('path')" },
  { name: 'set', hint: "set('path', value)" },
  { name: 'dump' },
  { name: 'describe' },
  { name: 'source', hint: "source('path')" },
  { name: 'validate' },
  { name: 'config', hint: "config.default('path')" },
];

export const CONSOLE_HELPER_NAMES = CONSOLE_HELPERS.map(helper => helper.name);

export const CONSOLE_HINT_USAGES = CONSOLE_HELPERS
  .filter(helper => typeof helper.hint === 'string')
  .map(helper => helper.hint);


/******************************************************************************/
