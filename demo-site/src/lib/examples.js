import { DEFAULT_CONFIG_FORMAT } from './config-formats.js';

export { DEFAULT_CONFIG_FORMAT, DEFAULT_LOAD_OPTIONS, FORMATS } from './config-formats.js';


/******************************************************************************/


// The default schema code.
export const DEFAULT_SCHEMA_CODE = `return defineConfig({
  app: {
    name: {
      type: 'string',
      default: 'Agordisto Demo',
      env: 'APP_NAME',
      arg: 'name',
      doc: 'Name shown in the greeting.',
    },
  },
  server: {
    host: {
      type: 'ip',
      default: '127.0.0.1',
      env: 'HOST',
      arg: 'host',
      doc: 'Address the server binds to.',
    },
    port: {
      type: 'port',
      default: 3000,
      env: 'PORT',
      arg: 'port',
      short: 'p',
      doc: 'TCP port for the server.',
    },
  },
  debug: {
    type: 'boolean',
    default: false,
    env: 'DEBUG',
    arg: 'debug',
    short: 'd',
    doc: 'Turn on verbose debug output.',
  },
  timeout: {
    type: 'duration',
    default: '30s',
    env: 'TIMEOUT',
    doc: 'How long to wait for a request.',
  },
  tags: {
    type: 'array',
    items: 'string',
    default: ['demo'],
    env: 'TAGS',
    doc: 'Labels attached to this run.',
  },
  api_key: {
    type: 'string',
    required: true,
    sensitive: true,
    env: 'API_KEY',
    arg: 'api-key',
    doc: 'A required secret. Results show it redacted.',
  },
  greeting: {
    type: 'string',
    default: ({ get }) => \`Hello from \${get('app.name')}\`,
    doc: 'A dynamic default that reads another field.',
  },
});
`;


/******************************************************************************/


// The empty schema code.
export const EMPTY_SCHEMA_CODE = `// Add fields to defineConfig(), or start from the example.
return defineConfig({
  // name: { type: 'string', default: 'hello' },
});
`;


/******************************************************************************/


// The default environment.
export const DEFAULT_ENV_ROWS = [
  { name: 'PORT', value: '8080' },
];


/******************************************************************************/


// The default .env file for the JSON example.
export const DEFAULT_DOTENV = `# Values in this .env file sit below the environment panel.
API_KEY=demo-secret-key
TIMEOUT=45s
TAGS=json5,dotenv,layers
`;


/******************************************************************************/


// The default configuraton file in JSON format.
export const DEFAULT_CONFIG_TEXT = `// JSON5 supports comments, unquoted keys and trailing commas.
{
  app: {
    name: 'From config file',
  },
  server: {
    host: '10.0.0.5',
  },
  debug: false,
  timeout: '1m',
}
`;


/******************************************************************************/


// The default configuration file in yaml format.
const YAML_CONFIG_TEXT = `# YAML works out of the box, with the same keys as the JSON5 sample.
app:
  name: From config file
server:
  host: 10.0.0.5
debug: false
timeout: 1m
`;


/******************************************************************************/


// The default .env file for the yaml example.
const YAML_DOTENV = `# Values in this .env file sit below the environment panel.
API_KEY=demo-secret-key
TIMEOUT=45s
TAGS=yaml,dotenv,layers
`;


/******************************************************************************/


// Our list of samples.
export const SAMPLES = {
  json: {
    name: 'JSON Example',
    dotenvContent: DEFAULT_DOTENV,
    configFormat: DEFAULT_CONFIG_FORMAT,
    configContent: DEFAULT_CONFIG_TEXT,
  },
  yaml: {
    name: 'YAML Example',
    dotenvContent: YAML_DOTENV,
    configFormat: 'yaml',
    configContent: YAML_CONFIG_TEXT,
  },
};


/******************************************************************************/


// The default cli command line.
export const DEFAULT_CLI_TEXT = '--name "From the command line" --debug';


/******************************************************************************/
