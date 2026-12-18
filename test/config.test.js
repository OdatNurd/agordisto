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
writeFile(dir, 'app.data', "{ value: 'file' }");
writeFile(dir, 'wrong.json', 'value: yaml\n');
writeFile(dir, 'newline.json5', '{"a\\nb": 1}\n');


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

  // An unknown field name is an invalid value on the owning field.
  $.check`a default cannot read a key that is not in the schema`(
    $.instanceof(unknown, ConfigValidationError),
    $.eq(unknown.errors[0].path, 'a'),
    $.eq(unknown.errors[0].source, 'dynamic'),
    $.eq(unknown.errors[0].code, 'invalid'),
    $.eq(unknown.errors[0].message, "no configuration field named 'nope'")
  );

  const group = caught(() => defineConfig({
    group: { inner: { type: 'string', default: 'x' } },
    a: { type: 'string', default: ({ get }) => get('group') },
  }).load(isolatedOptions()));

  // get() needs a field, not a group.
  $.check`a default cannot read a group`(
    $.instanceof(group, ConfigValidationError),
    $.eq(group.errors[0].path, 'a'),
    $.eq(group.errors[0].source, 'dynamic'),
    $.eq(group.errors[0].code, 'invalid'),
    $.eq(group.errors[0].message, "'group' is a group; use a field path")
  );

  const badPath = caught(() => defineConfig({
    a: { type: 'string', default: ({ get }) => get(3) },
  }).load(isolatedOptions()));

  // A non-string path is an invalid value on the owning field.
  $.check`a default must give get a string path`(
    $.instanceof(badPath, ConfigValidationError),
    $.eq(badPath.errors[0].path, 'a'),
    $.eq(badPath.errors[0].source, 'dynamic'),
    $.eq(badPath.errors[0].code, 'invalid'),
    $.eq(badPath.errors[0].message, 'a field path must be a non-empty string')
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

  // A throw from a default is an invalid value on that field.
  $.check`a throwing default is a validation error`(
    $.instanceof(thrown, ConfigValidationError),
    $.eq(thrown.errors[0].path, 'a'),
    $.eq(thrown.errors[0].source, 'dynamic'),
    $.eq(thrown.errors[0].code, 'invalid'),
    $.eq(thrown.errors[0].message, 'default exploded')
  );

  // A throwing default is collected with errors from other fields.
  const collected = caught(() => defineConfig({
    a: {
      type: 'string',
      default: () => {
        throw new Error('boom');
      },
    },
    b: { type: 'string', default: 'fine' },
    port: { type: 'port', default: 3000 },
  }).load(isolatedOptions({ values: { port: 99999 } })));

  $.check`a throwing default joins the report`(
    $.instanceof(collected, ConfigValidationError),
    $.deepEquals(collected.errors.map(error => error.path), ['a', 'port']),
    $.eq(collected.errors[0].code, 'invalid'),
    $.eq(collected.errors[1].code, 'invalid')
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


/* Multi-line messages still give one report line per error. */
aegis.test`Multi-line Error Text`(() => {
  const validateReturn = caught(() => defineConfig({
    value: {
      type: 'string',
      validate: () => 'line one\nline two',
    },
  }).load(isolatedOptions({ values: { value: 'ok' } })));

  $.check`a multi-line validator result is collapsed in the report`(
    $.instanceof(validateReturn, ConfigValidationError),
    $.eq(validateReturn.message.split('\n').length, 2),
    $.eq(validateReturn.message.includes('  - value [values]: line one line two, received "ok"'), true),
    $.eq(validateReturn.errors[0].message, 'line one\nline two, received "ok"')
  );

  const thrown = caught(() => defineConfig({
    value: {
      type: 'string',
      default: () => {
        throw new Error('first\r\n\tsecond  third');
      },
    },
  }).load(isolatedOptions()));

  $.check`a multi-line thrown message is collapsed in the report`(
    $.instanceof(thrown, ConfigValidationError),
    $.eq(thrown.message.split('\n').length, 2),
    $.eq(thrown.message.includes('  - value [dynamic]: first second third'), true),
    $.eq(thrown.errors[0].message, 'first\r\n\tsecond  third')
  );

  const unknownPath = caught(() => defineConfig({
    value: { type: 'string', default: 'x' },
  }).load(isolatedOptions({ cwd: dir, files: ['newline.json5'] })));

  $.check`a newline in an error path is collapsed in the report`(
    $.instanceof(unknownPath, ConfigValidationError),
    $.eq(unknownPath.message.split('\n').length, 2),
    $.eq(unknownPath.message.includes('  - a b [file:newline.json5]: unknown key'), true),
    $.eq(unknownPath.errors[0].path, 'a\nb')
  );

  const direct = new ConfigValidationError([{
    path: 'a\nb',
    source: 'env:X\nY',
    message: 'one\ntwo',
    code: 'invalid',
  }]);

  $.check`the report collapses path, source and message`(
    $.eq(direct.message, 'Configuration validation failed (1 error):\n  - a b [env:X Y]: one two'),
    $.eq(direct.errors[0].path, 'a\nb'),
    $.eq(direct.errors[0].source, 'env:X\nY'),
    $.eq(direct.errors[0].message, 'one\ntwo')
  );
});


/******************************************************************************/


/* Long values are truncated without splitting a surrogate pair. */
aegis.test`Truncated Error Values`(() => {
  const reject = value => caught(() => defineConfig({
    value: { type: 'integer' },
  }).load(isolatedOptions({ values: { value } })));

  const longText = 'a'.repeat(130);
  const plain = reject(longText);

  // A normal value keeps the existing cut point.
  $.check`a long value is truncated`(
    $.eq(
      plain.errors[0].message,
      `expected an integer, received ${JSON.stringify(longText).slice(0, 117)}...`
    )
  );

  const split = 'a' + '😀'.repeat(70);
  const astral = reject(split);

  // The cut backs up before a surrogate pair instead of splitting it.
  $.check`a truncated value stays well formed`(
    $.eq(
      astral.errors[0].message,
      `expected an integer, received ${JSON.stringify(split).slice(0, 116)}...`
    ),
    $.eq(astral.errors[0].message.isWellFormed(), true),
    $.eq(astral.message.isWellFormed(), true)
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

  // An optional field that no layer or default supplies has no source.
  $.check`an absent optional field has no source`(
    $.eq(optional.source('maybe'), 'none')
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

  // A default that throws is reported and the override is undone.
  $.check`a throwing dependent default rolls the set back`(
    $.instanceof(thrown, ConfigValidationError),
    $.eq(thrown.errors[0].path, 'doubled'),
    $.eq(thrown.errors[0].source, 'dynamic'),
    $.eq(thrown.errors[0].code, 'invalid'),
    $.eq(thrown.errors[0].message, 'the base is too large'),
    $.eq(throwing.get('base'), 1),
    $.eq(throwing.get('doubled'), 2)
  );

  let retriggered = false;
  const retry = defineConfig({
    value: {
      type: 'string',
      default: () => {
        if (retriggered === true) {
          throw new Error('later failure');
        }

        return 'ok';
      },
    },
  }).load(isolatedOptions());
  retriggered = true;
  const failedRetry = caught(() => retry.set('value', undefined));

  // Removing an override that reruns a failing default reports it and clears state.
  $.check`set(undefined) reports a throwing default`(
    $.instanceof(failedRetry, ConfigValidationError),
    $.eq(failedRetry.errors[0].path, 'value'),
    $.eq(failedRetry.errors[0].code, 'invalid'),
    $.throwsMessage(() => retry.get('value'), 'configuration has not been loaded; call load() first')
  );

  let failRestore = false;
  const rollback = defineConfig({
    base: { type: 'integer', default: 1 },
    doubled: {
      type: 'integer',
      default: ({ get }) => {
        const value = get('base');
        if (value > 10) {
          throw new Error('the base is too large');
        }
        if (failRestore === true) {
          throw new Error('restore failed');
        }

        return value * 2;
      },
    },
  }).load(isolatedOptions());
  failRestore = true;
  const failedRollback = caught(() => rollback.set('base', 50));

  // A failing rollback clears the config so it cannot look loaded.
  $.check`a failing rollback clears the config`(
    $.instanceof(failedRollback, ConfigValidationError),
    $.eq(failedRollback.errors[0].path, 'doubled'),
    $.eq(failedRollback.errors[0].message, 'restore failed'),
    $.throwsMessage(() => rollback.get('base'), 'configuration has not been loaded; call load() first')
  );

  let cycleRestore = 0;
  const cycleRollback = defineConfig({
    base: { type: 'integer', default: 1 },
    derived: {
      type: 'string',
      default: ({ get }) => {
        cycleRestore += 1;
        if (cycleRestore >= 2) {
          return get('derived');
        }

        return 'ok';
      },
    },
  }).load(isolatedOptions());
  const cycleFailure = caught(() => cycleRollback.set('base', 50));

  // A thrown rollback error clears the config too.
  $.check`a thrown rollback clears the config`(
    $.eq(cycleFailure.message, 'circular dynamic default: derived -> derived'),
    $.eq(cycleFailure instanceof ConfigValidationError, false),
    $.throwsMessage(() => cycleRollback.get('base'), 'configuration has not been loaded; call load() first')
  );
});


/******************************************************************************/


/* The options of load(), and what a second load does. */
aegis.test`Load Controls`(() => {
  // Each bad option is named in its own message.
  $.check`bad load options are refused`(
    $.throwsMessage(() => defineConfig({}).load(new Map()), 'load options must be an object'),
    $.throwsMessage(() => defineConfig({}).load(new Set()), 'load options must be an object'),
    $.throwsMessage(
      () => defineConfig({}).load(new (class Options { constructor() { this.env = {}; } })()),
      'load options must be an object'
    ),
    $.throwsMessage(() => load({ nope: true }), "unknown load option 'nope'"),
    $.throwsMessage(() => load({ context: [] }), 'context must be an object'),
    $.throwsMessage(() => load({ argv: 'x' }), 'argv must be an array of strings'),
    $.throwsMessage(() => load({ env: null }), 'env must be an object'),
    $.throwsMessage(() => load({ env: [] }), 'env must be an object'),
    $.throwsMessage(
      () => load({ env: new Map([['APP_VALUE', 'map']]) }),
      'env must be an object'
    ),
    $.throwsMessage(() => load({ env: new Set(['map']) }), 'env must be an object'),
    $.throwsMessage(() => load({ env: new Date() }), 'env must be an object'),
    $.throwsMessage(
      () => load({ env: new (class Env { constructor() { this.APP_VALUE = 'class'; } })() }),
      'env must be an object'
    ),
    $.throwsMessage(() => load({ populateProcessEnv: 'yes' }), 'populateProcessEnv must be a boolean'),
    $.throwsMessage(() => load({ expandEnv: 'yes' }), 'expandEnv must be a boolean'),
    $.throwsMessage(() => load({ parseCli: 'yes' }), 'parseCli must be a boolean'),
    $.throwsMessage(() => load({ onWarn: 3 }), 'onWarn must be a function'),
    $.throwsMessage(() => load({ cwd: '' }), 'cwd must be a non-empty string'),
    $.throwsMessage(() => load({ files: [3] }), 'files must contain filenames or objects with a path'),
    $.throwsMessage(
      () => load({ files: [{ path: 'app.json5', required: 'yes' }] }),
      "the required flag for 'app.json5' must be a boolean"
    )
  );

  // Plain, null-prototype and process environment objects are accepted.
  const plainSchema = { value: { type: 'string', default: 'default' } };
  const plainLoad = options => defineConfig(plainSchema).load(isolatedOptions(options));

  $.check`plain and process environments are accepted`(
    $.eq(plainLoad({ env: process.env }).get('value'), 'default'),
    $.eq(plainLoad({ env: Object.create(null) }).get('value'), 'default'),
    $.eq(
      plainLoad({
        env: {},
        values: Object.assign(Object.create(null), { value: 'null-proto' }),
      }).get('value'),
      'null-proto'
    )
  );

  // A null-prototype options object is accepted.
  $.check`a null-prototype options object is accepted`(
    $.eq(
      defineConfig(plainSchema)
        .load(Object.assign(Object.create(null), isolatedOptions({ env: {} })))
        .get('value'),
      'default'
    )
  );

  // A class instance is allowed for the context.
  class Context {
    get baseDir() {
      return '/class';
    }
  }

  const classContext = load({ context: new Context() });

  $.check`a context class instance works`(
    $.eq(classContext.get('baseDir'), '/class'),
    $.eq(classContext.get('configDir'), '/class/conf')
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
    $.eq(mutated.errors[0].message, 'at index 1: expected a string, received 3')
  );

  // A bad dump option is named.
  $.check`dump rejects unknown options`(
    $.throwsMessage(() => config.dump(new Map()), 'dump options must be an object'),
    $.throwsMessage(() => config.dump(new Set()), 'dump options must be an object'),
    $.throwsMessage(
      () => config.dump(new (class Options {})()),
      'dump options must be an object'
    ),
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


/* Values supplied in the load call sit above the files. */
aegis.test`Values Layer`(() => {
  // A value is used and its provenance is recorded.
  const supplied = load({ values: { value: 'values' } });

  $.check`a value comes from the load call`(
    $.eq(supplied.get('value'), 'values'),
    $.eq(supplied.source('value'), 'values')
  );

  // The layer order is file, values, environment, command line, set().
  $.check`values beat a file and lose to the layers above`(
    $.eq(load({ files: ['app.json5'], values: { value: 'values' } }).get('value'), 'values'),
    $.eq(load({ values: { value: 'values' }, env: { APP_VALUE: 'env' } }).get('value'), 'env'),
    $.eq(load({ values: { value: 'values' }, argv: ['--value', 'cli'] }).get('value'), 'cli')
  );

  const setLater = load({ values: { value: 'values' } });
  setLater.set('value', 'set');

  // set() wins, and removing the override falls back to the value again.
  $.check`set and undefined work with the values layer`(
    $.eq(setLater.get('value'), 'set'),
    $.eq(setLater.set('value', undefined).get('value'), 'values'),
    $.eq(setLater.source('value'), 'values')
  );

  // Nested objects name groups, and a value can feed a dynamic default.
  const nested = load({ values: { baseDir: '/from-values' } });

  $.check`values walk groups and feed dynamic defaults`(
    $.eq(nested.get('value'), 'default'),
    $.eq(nested.get('baseDir'), '/from-values'),
    $.eq(nested.get('configDir'), '/from-values/conf'),
    $.eq(nested.get('storageFile'), '/from-values/conf/storage.json')
  );

  const grouped = defineConfig({
    app: {
      name: { type: 'string', default: 'demo' },
      port: { type: 'port', default: 3000 },
    },
  }).load(isolatedOptions({ values: { app: { name: 'from-values' } } }));

  $.check`a nested object sets a group`(
    $.deepEquals(grouped.get('app'), { name: 'from-values', port: 3000 }),
    $.eq(grouped.source('app.name'), 'values')
  );

  const groupSchema = {
    app: {
      name: { type: 'string', default: 'demo' },
    },
  };
  const badMap = caught(() => defineConfig(groupSchema).load(isolatedOptions({
    values: { app: new Map([['name', 'from-map']]) },
  })));
  const badDate = caught(() => defineConfig(groupSchema).load(isolatedOptions({
    values: { app: new Date() },
  })));

  // A group value has to be a plain object.
  $.check`a non-plain group value is refused`(
    $.instanceof(badMap, ConfigValidationError),
    $.eq(badMap.errors[0].path, 'app'),
    $.eq(badMap.errors[0].source, 'values'),
    $.eq(badMap.errors[0].code, 'parse'),
    $.eq(badMap.errors[0].message, 'expected an object for this group'),
    $.instanceof(badDate, ConfigValidationError),
    $.eq(badDate.errors[0].path, 'app'),
    $.eq(badDate.errors[0].code, 'parse')
  );

  // An unknown key is reported against the values layer, and strict applies.
  const unknown = caught(() => load({ values: { nope: 1 } }));

  $.check`an unknown key in values is reported`(
    $.instanceof(unknown, ConfigValidationError),
    $.eq(unknown.errors[0].path, 'nope'),
    $.eq(unknown.errors[0].source, 'values'),
    $.eq(unknown.errors[0].code, 'unknown'),
    $.eq(unknown.errors[0].message, 'unknown key')
  );

  const warnings = [];
  const warned = load({
    values: { nope: 1 },
    strict: 'warn',
    onWarn: message => warnings.push(message),
  });

  $.check`warn mode names the values layer`(
    $.eq(warned.get('value'), 'default'),
    $.deepEquals(warnings, ["unknown configuration key 'nope' in the load values"])
  );

  // The option has to be an object, like every other layer.
  $.check`a bad values option is refused`(
    $.throwsMessage(() => load({ values: [] }), 'values must be an object'),
    $.throwsMessage(() => load({ values: 'x' }), 'values must be an object'),
    $.throwsMessage(() => load({ values: null }), 'values must be an object'),
    $.throwsMessage(
      () => load({ values: new Map([['value', 'map']]) }),
      'values must be an object'
    ),
    $.throwsMessage(() => load({ values: new Set(['map']) }), 'values must be an object'),
    $.throwsMessage(() => load({ values: new Date() }), 'values must be an object'),
    $.throwsMessage(
      () => load({ values: new (class Values { constructor() { this.value = 'class'; } })() }),
      'values must be an object'
    )
  );

  // A runtime field cannot be set from the values layer either.
  const runtime = caught(() => defineConfig({
    base: { type: 'string', default: 'x' },
    derived: { type: 'string', runtime: true, default: ({ get }) => get('base') },
  }).load(isolatedOptions({ values: { derived: 'no' } })));

  $.check`a runtime field is refused from values`(
    $.instanceof(runtime, ConfigValidationError),
    $.eq(runtime.errors[0].code, 'runtime'),
    $.eq(runtime.errors[0].message, 'a runtime field cannot be set from the load values')
  );
});


/******************************************************************************/


/* A file entry can name the parser, whatever the extension says. */
aegis.test`File Format`(() => {
  // The named format is used and the source keeps the real filename.
  const named = load({ files: [{ path: 'app.data', format: 'json5' }] });

  $.check`a named format is used`(
    $.eq(named.get('value'), 'file'),
    $.eq(named.source('value'), 'file:app.data')
  );

  // The format wins over the extension, in both directions.
  const yaml = load({ files: [{ path: 'wrong.json', format: 'yaml' }] });

  $.check`a format wins over the extension`(
    $.eq(yaml.get('value'), 'yaml'),
    $.eq(load({ files: [{ path: 'app.data', format: 'JSON5' }] }).get('value'), 'file')
  );

  // Without a format, the extension still decides.
  const byExtension = caught(() => load({ files: [{ path: 'wrong.json' }] }));

  $.check`the extension is still used without a format`(
    $.instanceof(byExtension, ConfigValidationError),
    $.eq(byExtension.errors[0].code, 'parse'),
    $.eq(byExtension.errors[0].source, 'file:wrong.json')
  );

  // A format that no parser handles names the format.
  const unknownFormat = caught(() => load({ files: [{ path: 'app.data', format: 'nope' }] }));

  $.check`an unknown format is a parse error`(
    $.instanceof(unknownFormat, ConfigValidationError),
    $.eq(unknownFormat.errors[0].code, 'parse'),
    $.eq(unknownFormat.errors[0].source, 'file:app.data'),
    $.eq(
      unknownFormat.errors[0].message,
      "cannot parse file: no parser is registered for the 'nope' format"
    )
  );

  const noParser = caught(() => load({ files: [{ path: 'app.data' }] }));

  $.check`an unknown extension is a parse error`(
    $.eq(
      noParser.errors[0].message,
      "cannot parse file: no parser is registered for the '.data' extension"
    )
  );

  // The format has to be a non-empty string, and the message names the file.
  $.check`a bad format is refused`(
    $.throwsMessage(
      () => load({ files: [{ path: 'app.data', format: 3 }] }),
      "the format for 'app.data' must be a string"
    ),
    $.throwsMessage(
      () => load({ files: [{ path: 'app.data', format: '' }] }),
      "the format for 'app.data' must be a non-empty string"
    ),
    $.throwsMessage(
      () => load({ files: [{ path: 'app.data', format: '  ' }] }),
      "the format for 'app.data' must be a non-empty string"
    )
  );
});


/******************************************************************************/


/* default() returns the schema default and nothing else. */
aegis.test`Schema Defaults`(() => {
  const config = defineConfig({
    name: { type: 'string', default: 'demo' },
    list: { type: 'array', items: 'string', default: ['a'] },
    none: { type: 'string', required: false },
    dynamic: { type: 'string', default: () => 'built' },
    secret: { type: 'string', sensitive: true, default: 'hunter2' },
    secretEmpty: { type: 'string', sensitive: true, default: '' },
    secretNull: { type: 'string', sensitive: true, nullable: true, default: null },
    secretZero: { type: 'integer', sensitive: true, default: 0 },
    secretFalse: { type: 'boolean', sensitive: true, default: false },
    secretDynamic: { type: 'string', sensitive: true, default: () => 'built' },
    group: { inner: { type: 'string', default: 'x' } },
  });

  // The static default is readable before load, and an absent one is undefined.
  $.check`default returns the static default`(
    $.eq(config.default('name'), 'demo'),
    $.deepEquals(config.default('list'), ['a']),
    $.eq(config.default('none'), undefined),
    $.eq(config.default('dynamic'), undefined)
  );

  // A sensitive default is the redaction text, exactly as describe() shows it.
  // Only get() shows the real value.
  $.check`a sensitive default is redacted`(
    $.eq(config.default('secret'), '[REDACTED]'),
    $.eq(config.describe().find(info => info.path === 'secret').default, '[REDACTED]'),
    $.eq(config.default('secretEmpty'), ''),
    $.eq(config.default('secretNull'), null),
    $.eq(config.default('secretZero'), '[REDACTED]'),
    $.eq(config.default('secretFalse'), '[REDACTED]'),
    $.eq(config.default('secretDynamic'), undefined),
    $.eq(
      defineConfig(
        { secret: { type: 'string', sensitive: true, default: 'hunter2' } },
        { redactionText: '***' }
      ).default('secret'),
      '***'
    )
  );

  // A copy comes back, so the schema cannot be changed through it.
  const list = config.default('list');
  list.push('b');

  $.check`default returns a copy`(
    $.deepEquals(config.default('list'), ['a'])
  );

  // It works after a load, and still reads the schema.
  config.load(isolatedOptions());

  $.check`default still works after load`(
    $.eq(config.default('name'), 'demo'),
    $.eq(config.get('name'), 'demo'),
    $.eq(config.get('secret'), 'hunter2')
  );

  // A group, an unknown name and a non-string path are refused.
  $.check`default refuses paths that are not fields`(
    $.throwsMessage(() => config.default('group'), "'group' is a group; use a field path"),
    $.throwsMessage(() => config.default('nope'), "no configuration field named 'nope'"),
    $.throwsMessage(() => config.default(3), 'a field path must be a non-empty string')
  );
});


/******************************************************************************/


/* sampleConfig() builds a nested object from static schema defaults. */
aegis.test`Sample Config`(() => {
  let dynamicCalls = 0;

  const config = defineConfig({
    app: {
      name: { type: 'string', default: 'demo' },
      port: { type: 'port', default: 3000 },
    },
    secret: { type: 'string', sensitive: true, default: 'hunter2' },
    secretZero: { type: 'integer', sensitive: true, default: 0 },
    emptySecret: { type: 'string', sensitive: true, default: '' },
    nullSecret: { type: 'string', sensitive: true, nullable: true, default: null },
    list: { type: 'array', items: 'string', default: ['a'] },
    meta: { type: '*', default: { inner: { value: 1 } } },
    home: { type: 'url', default: new URL('https://example.com/path') },
    nullable: { type: 'string', nullable: true, default: null },
    none: { type: 'string', required: false },
    dynamic: {
      type: 'string',
      default: () => {
        dynamicCalls += 1;
        return 'built';
      },
    },
    runtime: {
      type: 'string',
      runtime: true,
      default: () => 'from context',
    },
    hidden: {
      computed: { type: 'string', default: () => 'built' },
      runtime: { type: 'string', runtime: true, default: () => 'from context' },
      missing: { type: 'string', required: false },
    },
  });

  const sample = config.sampleConfig();

  // Static defaults keep their nesting, order and values.
  $.check`sampleConfig returns nested static defaults`(
    $.deepEquals(sample, {
      app: { name: 'demo', port: 3000 },
      secret: '[REDACTED]',
      secretZero: '[REDACTED]',
      emptySecret: '',
      nullSecret: null,
      list: ['a'],
      meta: { inner: { value: 1 } },
      home: 'https://example.com/path',
      nullable: null,
    })
  );

  // Fields without a static value are left out, and dynamic defaults do not run.
  $.check`sampleConfig skips dynamic and runtime fields`(
    $.eq(dynamicCalls, 0),
    $.eq(Object.hasOwn(sample, 'dynamic'), false),
    $.eq(Object.hasOwn(sample, 'runtime'), false),
    $.eq(Object.hasOwn(sample, 'none'), false),
    $.eq(Object.hasOwn(sample, 'hidden'), false)
  );

  // Changing the sample cannot change the schema.
  sample.list.push('b');
  sample.meta.inner.value = 99;

  $.check`sampleConfig returns copies`(
    $.deepEquals(config.sampleConfig().list, ['a']),
    $.eq(config.sampleConfig().meta.inner.value, 1)
  );

  // Loaded values and set() overrides do not change the schema sample.
  const loaded = defineConfig({
    value: { type: 'string', default: 'schema', env: 'SAMPLE_VALUE' },
  }).load(isolatedOptions({ env: { SAMPLE_VALUE: 'env' } }));
  loaded.set('value', 'set');

  $.check`sampleConfig ignores loaded and set values`(
    $.deepEquals(loaded.sampleConfig(), { value: 'schema' }),
    $.eq(loaded.get('value'), 'set')
  );

  // A custom redaction text applies here too.
  const custom = defineConfig(
    { secret: { type: 'string', sensitive: true, default: 'hunter2' } },
    { redactionText: '***' }
  );

  $.check`sampleConfig uses the configured redaction text`(
    $.deepEquals(custom.sampleConfig(), { secret: '***' })
  );
});


/******************************************************************************/


/* Built-in mutable defaults are copied as well. */
aegis.test`Built-in Default Copies`(() => {
  const defaults = {
    when: new Date('2026-01-02T03:04:05.000Z'),
    labels: new Map([['a', ['one']]]),
    tags: new Set(['a']),
  };
  const schema = {
    when: { type: '*', default: defaults.when },
    labels: { type: '*', default: defaults.labels },
    tags: { type: '*', default: defaults.tags },
  };
  const config = defineConfig(schema);

  // default() copies each built-in, including values nested in collections.
  const when = config.default('when');
  const labels = config.default('labels');
  const tags = config.default('tags');
  when.setTime(0);
  labels.get('a').push('changed');
  labels.set('b', ['two']);
  tags.add('changed');

  $.check`default copies Date, Map and Set values`(
    $.eq(config.default('when').getTime(), defaults.when.getTime()),
    $.deepEquals(config.default('labels').get('a'), ['one']),
    $.eq(config.default('labels').has('b'), false),
    $.deepEquals([...config.default('tags')], ['a'])
  );

  // Two configs get separate copies of every built-in.
  const first = defineConfig(schema).load(isolatedOptions());
  first.get('when').setTime(0);
  first.get('labels').get('a').push('changed');
  first.get('tags').add('changed');
  const second = defineConfig(schema).load(isolatedOptions());

  $.check`load copies Date, Map and Set values`(
    $.eq(second.get('when').getTime(), defaults.when.getTime()),
    $.deepEquals(second.get('labels').get('a'), ['one']),
    $.deepEquals([...second.get('tags')], ['a']),
    $.eq(second.get('when') === defaults.when, false),
    $.eq(second.get('labels') === defaults.labels, false),
    $.eq(second.get('tags') === defaults.tags, false)
  );

  // dump() returns copies too, so changing the dump cannot change the config.
  const dump = second.dump();
  dump.when.setTime(0);
  dump.labels.get('a').push('changed');
  dump.tags.add('changed');

  $.check`dump copies Date, Map and Set values`(
    $.eq(second.get('when').getTime(), defaults.when.getTime()),
    $.deepEquals(second.get('labels').get('a'), ['one']),
    $.deepEquals([...second.get('tags')], ['a']),
    $.eq(dump.when === second.get('when'), false),
    $.eq(dump.labels === second.get('labels'), false),
    $.eq(dump.tags === second.get('tags'), false)
  );
});


/******************************************************************************/


/* childLoad() is load() with the choices for a package in a host process. */
aegis.test`Child Load`(() => {
  // The host .env file and the host command line are ignored. The .env file in
  // this folder would give "dotenv", and the argument would give "cli".
  const child = defineConfig(schema).childLoad({
    cwd: dir,
    env: {},
    argv: ['--value', 'cli'],
  });

  $.check`the host .env and command line are ignored`(
    $.eq(child.get('value'), 'default'),
    $.eq(child.source('value'), 'default')
  );

  // The file that the child names is still read.
  const withFile = defineConfig(schema).childLoad({
    cwd: dir,
    files: ['app.json5'],
    env: {},
  });

  $.check`the child file is still read`(
    $.eq(withFile.get('value'), 'file'),
    $.eq(withFile.source('value'), 'file:app.json5')
  );

  // An env file that the child names is read, but its values are not copied
  // into the target environment.
  const target = {};
  const quiet = defineConfig(schema).childLoad({
    cwd: dir,
    envFiles: ['.env'],
    env: target,
  });

  $.check`the target environment is left alone`(
    $.eq(quiet.get('value'), 'dotenv'),
    $.deepEquals(target, {})
  );

  // An option that holds undefined keeps the child default rather than turning
  // the host layer back on.
  const guardedTarget = {};
  const guarded = defineConfig(schema).childLoad({
    cwd: dir,
    envFiles: ['.env'],
    env: guardedTarget,
    populateProcessEnv: undefined,
  });

  const guardedEnvFiles = defineConfig(schema).childLoad({
    cwd: dir,
    envFiles: undefined,
    env: {},
  });

  $.check`an undefined option keeps the child default`(
    $.eq(guarded.get('value'), 'dotenv'),
    $.deepEquals(guardedTarget, {}),
    $.eq(guardedEnvFiles.get('value'), 'default')
  );

  // Any option that the caller gives wins over the child default.
  const loud = defineConfig(schema).childLoad({
    cwd: dir,
    env: {},
    argv: ['--value', 'cli'],
    parseCli: true,
  });

  $.check`a caller can turn the command line back on`(
    $.eq(loud.get('value'), 'cli'),
    $.eq(loud.source('value'), 'cli:--value')
  );

  const copied = {};
  const copying = defineConfig(schema).childLoad({
    cwd: dir,
    envFiles: ['.env'],
    env: copied,
    populateProcessEnv: true,
  });

  $.check`a caller can turn the copy back on`(
    $.eq(copying.get('value'), 'dotenv'),
    $.deepEquals(copied, { APP_VALUE: 'dotenv' })
  );

  // It takes no options at all, and the options are checked like load options.
  const bare = defineConfig({
    value: { type: 'string', default: 'x' },
  }).childLoad();

  $.check`the options are checked like load options`(
    $.eq(bare.get('value'), 'x'),
    $.throwsMessage(() => bare.childLoad('x'), 'childLoad options must be an object'),
    $.throwsMessage(() => bare.childLoad(new Map()), 'childLoad options must be an object'),
    $.throwsMessage(() => bare.childLoad(new Set()), 'childLoad options must be an object'),
    $.throwsMessage(
      () => bare.childLoad(new (class Options {})()),
      'childLoad options must be an object'
    ),
    $.throwsMessage(() => bare.childLoad({ nope: 1 }), "unknown childLoad option 'nope'")
  );
});


/******************************************************************************/


aegis.setup(() => removeDir(dir));


/******************************************************************************/
