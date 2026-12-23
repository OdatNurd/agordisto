export { DEFAULT_CONFIG_FORMAT, DEFAULT_LOAD_OPTIONS, FORMATS } from './config-formats.js';


/******************************************************************************/


// The default schema code: the README App Config example, adapted for the demo
// with a closure for configDir and no imports.
export const DEFAULT_SCHEMA_CODE = `const configDir = getOsConfigDir('my-app');

return defineConfig({
  storageFile: {
    doc: 'Full path to the persistent storage file',
    type: 'string',
    default: () => resolve(configDir, 'storage.json'),
  },

  port: {
    doc: 'Port the web server listens on',
    type: 'port',
    env: 'PORT',
    arg: 'port',
    short: 'p',
    default: 3000,
  },

  logging: {
    level: {
      doc: 'Server logging level',
      type: 'enum',
      values: ['error', 'warn', 'info', 'debug'],
      env: 'LOG_LEVEL',
      arg: 'log-level',
      default: 'info',
    },
  },

  apiKey: {
    doc: 'API key for the upstream service',
    type: 'string',
    env: 'API_KEY',
    sensitive: true,
    nullable: true,
    default: null,
  },
});

// The demo calls load() automatically; no config.load() call is needed here.
`;


/******************************************************************************/


// The schema code for the JSON and YAML examples.
const LAYERED_SCHEMA_CODE = `return defineConfig({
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
export const EMPTY_SCHEMA_CODE = `// Add fields to defineConfig().
return defineConfig({
  // name: {
  //   type: 'string',
  //   default: 'hello',
  //   env: 'GREETING',
  //   doc: 'The greeting',
  //   //sensitive: false
  // },
});
`;


/******************************************************************************/


// The default environment rows: none, so the config file and .env show through.
export const DEFAULT_ENV_ROWS = [];


/******************************************************************************/


// The default .env file for the App Config example.
export const DEFAULT_DOTENV = `# Values in this .env file override the config file.
# Add PORT or LOG_LEVEL here to override the config file values.
API_KEY=demo-secret-key
`;


/******************************************************************************/


// The default configuration file in JSON5 format.
export const DEFAULT_CONFIG_TEXT = `// JSON5 supports comments, unquoted keys and trailing commas.
{
  port: 8080,
  logging: {
    level: 'debug',
  },
}
`;


/******************************************************************************/


// The default command line is empty.
export const DEFAULT_CLI_TEXT = '';


/******************************************************************************/


// The environment rows for the JSON and YAML examples.
const JSON_ENV_ROWS = [
  { name: 'PORT', value: '8080' },
];


/******************************************************************************/


// The .env file for the JSON example.
const JSON_DOTENV = `# Values in this .env file override process.env.
API_KEY=demo-secret-key
TIMEOUT=45s
TAGS=json5,dotenv,layers
`;


/******************************************************************************/


// The configuration file for the JSON example.
const JSON_CONFIG_TEXT = `// JSON5 supports comments, unquoted keys and trailing commas.
{
  app: {
    // The name of the application.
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


// The command line for the JSON and YAML examples.
const JSON_CLI_TEXT = '--name "From the command line" --debug';


/******************************************************************************/


// The configuration file for the YAML example.
const YAML_CONFIG_TEXT = `# YAML works out of the box.
app:
  # The name of the application.
  name: From config file
server:
  host: 10.0.0.5
debug: false
timeout: 1m
`;


/******************************************************************************/


// The .env file for the YAML example.
const YAML_DOTENV = `# Values in this .env file override process.env.
API_KEY=demo-secret-key
TIMEOUT=45s
TAGS=yaml,dotenv,layers
`;


/******************************************************************************/


// The schema code for the custom type example. The size type accepts text such
// as 2mb from any layer, stores a byte count, and checks every layer with
// validate().
const CUSTOM_TYPE_SCHEMA_CODE = `// Register a custom type; turn textual sizes into a byte count.
const SIZE_UNITS = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 };

registerType('size', {
  coerce(value) {
    if (typeof value !== 'string') {
      return value;
    }

    const match = /^(\\d+(?:\\.\\d+)?)\\s*(b|kb|mb|gb)$/i.exec(value.trim());
    if (match === null) {
      return value;
    }

    return Math.round(Number(match[1]) * SIZE_UNITS[match[2].toLowerCase()]);
  },

  validate(value) {
    if (Number.isSafeInteger(value) === false || value < 0) {
      return 'expected a byte size such as 512kb or 2mb, or a byte count such as 65536';
    }

    return true;
  },
});

return defineConfig({
  uploads: {
    maxSize: {
      type: 'size',
      default: 5 * 1024 * 1024,
      env: 'UPLOAD_MAX_SIZE',
      arg: 'max-size',
      short: 'm',
      doc: 'Largest upload in bytes. The environment panel sets this to 6mb.',
    },
    previewSize: {
      type: 'size',
      default: 256 * 1024,
      env: 'PREVIEW_SIZE',
      doc: 'Preview image size in bytes. The .env file sets this to 512kb.',
    },
    iconSize: {
      type: 'size',
      default: 32 * 1024,
      doc: 'Icon size in bytes. The config file sets this to "64kb".',
    },
    chunkSize: {
      type: 'size',
      default: 1024 * 1024,
      arg: 'chunk-size',
      short: 'c',
      doc: 'Chunk size in bytes. The command line sets this to 2mb.',
    },
  },
});
`;


/******************************************************************************/


// The .env file for the custom type example.
const CUSTOM_TYPE_DOTENV = `# Values in this .env file override process.env.
# PREVIEW_SIZE is text; the custom size type turns it into bytes.
PREVIEW_SIZE=512kb
`;


/******************************************************************************/


// The configuration file for the custom type example.
const CUSTOM_TYPE_CONFIG_TEXT = `// JSON5 supports comments, unquoted keys and trailing commas.
{
  uploads: {
    // A size can be a byte count like 65536, or text like "64kb".
    iconSize: "64kb",
  },
}
`;


/******************************************************************************/


// The schema code for the dynamic paths example. Dynamic defaults call
// getOsConfigDir() to root paths in the OS config folder and resolve() to
// build platform-correct child folders, files and a URL from other fields.
const DYNAMIC_PATHS_SCHEMA_CODE = `// Windows default folders start with a drive letter; POSIX folders start with
// a slash. Resolving against another root proves a path is not relative.
const windowsPaths = getOsConfigDir('agordisto-demo').startsWith('/') === false;
const otherRoot = windowsPaths === true ? 'D:\\\\' : '/';
// True when a path is a complete absolute folder on the simulated platform.
const isAbsolutePath = value => value !== '' && resolve(value) === resolve(otherRoot, value);

return defineConfig({
  app: {
    name: {
      type: 'string',
      default: 'Dynamic Paths Demo',
      env: 'APP_NAME',
      arg: 'name',
      doc: 'Used in the derived storage file name.',
    },
  },
  paths: {
    configDir: {
      type: 'string',
      env: 'APP_CONFIG_DIR',
      arg: 'config-dir',
      default: () => getOsConfigDir('agordisto-demo'),
      validate: value => isAbsolutePath(value) ? true : 'expected a complete absolute folder path',
      doc: 'Root folder from getOsConfigDir(). Override it and the child paths follow.',
    },
    cacheDir: {
      type: 'string',
      default: ({ get }) => resolve(get('paths.configDir'), 'cache'),
      doc: 'Folder built from the config folder.',
    },
    logFile: {
      type: 'string',
      default: ({ get }) => resolve(get('paths.configDir'), 'logs', 'app.log'),
      doc: 'File built from the config folder.',
    },
    storageFile: {
      type: 'string',
      default: ({ get }) => {
        const name = get('app.name').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        return resolve(get('paths.cacheDir'), 'data', (name || 'app') + '.json');
      },
      doc: 'File built from the cache folder and the app name.',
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
    url: {
      type: 'url',
      default: ({ get }) => \`http://\${get('server.host')}:\${get('server.port')}\`,
      doc: 'Another dynamic default, built from host and port.',
    },
  },
});
`;


/******************************************************************************/


// The .env file for the dynamic paths example.
const DYNAMIC_PATHS_DOTENV = `# Set APP_CONFIG_DIR to an absolute folder path to see the paths change.
# Use /srv/agordisto-demo on Linux or macOS, or C:\\srv\\agordisto-demo on
# Windows. Set it here, in the environment panel, or pass --config-dir.
`;


/******************************************************************************/


// The configuration file for the dynamic paths example.
const DYNAMIC_PATHS_CONFIG_TEXT = `// The file sets app.name and server.host. Dynamic defaults use them.
{
  app: {
    name: 'Dynamic Paths Demo',
  },
  server: {
    host: '127.0.0.1',
  },
}
`;


/******************************************************************************/


// The schema code for the env naming example. envPrefix adds DEMO_ to every env
// name; the infer sentinel derives the rest of the name from the path.
const ENV_NAMING_SCHEMA_CODE = `// envPrefix adds DEMO_ to every env name. The infer sentinel
// derives a name from the field path, so server.port becomes SERVER_PORT.
return defineConfig(
  { envPrefix: 'DEMO_' },
  {
    app: {
      name: {
        type: 'string',
        default: 'Env Naming Demo',
        doc: 'No env name, so no environment variable is read.',
      },
    },
    server: {
      port: {
        type: 'port',
        default: 3000,
        env: infer,
        doc: 'Inferred env name: DEMO_SERVER_PORT.',
      },
    },
    logging: {
      level: {
        type: 'enum',
        values: ['info', 'debug'],
        default: 'info',
        env: infer,
        doc: 'Inferred env name: DEMO_LOGGING_LEVEL.',
      },
    },
    api: {
      key: {
        type: 'string',
        env: 'API_KEY',
        sensitive: true,
        nullable: true,
        default: null,
        doc: 'The explicit env API_KEY is read as DEMO_API_KEY.',
      },
    },
  }
);
`;


// The .env file for the env naming example.
const ENV_NAMING_DOTENV = `# envPrefix applies to explicit and inferred names alike.
DEMO_API_KEY=demo-secret-key
`;


/******************************************************************************/


// The schema code for the custom parser example. registerParser() adds the INI
// format; the parser turns sections into groups and typed text into values.
const CUSTOM_PARSER_SCHEMA_CODE = `// Parse the value of an item from an .ini file.
function parseIniValue(text) {
  if (text.length >= 2 &&
      ((text.startsWith('"') && text.endsWith('"')) ||
       (text.startsWith("'") && text.endsWith("'")))) {
    return text.slice(1, -1);
  }

  if (text === 'true') {
    return true;
  }

  if (text === 'false') {
    return false;
  }

  if (/^-?\\d+(?:\\.\\d+)?$/.test(text) === true) {
    return Number(text);
  }

  return text;
}

// Parse the given text as an .ini file
function parseIni(text) {
  const root = Object.create(null);
  let group = root;

  const lines = text.split(/\\r?\\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    const line = raw.trim();
    if (line === '' || line.startsWith('#') || line.startsWith(';')) {
      continue;
    }

    const indent = raw.length - raw.trimStart().length;
    const header = /^\\[([^\\]]*)\\]$/.exec(line);
    if (header !== null) {
      const section = header[1].trim();
      if (section === '') {
        throw parserError('empty section name', { line: index + 1, column: indent + 1 });
      }

      if (Object.hasOwn(root, section) === false) {
        root[section] = Object.create(null);
      }

      group = root[section];
      continue;
    }

    const equals = raw.indexOf('=');
    if (equals === -1) {
      throw parserError('expected "key = value" or "[section]"', {
        line: index + 1,
        column: indent + 1,
      });
    }

    const key = raw.slice(0, equals).trim();
    if (key === '') {
      throw parserError('missing key name', { line: index + 1, column: indent + 1 });
    }

    group[key] = parseIniValue(raw.slice(equals + 1).trim());
  }

  return root;
}

// Register a custom parser for .ini files
registerParser('ini', parseIni);

return defineConfig({
  app: {
    name: {
      type: 'string',
      default: 'INI Demo',
      env: 'APP_NAME',
      doc: 'From [app] in config.ini.',
    },
    port: {
      type: 'port',
      default: 3000,
      env: 'PORT',
      arg: 'port',
      short: 'p',
      doc: 'From [app] in config.ini. The parser stores 4100 as a number.',
    },
    debug: {
      type: 'boolean',
      default: false,
      env: 'DEBUG',
      doc: 'From [app] in config.ini, as true or false.',
    },
  },
  features: {
    theme: {
      type: 'enum',
      values: ['light', 'dark'],
      default: 'light',
      doc: 'From [features] in config.ini.',
    },
    beta: {
      type: 'boolean',
      default: false,
      doc: 'From [features] in config.ini.',
    },
    max_uploads: {
      type: 'integer',
      min: 1,
      max: 100,
      default: 5,
      doc: 'From [features] in config.ini. The parser turns 12 into a number.',
    },
  },
});
`;


/******************************************************************************/


// The .env file for the custom parser example.
const CUSTOM_PARSER_DOTENV = `# The custom parser sample reads its values from config.ini
# in this example.
`;


/******************************************************************************/


// The configuration file for the custom parser example.
const CUSTOM_PARSER_CONFIG_TEXT = `; The call to registerParser() adds this INI format. Sections become groups,
; Numbers and true/false become typed values for the schema fields.
[app]
name = Custom Parser Demo
port = 4100
debug = true

[features]
theme = dark
beta = false
max_uploads = 12
`;


/******************************************************************************/


/* All baked-in samples, in the order that the saved-items menu lists them.
 * Each sample carries the input values that differ from the default inputs.
 *
 * WARNING: never change or remove a key in this object. A saved item stores
 * its key in its `sample` field in local storage. A changed key would make an
 * existing save lose its link to the sample, so a "Load ..." command would
 * make a second save instead of reusing it. Add a new key for a new sample.
 * Names, descriptions and inputs may change freely. */
export const SAMPLES = {
  // The App Config sample uses the default inputs unchanged.
  appConfig: {
    name: 'App Config Example',
    description: 'The README app config with matching config and .env inputs.',
    inputs: {},
  },
  json: {
    name: 'JSON Example',
    description: 'Example schema with JSON config  file',
    inputs: {
      schemaCode: LAYERED_SCHEMA_CODE,
      envRows: JSON_ENV_ROWS,
      dotenvContent: JSON_DOTENV,
      configContent: JSON_CONFIG_TEXT,
      cliText: JSON_CLI_TEXT,
    },
  },
  yaml: {
    name: 'YAML Example',
    description: 'Example schema with YAML config file',
    inputs: {
      schemaCode: LAYERED_SCHEMA_CODE,
      envRows: JSON_ENV_ROWS,
      dotenvContent: YAML_DOTENV,
      configFormat: 'yaml',
      configContent: YAML_CONFIG_TEXT,
      cliText: JSON_CLI_TEXT,
    },
  },
  customType: {
    name: 'Custom Type Example',
    description: 'Example of a custom configuration value type',
    inputs: {
      schemaCode: CUSTOM_TYPE_SCHEMA_CODE,
      envRows: [
        { name: 'UPLOAD_MAX_SIZE', value: '6mb' },
      ],
      dotenvContent: CUSTOM_TYPE_DOTENV,
      configContent: CUSTOM_TYPE_CONFIG_TEXT,
      cliText: '--chunk-size 2mb',
    },
  },
  customParser: {
    name: 'Custom Parser Example',
    description: 'Example of a custom INI parser.',
    inputs: {
      schemaCode: CUSTOM_PARSER_SCHEMA_CODE,
      envRows: [],
      dotenvContent: CUSTOM_PARSER_DOTENV,
      configFormat: 'ini',
      configContent: CUSTOM_PARSER_CONFIG_TEXT,
      cliText: '',
    },
  },
  dynamicPaths: {
    name: 'Dynamic Paths Example',
    description: 'Paths rooted by getOsConfigDir() plus a dynamic URL.',
    inputs: {
      schemaCode: DYNAMIC_PATHS_SCHEMA_CODE,
      envRows: [
        { name: 'PORT', value: '8080' },
      ],
      dotenvContent: DYNAMIC_PATHS_DOTENV,
      configContent: DYNAMIC_PATHS_CONFIG_TEXT,
      cliText: '',
    },
  },
  envNaming: {
    name: 'Env Naming Example',
    description: 'Example of envPrefix and inferred environment variable names.',
    inputs: {
      schemaCode: ENV_NAMING_SCHEMA_CODE,
      envRows: [
        { name: 'DEMO_SERVER_PORT', value: '4100' },
        { name: 'DEMO_LOGGING_LEVEL', value: 'debug' },
      ],
      dotenvContent: ENV_NAMING_DOTENV,
      configEnabled: false,
      configContent: '',
      cliText: '',
    },
  },
};


/******************************************************************************/
