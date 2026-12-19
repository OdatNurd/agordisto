/******************************************************************************/


/* The configuration file formats that the demo can name. YAML, JSON and JSON5
 * have built-in parsers; INI is here for the custom parser sample. The editor
 * language picks the syntax highlighting in the config file editor. */
export const FORMATS = {
  yaml: { label: 'YAML (.yaml)', filename: 'config.yaml', editorLanguage: 'yaml' },
  json: { label: 'JSON (.json)', filename: 'config.json', editorLanguage: 'json5' },
  json5: { label: 'JSON5 (.json5)', filename: 'config.json5', editorLanguage: 'json5' },
  ini: { label: 'INI (.ini)', filename: 'config.ini', editorLanguage: 'ini', parserExtension: '.ini' },
};

/* The default configuration type. */
export const DEFAULT_CONFIG_FORMAT = 'json5';

/* The default options for loading configuration. */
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
  // Unknown or missing format names fall back to the default.
  return typeof format === 'string' && Object.hasOwn(FORMATS, format) === true
    ? format
    : DEFAULT_CONFIG_FORMAT;
}


/******************************************************************************/


/* Return the file name used for a config format. */
export function configFilename(format) {
  // Resolve the format first so unknown names still produce a filename.
  return FORMATS[configFormatFor(format)].filename;
}


/******************************************************************************/
