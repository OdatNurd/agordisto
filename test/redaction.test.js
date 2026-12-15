import { inspect } from 'node:util';

import { aegis, $ } from '@axel669/aegis';

import { ConfigValidationError, defineConfig } from '../lib/index.js';
import { caught } from './aegis_setup.js';
import { isolatedOptions } from './helpers.js';


/******************************************************************************/


export const name = 'Redaction';


const schema = {
  apiKey: { type: 'string', env: 'API_KEY', sensitive: true, default: 'default-key' },
  tokenUrl: {
    type: 'url',
    env: 'TOKEN_URL',
    sensitive: true,
    default: 'https://user:pass@example.com/x',
  },
  secretPort: { type: 'integer', env: 'SECRET_PORT', sensitive: true, default: 1234 },
  secretList: {
    type: 'array',
    items: 'string',
    env: 'SECRET_LIST',
    sensitive: true,
    default: ['one', 'two'],
  },
  emptySecret: { type: 'string', sensitive: true, default: '' },
  nullSecret: { type: 'string', sensitive: true, nullable: true },
  publicUrl: { type: 'url', default: 'https://example.com/path?q=1' },
  urls: {
    type: 'array',
    items: 'url',
    default: ['https://a.example.com', 'https://b.example.com'],
  },
  meta: {
    type: '*',
    default: { nested: 'https://inner.example.com' },
    nullable: true,
  },
  level: { type: 'string', env: 'LEVEL', default: 'info', doc: 'the log level' },
};


const load = (options = {}) => defineConfig(schema).load(isolatedOptions({
  argv: [],
  env: {
    API_KEY: 'super-secret',
    TOKEN_URL: 'https://token:abc@example.com/secret',
    SECRET_PORT: '4321',
    SECRET_LIST: 'alpha,beta',
    LEVEL: 'debug',
  },
  ...options,
}));


/******************************************************************************/


/* dump() hides a sensitive field, but get() still returns the real value. */
aegis.test`Dump`(() => {
  const config = load();
  const dump = config.dump();

  // Each sensitive type becomes the redaction text.
  $.check`every sensitive value is replaced`(
    $.eq(dump.apiKey, '[REDACTED]'),
    $.eq(dump.tokenUrl, '[REDACTED]'),
    $.eq(dump.secretPort, '[REDACTED]'),
    $.eq(dump.secretList, '[REDACTED]')
  );

  // An empty string or null stays as it is.
  $.check`an empty sensitive value is not marked as hidden`(
    $.eq(dump.emptySecret, ''),
    $.eq(dump.nullSecret, null)
  );

  // The config keeps the real values for the code that uses them.
  $.check`get still returns the real value`(
    $.eq(config.get('apiKey'), 'super-secret'),
    $.eq(config.get('tokenUrl') instanceof URL, true),
    $.eq(config.get('secretPort'), 4321),
    $.deepEquals(config.get('secretList'), ['alpha', 'beta'])
  );
});


/******************************************************************************/


/* A config can be printed in several ways, and none may show a secret. */
aegis.test`Serialization Surfaces`(() => {
  const config = load();

  const json = JSON.stringify(config);

  // The JSON form is built from the dump.
  $.check`JSON.stringify never exposes a secret`(
    $.eq(json.includes('super-secret'), false),
    $.eq(json.includes('token:abc'), false),
    $.eq(json.includes('[REDACTED]'), true)
  );

  // toJSON returns exactly what dump returns.
  $.check`toJSON is the dump`(
    $.deepEquals(config.toJSON(), config.dump())
  );

  const text = String(config);

  // The string form is redacted too.
  $.check`toString never exposes a secret`(
    $.eq(text.includes('super-secret'), false),
    $.eq(text.includes('[REDACTED]'), true)
  );

  const inspected = inspect(config);

  // util.inspect shows the redacted form.
  $.check`the inspector never exposes a secret`(
    $.eq(inspected.includes('super-secret'), false),
    $.eq(inspected.includes('token:abc'), false),
    $.eq(inspected.includes('[REDACTED]'), true)
  );
});


/******************************************************************************/


/* The text that replaces a value can be chosen for each config. */
aegis.test`Custom Redaction Text`(() => {
  const config = defineConfig(schema, { redactionText: '***' }).load(isolatedOptions({
    argv: [],
    env: { API_KEY: 'super-secret' },
  }));

  // The option text appears in place of a value.
  $.check`the configured text is used`(
    $.eq(config.dump().apiKey, '***'),
    $.eq(config.dump().secretPort, '***')
  );
});


/******************************************************************************/


/* dump() can add the source and the doc of each field. */
aegis.test`Annotations`(() => {
  const config = load();

  const sources = config.dump({ includeSource: true });

  // Each value becomes an object with its source.
  $.check`includeSource adds the provenance`(
    $.deepEquals(sources.apiKey, { value: '[REDACTED]', source: 'env:API_KEY' }),
    $.deepEquals(sources.level, { value: 'debug', source: 'env:LEVEL' }),
    $.deepEquals(sources.publicUrl, {
      value: 'https://example.com/path?q=1',
      source: 'default',
    })
  );

  const docs = config.dump({ includeDocs: true });

  // Each value becomes an object with its doc.
  $.check`includeDocs adds the documentation`(
    $.deepEquals(docs.level, { value: 'debug', doc: 'the log level' }),
    $.deepEquals(docs.apiKey, { value: '[REDACTED]', doc: null })
  );

  const both = config.dump({ includeSource: true, includeDocs: true });

  // Both options give one object with both keys.
  $.check`both annotations are combined`(
    $.deepEquals(both.level, {
      value: 'debug',
      source: 'env:LEVEL',
      doc: 'the log level',
    })
  );
});


/******************************************************************************/


/* A dump keeps values that are not secrets in a readable form. */
aegis.test`Plain Values`(() => {
  const config = load();

  // A URL becomes its href.
  $.check`a URL is shown as a string`(
    $.eq(config.dump().publicUrl, 'https://example.com/path?q=1')
  );

  // Each URL in a list becomes a string.
  $.check`URLs inside an array are shown as strings`(
    $.deepEquals(config.dump().urls, [
      'https://a.example.com/',
      'https://b.example.com/',
    ])
  );

  // An object in a star field is not flattened.
  $.check`a star field keeps its shape`(
    $.deepEquals(config.dump().meta, { nested: 'https://inner.example.com' })
  );
});


/******************************************************************************/


/* An error report must never carry a sensitive value. */
aegis.test`Validation Errors`(() => {
  const invalid = caught(() => defineConfig({
    secret: { type: 'integer', env: 'SECRET', sensitive: true, required: true },
  }).load(isolatedOptions({ env: { SECRET: 'abc' } })));

  // A bad value is reported as redacted.
  $.check`a sensitive failure never shows the value`(
    $.instanceof(invalid, ConfigValidationError),
    $.eq(invalid.errors[0].message, 'invalid value (value redacted)'),
    $.eq(invalid.message.includes('abc'), false),
    $.eq(invalid.message.includes('redacted'), true)
  );

  const leaking = caught(() => defineConfig({
    secret: {
      type: 'string',
      sensitive: true,
      default: 'hunter2',
      validate: source => `bad value ${source}`,
    },
  }).load(isolatedOptions()));

  // A message that repeats the value is replaced.
  $.check`a custom validator cannot leak a sensitive value`(
    $.eq(leaking.errors[0].message, 'invalid value (value redacted)'),
    $.eq(leaking.message.includes('hunter2'), false),
    $.eq(leaking.message.includes('bad value'), false)
  );

  const missing = caught(() => defineConfig({
    secret: { type: 'string', env: 'SECRET', sensitive: true, required: true },
  }).load(isolatedOptions()));

  // A missing value has nothing to redact.
  $.check`a missing sensitive value reports only that it is missing`(
    $.eq(missing.errors[0].message, 'required value is missing'),
    $.eq(missing.message.includes('redacted'), false)
  );

  const secretDefault = caught(() => defineConfig({
    secret: {
      type: 'string',
      sensitive: true,
      default: () => {
        throw new Error('secret detail hunter2');
      },
    },
  }).load(isolatedOptions()));

  // A throwing sensitive default hides its message.
  $.check`a throwing sensitive default is redacted`(
    $.instanceof(secretDefault, ConfigValidationError),
    $.eq(secretDefault.errors[0].path, 'secret'),
    $.eq(secretDefault.errors[0].code, 'invalid'),
    $.eq(secretDefault.errors[0].message, 'invalid value (value redacted)'),
    $.eq(secretDefault.message.includes('secret detail'), false),
    $.eq(secretDefault.message.includes('hunter2'), false)
  );

  const secretCli = caught(() => defineConfig({
    secret: { type: 'string', arg: 'secret', sensitive: true, required: true },
  }).load(isolatedOptions({ argv: ['--secret'] })));

  // A missing CLI value on a sensitive field follows the redaction rule.
  $.check`a missing sensitive CLI value is redacted`(
    $.instanceof(secretCli, ConfigValidationError),
    $.eq(secretCli.errors[0].path, 'secret'),
    $.eq(secretCli.errors[0].source, 'cli:--secret'),
    $.eq(secretCli.errors[0].code, 'invalid'),
    $.eq(secretCli.errors[0].message, 'invalid value (value redacted)')
  );

  const set = load();
  const setFailure = caught(() => set.set('apiKey', 3));

  // set() fails the same way as load().
  $.check`a set failure redacts the value`(
    $.eq(setFailure.errors[0].message, 'invalid value (value redacted)'),
    $.eq(setFailure.message.includes('received'), false)
  );

  const plain = caught(() => defineConfig({
    port: { type: 'port', env: 'PORT', required: true },
  }).load(isolatedOptions({ env: { PORT: '99999' } })));

  // A field that is not sensitive still names the value.
  $.check`a normal field still shows the value`(
    $.eq(plain.message.includes('99999'), true)
  );
});


/******************************************************************************/
