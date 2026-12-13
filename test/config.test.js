import { aegis, $ } from '@axel669/aegis';

import { ConfigValidationError, defineConfig } from '../lib/index.js';
import { caught } from './aegis_setup.js';
import { isolatedOptions, removeDir, tempDir, writeFile } from './helpers.js';


/******************************************************************************/


export const name = 'Configuration Engine';


const dir = tempDir('config');

writeFile(dir, 'app.json5', "{ value: 'file', baseDir: '/from-file' }");
writeFile(dir, 'runtime.json5', "{ configDir: '/from-file' }");
writeFile(dir, 'nested.json5', "{ app: { configDir: '/from-file' } }");
writeFile(dir, '.env', 'APP_VALUE=dotenv\n');


const schema = {
  value: { type: 'string', env: 'APP_VALUE', arg: 'value', default: 'default' },
  baseDir: {
    type: 'string',
    default: ({ context }) => context.baseDir ?? '/base',
  },
  configDir: {
    type: 'string',
    env: 'APP_CONFIG_DIR',
    arg: 'config-dir',
    default: ({ get }) => `${get('baseDir')}/conf`,
  },
  storageFile: {
    type: 'string',
    default: ({ get }) => `${get('configDir')}/storage.json`,
  },
};


const load = (options = {}) => defineConfig(schema).load(isolatedOptions({
  cwd: dir,
  files: [],
  ...options,
}));


/******************************************************************************/


/* Each layer beats the one below it, and set() beats them all. */
aegis.test`Precedence`(() => {
  const base = load();

  // With no other layer the default is used and recorded.
  $.check`the default is the last resort`(
    $.eq(base.get('value'), 'default'),
    $.eq(base.source('value'), 'default')
  );

  const file = load({ files: ['app.json5'] });

  // A value in a file wins over the default.
  $.check`a file beats the default`(
    $.eq(file.get('value'), 'file'),
    $.eq(file.source('value'), 'file:app.json5')
  );

  const dotenv = load({ files: ['app.json5'], envFiles: '.env' });

  // A dotenv value wins over a file value.
  $.check`a .env file beats a configuration file`(
    $.eq(dotenv.get('value'), 'dotenv'),
    $.eq(dotenv.source('value'), 'env:APP_VALUE')
  );

  const shell = load({
    files: ['app.json5'],
    envFiles: '.env',
    env: { APP_VALUE: 'process' },
  });

  // The real environment wins over a dotenv file.
  $.check`the environment beats a .env file`(
    $.eq(shell.get('value'), 'process'),
    $.eq(shell.source('value'), 'env:APP_VALUE')
  );

  const commandLine = load({
    files: ['app.json5'],
    envFiles: '.env',
    env: { APP_VALUE: 'process' },
    argv: ['--value', 'cli'],
  });

  // argv wins over the environment.
  $.check`the command line beats the environment`(
    $.eq(commandLine.get('value'), 'cli'),
    $.eq(commandLine.source('value'), 'cli:--value')
  );

  commandLine.set('value', 'set');

  // set() wins over every layer.
  $.check`set beats the command line`(
    $.eq(commandLine.get('value'), 'set'),
    $.eq(commandLine.source('value'), 'set')
  );
});


/******************************************************************************/


/* A key that holds undefined is not a layer. */
aegis.test`Undefined Environment Values`(() => {
  const config = defineConfig({
    port: { type: 'port', env: 'PORT', default: 3000 },
  }).load(isolatedOptions({ env: { PORT: undefined } }));

  // The default is used, because the key holds no value.
  $.check`an undefined environment value is not a value`(
    $.eq(config.get('port'), 3000),
    $.eq(config.source('port'), 'default')
  );

  const nullable = defineConfig({
    port: { type: 'port', env: 'PORT', nullable: true },
  }).load(isolatedOptions({ env: { PORT: undefined } }));

  // A nullable field is null, not undefined.
  $.check`an undefined environment value leaves a nullable field null`(
    $.eq(nullable.get('port'), null),
    $.eq(nullable.source('port'), 'default')
  );
});


/******************************************************************************/


/* A default may read the context and the fields before it. */
aegis.test`Dynamic Defaults`(() => {
  const context = load({ context: { baseDir: '/app' } });

  // The context reaches a default.
  $.check`a context value is available to a default`(
    $.eq(context.get('baseDir'), '/app'),
    $.eq(context.get('configDir'), '/app/conf'),
    $.eq(context.get('storageFile'), '/app/conf/storage.json')
  );

  // A computed default is recorded as dynamic.
  $.check`a dynamic default records its source`(
    $.eq(context.source('configDir'), 'dynamic'),
    $.eq(context.source('storageFile'), 'dynamic')
  );

  const file = load({ files: ['app.json5'] });

  // A file value feeds the defaults that read it.
  $.check`a file value cascades through the defaults`(
    $.eq(file.get('baseDir'), '/from-file'),
    $.eq(file.get('configDir'), '/from-file/conf')
  );

  const environment = load({ env: { APP_CONFIG_DIR: '/env/conf' } });

  // An environment value feeds the defaults that read it.
  $.check`an environment value cascades`(
    $.eq(environment.get('configDir'), '/env/conf'),
    $.eq(environment.get('storageFile'), '/env/conf/storage.json'),
    $.eq(environment.source('configDir'), 'env:APP_CONFIG_DIR')
  );

  const commandLine = load({ argv: ['--config-dir', '/cli/conf'] });

  // An argv value feeds the defaults that read it.
  $.check`a command line value cascades`(
    $.eq(commandLine.get('configDir'), '/cli/conf'),
    $.eq(commandLine.get('storageFile'), '/cli/conf/storage.json')
  );

  const changed = load();
  changed.set('baseDir', '/new');

  // set() recomputes the fields that depend on it.
  $.check`set recomputes the defaults that depend on it`(
    $.eq(changed.get('configDir'), '/new/conf'),
    $.eq(changed.get('storageFile'), '/new/conf/storage.json')
  );
});


/******************************************************************************/


/* A default runs only when no layer supplies the value. */
aegis.test`Dynamic Default Evaluation`(() => {
  let calls = 0;

  const config = defineConfig({
    value: {
      type: 'string',
      env: 'VALUE',
      default: () => {
        calls += 1;
        return 'dynamic';
      },
    },
  }).load(isolatedOptions({ env: { VALUE: 'env' } }));

  // A value from the environment stops the default from running.
  $.check`a default is not evaluated when a layer supplies a value`(
    $.eq(config.get('value'), 'env'),
    $.eq(calls, 0),
    $.eq(config.source('value'), 'env:VALUE')
  );
});


/******************************************************************************/


/* A runtime field comes from the load context and from no other layer. */
aegis.test`Runtime Fields`(() => {
  const runtimeSchema = {
    configDir: {
      type: 'string',
      runtime: true,
      default: ({ context }) => context.configDir,
    },
    storageFile: {
      type: 'string',
      default: ({ get }) => `${get('configDir')}/storage.json`,
    },
  };

  const loadRuntime = (options = {}) => defineConfig(runtimeSchema).load(isolatedOptions({
    cwd: dir,
    files: [],
    ...options,
  }));

  const config = loadRuntime({ context: { configDir: '/ctx' } });

  // The default supplies the value, and the derived field follows it.
  $.check`a runtime field takes its value from the context`(
    $.eq(config.get('configDir'), '/ctx'),
    $.eq(config.source('configDir'), 'dynamic'),
    $.eq(config.get('storageFile'), '/ctx/storage.json')
  );

  const fromEnv = loadRuntime({
    context: { configDir: '/ctx' },
    envFiles: '.env',
    env: { configDir: '/env' },
  });

  // A variable with the same spelling cannot supply the value.
  $.check`a runtime field ignores the environment`(
    $.eq(fromEnv.get('configDir'), '/ctx'),
    $.eq(fromEnv.source('configDir'), 'dynamic')
  );

  const fileError = caught(() => loadRuntime({
    context: { configDir: '/ctx' },
    files: ['runtime.json5'],
  }));

  // A file value is reported rather than silently losing to the context.
  $.check`a file cannot set a runtime field`(
    $.instanceof(fileError, ConfigValidationError),
    $.eq(fileError.errors.length, 1),
    $.eq(fileError.errors[0].path, 'configDir'),
    $.eq(fileError.errors[0].source, 'file:runtime.json5'),
    $.eq(fileError.errors[0].code, 'runtime'),
    $.eq(fileError.errors[0].message, 'a runtime field cannot be set from a file')
  );

  // The file error is not an unknown key, so strict does not soften it.
  $.check`a file value is refused whatever strict says`(
    $.eq(
      caught(() => loadRuntime({
        context: { configDir: '/ctx' },
        files: ['runtime.json5'],
        strict: 'warn',
      })).errors?.[0].code,
      'runtime'
    ),
    $.eq(
      caught(() => loadRuntime({
        context: { configDir: '/ctx' },
        files: ['runtime.json5'],
        strict: 'ignore',
      })).errors?.[0].code,
      'runtime'
    )
  );

  // The guard works at any depth, not only at the top level.
  const nestedError = caught(() => defineConfig({
    app: {
      configDir: { type: 'string', runtime: true, default: ({ context }) => context.configDir },
    },
  }).load(isolatedOptions({
    cwd: dir,
    files: ['nested.json5'],
    context: { configDir: '/ctx' },
  })));

  $.check`a file cannot set a nested runtime field`(
    $.eq(nestedError.errors[0].path, 'app.configDir'),
    $.eq(nestedError.errors[0].source, 'file:nested.json5'),
    $.eq(nestedError.errors[0].code, 'runtime')
  );

  // set() refuses the field and leaves the derived value alone.
  $.check`set refuses a runtime field`(
    $.throwsMessage(
      () => config.set('configDir', '/set'),
      "'configDir' is a runtime field; it cannot be set"
    ),
    $.throwsMessage(
      () => config.set('configDir', undefined),
      "'configDir' is a runtime field; it cannot be set"
    ),
    $.eq(config.get('configDir'), '/ctx'),
    $.eq(config.get('storageFile'), '/ctx/storage.json')
  );

  // A runtime default that produces nothing follows the required rule.
  const missing = caught(() => loadRuntime());
  const optional = defineConfig({
    configDir: { type: 'string', runtime: true, required: false, default: () => undefined },
  }).load(isolatedOptions());

  $.check`a runtime default that produces nothing is missing`(
    $.instanceof(missing, ConfigValidationError),
    $.eq(missing.errors[0].path, 'configDir'),
    $.eq(missing.errors[0].code, 'missing'),
    $.eq(optional.get('configDir'), undefined)
  );

  const [runtimeInfo, plainInfo] = config.describe();

  // describe() marks the field so a help or file generator can skip it.
  $.check`describe marks a runtime field`(
    $.eq(runtimeInfo.path, 'configDir'),
    $.eq(runtimeInfo.runtime, true),
    $.eq(plainInfo.path, 'storageFile'),
    $.eq(plainInfo.runtime, false)
  );
});


/******************************************************************************/


/* A default function can fail in ways that stop the load. */
aegis.test`Dynamic Default Errors`(() => {
  const cycle = caught(() => defineConfig({
    a: { type: 'string', default: ({ get }) => get('b') },
    b: { type: 'string', default: ({ get }) => get('a') },
  }).load(isolatedOptions()));

  // Two fields that read each other name the chain.
  $.check`a cycle names the exact chain`(
    $.eq(cycle.message, 'circular dynamic default: a -> b -> a'),
    $.eq(cycle instanceof ConfigValidationError, false)
  );

  const self = caught(() => defineConfig({
    a: { type: 'string', default: ({ get }) => get('a') },
  }).load(isolatedOptions()));

  // A field that reads itself is a cycle.
  $.check`a self reference is a cycle`(
    $.eq(self.message, 'circular dynamic default: a -> a')
  );

  const unknown = caught(() => defineConfig({
    a: { type: 'string', default: ({ get }) => get('nope') },
  }).load(isolatedOptions()));

  // An unknown field name is refused.
  $.check`a default cannot read a key that is not in the schema`(
    $.eq(unknown.message, "no configuration field named 'nope'")
  );

  const group = caught(() => defineConfig({
    group: { inner: { type: 'string', default: 'x' } },
    a: { type: 'string', default: ({ get }) => get('group') },
  }).load(isolatedOptions()));

  // get() needs a field, not a group.
  $.check`a default cannot read a group`(
    $.eq(group.message, "'group' is a group; use a field path")
  );

  const badPath = caught(() => defineConfig({
    a: { type: 'string', default: ({ get }) => get(3) },
  }).load(isolatedOptions()));

  // A non-string path is a TypeError.
  $.check`a default must give get a string path`(
    $.eq(badPath instanceof TypeError, true),
    $.eq(badPath.message, 'a field path must be a non-empty string')
  );

  const missing = caught(() => defineConfig({
    a: { type: 'string', default: () => undefined },
  }).load(isolatedOptions()));

  // undefined from a default counts as missing.
  $.check`a default that produces nothing is missing`(
    $.instanceof(missing, ConfigValidationError),
    $.eq(missing.errors[0].path, 'a'),
    $.eq(missing.errors[0].code, 'missing'),
    $.eq(missing.errors[0].message, 'required value is missing')
  );

  const nullable = defineConfig({
    a: { type: 'string', nullable: true, default: () => undefined },
  }).load(isolatedOptions());

  // A nullable field takes null instead.
  $.check`a nullable field with no produced value is null`(
    $.eq(nullable.get('a'), null)
  );

  const thrown = caught(() => defineConfig({
    a: {
      type: 'string',
      default: () => {
        throw new Error('default exploded');
      },
    },
  }).load(isolatedOptions()));

  // An error from a default reaches the caller.
  $.check`a throwing default stops the load`(
    $.eq(thrown.message, 'default exploded'),
    $.eq(thrown instanceof ConfigValidationError, false)
  );
});


/******************************************************************************/


/* Every field with no value is reported in one error. */
aegis.test`Missing Values`(() => {
  const error = caught(() => defineConfig({
    alpha: { type: 'string', required: true },
    beta: { type: 'integer', env: 'BETA', required: true },
    gamma: { type: 'boolean', arg: 'gamma', required: true },
  }).load(isolatedOptions()));

  // Three required fields give three errors, in schema order.
  $.check`every missing field is reported`(
    $.instanceof(error, ConfigValidationError),
    $.eq(error.errors.length, 3),
    $.deepEquals(error.errors.map(entry => entry.path), ['alpha', 'beta', 'gamma']),
    $.deepEquals(error.errors.map(entry => entry.code), ['missing', 'missing', 'missing'])
  );

  // Each error names its layer.
  $.check`a missing field names where it should have come from`(
    $.deepEquals(error.errors.map(entry => entry.source), ['default', 'env:BETA', 'cli:--gamma'])
  );

  // The message lists every field on its own line.
  $.check`the report is multi-line and names every field`(
    $.eq(error.message.startsWith('Configuration validation failed (3 errors):'), true),
    $.eq(error.message.includes('- alpha [default]: required value is missing'), true),
    $.eq(error.message.includes('- beta [env:BETA]: required value is missing'), true),
    $.eq(error.message.includes('- gamma [cli:--gamma]: required value is missing'), true)
  );

  // The error and its entries cannot be changed.
  $.check`the error entries are frozen`(
    $.eq(Object.isFrozen(error.errors), true),
    $.eq(Object.isFrozen(error.errors[0]), true)
  );

  const single = caught(() => defineConfig({
    only: { type: 'string', required: true },
  }).load(isolatedOptions()));

  // One error uses the singular word.
  $.check`a single error reads as singular`(
    $.eq(single.message.split('\n')[0], 'Configuration validation failed (1 error):')
  );
});


/******************************************************************************/


/* What a field gives when it is optional or nullable and has no value. */
aegis.test`Optional and Nullable`(() => {
  const optional = defineConfig({
    maybe: { type: 'string', required: false },
  }).load(isolatedOptions());

  // An optional field is undefined and left out of a dump.
  $.check`an optional field with no value is undefined`(
    $.eq(optional.get('maybe'), undefined),
    $.eq(optional.has('maybe'), true),
    $.eq(Object.hasOwn(optional.dump(), 'maybe'), false)
  );

  // An annotated dump also leaves out a field with no value.
  $.check`an annotated dump omits an absent optional field`(
    $.deepEquals(optional.dump({ includeSource: true }), {})
  );

  const nullable = defineConfig({
    value: { type: 'string', nullable: true },
  }).load(isolatedOptions());

  // A nullable field is null in a dump.
  $.check`a nullable field with no value is null`(
    $.eq(nullable.get('value'), null),
    $.eq(nullable.dump().value, null)
  );

  const requiredNullable = defineConfig({
    value: { type: 'string', nullable: true, required: true },
  }).load(isolatedOptions());

  // A required nullable field takes null.
  $.check`required is satisfied by null when null is allowed`(
    $.eq(requiredNullable.get('value'), null)
  );

  const defaults = defineConfig({
    off: { type: 'boolean', default: false },
    zero: { type: 'port', allowZero: true, default: 0 },
    empty: { type: 'string', default: '' },
    nothing: { type: 'string', default: null, nullable: true },
  }).load(isolatedOptions());

  // false, 0, '' and null are not treated as missing.
  $.check`falsy defaults are real defaults`(
    $.eq(defaults.get('off'), false),
    $.eq(defaults.get('zero'), 0),
    $.eq(defaults.get('empty'), ''),
    $.eq(defaults.get('nothing'), null),
    $.eq(defaults.source('off'), 'default')
  );

  const badDefault = caught(() => defineConfig({
    value: { type: 'string', default: null },
  }).load(isolatedOptions()));

  // A null default on a plain field fails.
  $.check`a null default needs a nullable field`(
    $.eq(badDefault.errors[0].message, 'expected a string, received null')
  );

  const badPort = caught(() => defineConfig({
    port: { type: 'port', default: 99999 },
  }).load(isolatedOptions()));

  // A bad default is an error on the default layer.
  $.check`a static default is validated like any other value`(
    $.eq(badPort.errors[0].source, 'default'),
    $.eq(badPort.errors[0].message, 'expected a port number between 1 and 65535, received 99999')
  );
});


/******************************************************************************/


/* set() changes one field, and a failure rolls the change back. */
aegis.test`Set`(() => {
  const config = load({ files: ['app.json5'] });

  // set() returns the same config for chaining.
  $.check`set returns the config`(
    $.eq(config.set('value', 'set'), config)
  );

  // The value and its source both change.
  $.check`set changes the value and the source`(
    $.eq(config.get('value'), 'set'),
    $.eq(config.source('value'), 'set')
  );

  const invalid = caught(() => config.set('value', 3));

  // A bad value gives a validation error from the set layer.
  $.check`an invalid set is an aggregated error`(
    $.instanceof(invalid, ConfigValidationError),
    $.eq(invalid.errors[0].path, 'value'),
    $.eq(invalid.errors[0].source, 'set')
  );

  // A failed set() changes nothing.
  $.check`an invalid set leaves the previous value in place`(
    $.eq(config.get('value'), 'set'),
    $.eq(config.source('value'), 'set')
  );

  config.set('value', undefined);

  // undefined drops the override and the file value returns.
  $.check`set with undefined removes the override`(
    $.eq(config.get('value'), 'file'),
    $.eq(config.source('value'), 'file:app.json5')
  );

  // An unknown field name is refused.
  $.check`set rejects unknown paths`(
    $.throwsMessage(() => config.set('nope', 1), "no configuration field named 'nope'")
  );

  // A group name is refused with its own message.
  $.check`set rejects a group path`(
    $.throwsMessage(
      () => defineConfig({
        group: { inner: { type: 'string', default: 'x' } },
      }).load(isolatedOptions()).set('group', 'x'),
      "'group' is a group; use a field path"
    )
  );

  // set() before load(), and a bad path, both fail.
  $.check`set requires a load and a path`(
    $.throwsMessage(
      () => defineConfig(schema).set('value', 'x'),
      'configuration has not been loaded; call load() first'
    ),
    $.throwsMessage(() => config.set(3, 'x'), 'a field path must be a non-empty string')
  );

  const cascade = defineConfig({
    basePort: { type: 'integer', default: 1 },
    port: { type: 'port', default: ({ get }) => get('basePort') + 1 },
  }).load(isolatedOptions());

  const broken = caught(() => cascade.set('basePort', 99999));

  // A broken dependent field undoes the set.
  $.check`a set that breaks a dependent default is rolled back`(
    $.instanceof(broken, ConfigValidationError),
    $.eq(broken.errors[0].path, 'port'),
    $.eq(broken.errors[0].source, 'dynamic'),
    $.eq(cascade.get('basePort'), 1),
    $.eq(cascade.get('port'), 2)
  );

  const throwing = defineConfig({
    base: { type: 'integer', default: 1 },
    doubled: {
      type: 'integer',
      default: ({ get }) => {
        const value = get('base');
        if (value > 10) {
          throw new Error('the base is too large');
        }

        return value * 2;
      },
    },
  }).load(isolatedOptions());

  const thrown = caught(() => throwing.set('base', 50));

  // A default that throws undoes the set.
  $.check`a throwing dependent default rolls the set back`(
    $.eq(thrown.message, 'the base is too large'),
    $.eq(throwing.get('base'), 1),
    $.eq(throwing.get('doubled'), 2)
  );
});


/******************************************************************************/


/* The options of load(), and what a second load does. */
aegis.test`Load Controls`(() => {
  // Each bad option is named in its own message.
  $.check`bad load options are refused`(
    $.throwsMessage(() => load({ nope: true }), "unknown load option 'nope'"),
    $.throwsMessage(() => load({ context: [] }), 'context must be an object'),
    $.throwsMessage(() => load({ argv: 'x' }), 'argv must be an array of strings'),
    $.throwsMessage(() => load({ env: null }), 'env must be an object'),
    $.throwsMessage(() => load({ env: [] }), 'env must be an object'),
    $.throwsMessage(() => load({ populateProcessEnv: 'yes' }), 'populateProcessEnv must be a boolean'),
    $.throwsMessage(() => load({ parseCli: 'yes' }), 'parseCli must be a boolean'),
    $.throwsMessage(() => load({ onWarn: 3 }), 'onWarn must be a function'),
    $.throwsMessage(() => load({ cwd: '' }), 'cwd must be a non-empty string'),
    $.throwsMessage(() => load({ files: [3] }), 'files must contain filenames or objects with a path'),
    $.throwsMessage(
      () => load({ files: [{ path: 'app.json5', required: 'yes' }] }),
      "the required flag for 'app.json5' must be a boolean"
    )
  );

  // An entry can be a function, so a name can be built from the context.
  const built = load({
    context: { appName: 'app' },
    files: [({ context }) => `${context.appName}.json5`],
  });

  $.check`a files entry can be built from the context`(
    $.eq(built.get('value'), 'file'),
    $.eq(built.source('value'), 'file:app.json5')
  );

  // A function has to produce one of the other entry forms.
  $.check`a files function must return a usable entry`(
    $.throwsMessage(() => load({ files: [() => 3] }), 'files must contain filenames or objects with a path'),
    $.eq(
      load({ files: () => ({ path: 'app.json5', required: true }) }).get('value'),
      'file'
    )
  );

  const config = load();

  // load() returns the same config for chaining.
  $.check`load returns the config`(
    $.eq(config.load(isolatedOptions({
      cwd: dir,
      files: [],
    })), config)
  );

  config.set('value', 'set');
  config.load(isolatedOptions({ cwd: dir, files: ['app.json5'] }));

  // A second load drops the set() override.
  $.check`a second load starts from the layers again`(
    $.eq(config.get('value'), 'file'),
    $.eq(config.source('value'), 'file:app.json5')
  );
});


/******************************************************************************/


/* get, source, validate and dump on a loaded config. */
aegis.test`Accessors`(() => {
  const config = defineConfig({
    app: {
      name: { type: 'string', default: 'demo' },
      port: { type: 'port', default: 3000 },
    },
    tags: { type: 'array', items: 'string', default: ['a'] },
  }).load(isolatedOptions());

  // The whole config comes back as a plain object.
  $.check`get with no path returns the whole configuration`(
    $.deepEquals(config.get(), {
      app: { name: 'demo', port: 3000 },
      tags: ['a'],
    }),
    $.deepEquals(config.get(''), {
      app: { name: 'demo', port: 3000 },
      tags: ['a'],
    })
  );

  // A group path gives its fields.
  $.check`get returns a group as an object`(
    $.deepEquals(config.get('app'), { name: 'demo', port: 3000 })
  );

  // An unknown path and a non-string path fail.
  $.check`get rejects paths that are not in the schema`(
    $.throwsMessage(
      () => config.get('app.nope'),
      "no configuration field or group named 'app.nope'"
    ),
    $.throwsMessage(() => config.get(3), 'a field path must be a string')
  );

  // A group or an unknown name fails.
  $.check`source only works on a field`(
    $.throwsMessage(() => config.source('app'), "'app' is a group; use a field path"),
    $.throwsMessage(() => config.source('nope'), "no configuration field named 'nope'")
  );

  // A valid config returns itself.
  $.check`validate returns the config when it is valid`(
    $.eq(config.validate(), config)
  );

  config.get('tags').push(3);
  const mutated = caught(() => config.validate());

  // A list changed after load is caught.
  $.check`validate catches a value that was mutated in place`(
    $.instanceof(mutated, ConfigValidationError),
    $.eq(mutated.errors[0].path, 'tags'),
    $.eq(mutated.errors[0].message.includes('at index 1: expected a string'), true)
  );

  // A bad dump option is named.
  $.check`dump rejects unknown options`(
    $.throwsMessage(() => config.dump({ nope: true }), "unknown dump option 'nope'"),
    $.throwsMessage(() => config.dump({ includeSource: 'yes' }), 'includeSource must be a boolean')
  );

  const empty = defineConfig({}).load(isolatedOptions());

  // An empty schema gives empty results.
  $.check`an empty schema is a valid empty configuration`(
    $.deepEquals(empty.get(), {}),
    $.deepEquals(empty.dump(), {}),
    $.deepEquals(empty.describe(), [])
  );
});


/******************************************************************************/


aegis.setup(() => removeDir(dir));


/******************************************************************************/
