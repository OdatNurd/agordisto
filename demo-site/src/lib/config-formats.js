/******************************************************************************/


/* The list of configuratin files that we can populatw by default. */
export const FORMATS = {
  yaml: { label: 'YAML (.yaml)', filename: 'config.yaml' },
  json: { label: 'JSON (.json)', filename: 'config.json' },
  json5: { label: 'JSON5 (.json5)', filename: 'config.json5' },
};

/* The default configuration type. */
export const DEFAULT_CONFIG_FORMAT = 'json5';

/* The default options for the load type of the configuraton. */
export const DEFAULT_LOAD_OPTIONS = {
  strict: 'error',
  parseCli: true,
  expandEnv: false,
};

/* The defaults for the various load controls in the workspace. */
export const DEFAULT_LOAD_INPUTS = {
  dotenvEnabled: true,
  dotenvName: '.env',
  dotenvContent: '',
  configEnabled: true,
  configFormat: DEFAULT_CONFIG_FORMAT,
  configContent: '',
  cliText: '',
  parseCli: DEFAULT_LOAD_OPTIONS.parseCli,
  strict: DEFAULT_LOAD_OPTIONS.strict,
  expandEnv: DEFAULT_LOAD_OPTIONS.expandEnv,
};


/******************************************************************************/


/* Return a supported config format, or the default if the value is unknown. */
export function configFormatFor(format) {
  return typeof format === 'string' && Object.hasOwn(FORMATS, format) === true
    ? format
    : DEFAULT_CONFIG_FORMAT;
}


/******************************************************************************/


/* Return the file name used for a config format. */
export function configFilename(format) {
  return FORMATS[configFormatFor(format)].filename;
}


/******************************************************************************/
