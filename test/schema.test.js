import { inspect } from 'node:util';

import { aegis, $ } from '@axel669/aegis';

import { defineConfig, infer } from '../lib/index.js';
import { caught } from './aegis_setup.js';
import { isolatedOptions } from './helpers.js';


/******************************************************************************/


export const name = 'Schema Definition';


/* Build a schema and return the message of the error that it raises. */
const schemaError = schema => caught(() => defineConfig(schema)).message;


/******************************************************************************/


/* A schema must be an object of fields and groups. */
aegis.test`Rejects Bad Shapes`(() => {
  // A non-object schema is refused.
  $.check`a schema must be an object`(
    $.eq(schemaError(undefined), 'invalid schema: expected an object'),
    $.eq(schemaError(null), 'invalid schema: expected an object'),
    $.eq(schemaError([]), 'invalid schema: expected an object')
  );

  // A number, an array or null as a child is refused.
  $.check`a child must be a field or a group`(
    $.eq(schemaError({ a: 3 }), "invalid schema: 'a' must be a field (an object with a type) or a group of fields"),
    $.eq(schemaError({ a: [] }), "invalid schema: 'a' must be a field (an object with a type) or a group of fields"),
    $.eq(schemaError({ a: null }), "invalid schema: 'a' must be a field (an object with a type) or a group of fields")
  );

  // An empty group is refused.
  $.check`a group must contain something`(
    $.eq(schemaError({ a: {} }), "invalid schema: group 'a' has no fields")
  );

  // A doc on a group is not a field, so it fails.
  $.check`a group cannot hold a scalar property`(
    $.eq(schemaError({ a: { b: { type: 'string' }, doc: 'text' } }), "invalid schema: 'a.doc' must be a field (an object with a type) or a group of fields")
  );

  // A missing or empty type is refused.
  $.check`a field type must be a string`(
    $.eq(schemaError({ a: { type: 3 } }), "invalid schema: 'a' must name a type"),
    $.eq(schemaError({ a: { type: '' } }), "invalid schema: 'a' must name a type")
  );

  // A type that is not registered is refused.
  $.check`the type must be registered`(
    $.eq(schemaError({ a: { type: 'nope' } }), "invalid schema: 'a' uses the unknown type 'nope'")
  );

  // A misspelled property is named.
  $.check`field properties are known`(
    $.eq(schemaError({ a: { type: 'string', defualt: 'x' } }), "invalid schema: 'a' has an unknown property 'defualt'")
  );
});


/******************************************************************************/


/* Field names must be safe identifiers. */
aegis.test`Rejects Bad Names`(() => {
  // A dot belongs to a nested group, not to a name.
  $.check`a name cannot contain a period`(
    $.eq(
      schemaError({ 'a.b': { type: 'string' } }),
      "invalid schema: the name 'a.b' must not contain a period; use a nested group instead"
    )
  );

  // A leading digit, a dash or a space is refused.
  $.check`a name is an identifier`(
    $.eq(
      schemaError({ '1bad': { type: 'string' } }),
      "invalid schema: the name '1bad' must be an identifier (letters, digits and underscores, not starting with a digit)"
    ),
    $.eq(
      schemaError({ 'bad-name': { type: 'string' } }),
      "invalid schema: the name 'bad-name' must be an identifier (letters, digits and underscores, not starting with a digit)"
    ),
    $.eq(
      schemaError({ 'bad name': { type: 'string' } }),
      "invalid schema: the name 'bad name' must be an identifier (letters, digits and underscores, not starting with a digit)"
    )
  );

  // __proto__ and prototype are refused.
  $.check`dangerous names are reserved`(
    $.eq(
      schemaError(JSON.parse('{"__proto__":{"type":"string"}}')),
      "invalid schema: the name '__proto__' is reserved"
    ),
    $.eq(
      schemaError({ prototype: { type: 'string' } }),
      "invalid schema: the name 'prototype' is reserved"
    )
  );
});


/******************************************************************************/


/* Each field property must have the right type and range. */
aegis.test`Rejects Bad Field Properties`(() => {
  // sensitive and nullable must be booleans.
  $.check`booleans are booleans`(
    $.eq(
      schemaError({ a: { type: 'string', sensitive: 'yes' } }),
      "invalid schema: 'a' has a non-boolean 'sensitive'"
    ),
    $.eq(
      schemaError({ a: { type: 'string', nullable: 1 } }),
      "invalid schema: 'a' has a non-boolean 'nullable'"
    )
  );

  // A non-string doc is refused.
  $.check`the doc is a string`(
    $.eq(
      schemaError({ a: { type: 'string', doc: 3 } }),
      "invalid schema: 'a' has a non-string doc"
    )
  );

  // An empty env name, or one with whitespace or '=', is refused.
  $.check`the env name must be usable`(
    $.eq(
      schemaError({ a: { type: 'string', env: '' } }),
      "invalid schema: 'a' has an invalid env name"
    ),
    $.eq(
      schemaError({ a: { type: 'string', env: 'A=B' } }),
      "invalid schema: 'a' has an invalid env name"
    ),
    $.eq(
      schemaError({ a: { type: 'string', env: 'A B' } }),
      "invalid schema: 'a' has an invalid env name"
    )
  );

  // A dashed or spaced arg name is refused.
  $.check`the arg name must be a flag name`(
    $.eq(
      schemaError({ a: { type: 'string', arg: '--a' } }),
      "invalid schema: 'a' has an invalid arg name"
    ),
    $.eq(
      schemaError({ a: { type: 'string', arg: 'a b' } }),
      "invalid schema: 'a' has an invalid arg name"
    )
  );

  // A non-letter, two characters, or a missing arg all fail.
  $.check`the short name is one letter and needs an arg`(
    $.eq(
      schemaError({ a: { type: 'string', short: 'ab' } }),
      "invalid schema: 'a' has an invalid short name"
    ),
    $.eq(
      schemaError({ a: { type: 'string', arg: 'one', short: '1' } }),
      "invalid schema: 'a' has an invalid short name"
    ),
    $.eq(
      schemaError({ a: { type: 'string', arg: 'what', short: '?' } }),
      "invalid schema: 'a' has an invalid short name"
    ),
    $.eq(
      schemaError({ a: { type: 'string', short: 'a' } }),
      "invalid schema: 'a' has a short name but no arg name"
    )
  );

  // A one character environment name is usable, so it is allowed.
  $.check`a one character env name is allowed`(
    $.eq(defineConfig({ a: { type: 'string', env: 'X' } }).has('a'), true)
  );

  // A runtime field is derived from the context, so it has no wiring and it
  // needs a default to derive its value from.
  $.check`a runtime field has no wiring and needs a default`(
    $.eq(
      schemaError({ a: { type: 'string', runtime: 'yes', default: 'x' } }),
      "invalid schema: 'a' has a non-boolean 'runtime'"
    ),
    $.eq(
      schemaError({ a: { type: 'string', runtime: true, env: 'A', default: 'x' } }),
      "invalid schema: 'a' is a runtime field and must not have an env name"
    ),
    $.eq(
      schemaError({ a: { type: 'string', runtime: true, arg: 'a', default: 'x' } }),
      "invalid schema: 'a' is a runtime field and must not have an arg name"
    ),
    $.eq(
      schemaError({ a: { type: 'string', runtime: true, short: 'a', default: 'x' } }),
      "invalid schema: 'a' is a runtime field and must not have a short name"
    ),
    $.eq(
      schemaError({ a: { type: 'string', runtime: true } }),
      "invalid schema: 'a' is a runtime field and needs a function default"
    ),
    $.eq(
      schemaError({ a: { type: 'string', runtime: true, default: 'x' } }),
      "invalid schema: 'a' is a runtime field and needs a function default"
    )
  );

  // A non-function validate is refused.
  $.check`validate is a function`(
    $.eq(
      schemaError({ a: { type: 'string', validate: 'nope' } }),
      "invalid schema: 'a' has a non-function validate"
    )
  );

  // A text bound fails, and a min above the max fails.
  $.check`bounds are numbers and ordered`(
    $.eq(
      schemaError({ a: { type: 'integer', min: '1' } }),
      "invalid schema: 'a' has a non-numeric 'min'"
    ),
    $.eq(
      schemaError({ a: { type: 'integer', min: 10, max: 1 } }),
      "invalid schema: 'a' has a min that is larger than its max"
    )
  );
});


/******************************************************************************/


/* A property that belongs to one type must not be used by another. */
aegis.test`Rejects Type Specific Mistakes`(() => {
  // An enum with no values, or a bad value, fails.
  $.check`an enum needs values`(
    $.eq(
      schemaError({ a: { type: 'enum' } }),
      "invalid schema: 'a' is an enum without values"
    ),
    $.eq(
      schemaError({ a: { type: 'enum', values: [] } }),
      "invalid schema: 'a' is an enum without values"
    ),
    $.eq(
      schemaError({ a: { type: 'enum', values: ['ok', true] } }),
      "invalid schema: 'a' has an enum value that is not a string or a number"
    )
  );

  // values on a string field is refused.
  $.check`values belong to an enum`(
    $.eq(
      schemaError({ a: { type: 'string', values: ['ok'] } }),
      "invalid schema: 'a' has values but is not an enum"
    )
  );

  // Array only properties, and a usable item type, are enforced.
  $.check`items and separator belong to an array`(
    $.eq(
      schemaError({ a: { type: 'string', items: 'string' } }),
      "invalid schema: 'a' has items but is not an array"
    ),
    $.eq(
      schemaError({ a: { type: 'string', separator: ';' } }),
      "invalid schema: 'a' has a separator but is not an array"
    ),
    $.eq(
      schemaError({ a: { type: 'array', items: 'nope' } }),
      "invalid schema: 'a' uses the unknown item type 'nope'"
    ),
    $.eq(
      schemaError({ a: { type: 'array', separator: '' } }),
      "invalid schema: 'a' has an invalid separator"
    ),
    $.eq(
      schemaError({ a: { type: 'array', separator: '\\' } }),
      "invalid schema: 'a' has an invalid separator"
    ),
    $.eq(
      schemaError({ a: { type: 'array', separator: 'a\\b' } }),
      "invalid schema: 'a' has an invalid separator"
    ),
    $.eq(
      schemaError({ a: { type: 'array', items: 'enum' } }),
      "invalid schema: 'a' cannot use 'enum' as an item type; an enum needs its own values"
    )
  );

  // An empty or blank protocol fails.
  $.check`protocols belong to a url`(
    $.eq(
      schemaError({ a: { type: 'string', protocols: ['https:'] } }),
      "invalid schema: 'a' has protocols but is not a url"
    ),
    $.eq(
      schemaError({ a: { type: 'url', protocols: [] } }),
      "invalid schema: 'a' has invalid protocols"
    ),
    $.eq(
      schemaError({ a: { type: 'url', protocols: [''] } }),
      "invalid schema: 'a' has an invalid protocol '' (expected a lowercase scheme followed by a colon, such as 'https:')"
    )
  );

  // A protocol has the form of URL.protocol: a lowercase scheme and a colon.
  // A typo fails when the config is defined, not on the first load.
  $.check`protocols have the URL form`(
    $.eq(
      schemaError({ a: { type: 'url', protocols: ['https'] } }),
      "invalid schema: 'a' has an invalid protocol 'https' (expected a lowercase scheme followed by a colon, such as 'https:')"
    ),
    $.eq(
      schemaError({ a: { type: 'url', protocols: ['HTTPS:'] } }),
      "invalid schema: 'a' has an invalid protocol 'HTTPS:' (expected a lowercase scheme followed by a colon, such as 'https:')"
    ),
    $.eq(
      schemaError({ a: { type: 'url', protocols: ['https::'] } }),
      "invalid schema: 'a' has an invalid protocol 'https::' (expected a lowercase scheme followed by a colon, such as 'https:')"
    ),
    $.eq(
      schemaError({ a: { type: 'url', protocols: [3] } }),
      "invalid schema: 'a' has an invalid protocol '3' (expected a lowercase scheme followed by a colon, such as 'https:')"
    ),
    $.eq(
      schemaError({ a: { type: 'url', protocols: ['https:', 'https:'] } }),
      "invalid schema: 'a' has a duplicate protocol 'https:'"
    ),
    $.eq(
      schemaError({ a: { type: 'url', protocols: ['http:', 'https:'] } }),
      undefined
    )
  );

  // allowZero on an integer is refused.
  $.check`allowZero belongs to a port`(
    $.eq(
      schemaError({ a: { type: 'integer', allowZero: true } }),
      "invalid schema: 'a' has allowZero but is not a port"
    )
  );

  // A bound on a type that does not read it is refused.
  $.check`bounds need a type that supports them`(
    $.eq(
      schemaError({ a: { type: 'boolean', min: 1 } }),
      "invalid schema: 'a' has min or max but the 'boolean' type does not accept bounds"
    ),
    $.eq(
      schemaError({ a: { type: 'url', max: 3 } }),
      "invalid schema: 'a' has min or max but the 'url' type does not accept bounds"
    ),
    $.eq(
      schemaError({ a: { type: 'enum', values: ['a'], min: 0 } }),
      "invalid schema: 'a' has min or max but the 'enum' type does not accept bounds"
    ),
    $.eq(
      schemaError({ a: { type: '*', max: 1 } }),
      "invalid schema: 'a' has min or max but the '*' type does not accept bounds"
    )
  );

  // Bounds above 65535, or at zero, fail.
  $.check`port bounds must leave a possible value`(
    $.eq(
      schemaError({ a: { type: 'port', min: 70000 } }),
      "invalid schema: 'a' has port bounds with no allowed value"
    ),
    $.eq(
      schemaError({ a: { type: 'port', max: 0 } }),
      "invalid schema: 'a' has port bounds with no allowed value"
    )
  );
});


/******************************************************************************/


/* Two fields cannot share a name for the same layer. */
aegis.test`Rejects Duplicate Wiring`(() => {
  // A repeated env name is refused.
  $.check`two fields cannot share an env name`(
    $.eq(
      schemaError({
        a: { type: 'string', env: 'SHARED' },
        b: { type: 'string', env: 'SHARED' },
      }),
      "invalid schema: the env name 'SHARED' is used by both 'a' and 'b'"
    )
  );

  // A repeated arg name is refused.
  $.check`two fields cannot share an arg name`(
    $.eq(
      schemaError({
        a: { type: 'string', arg: 'thing' },
        b: { type: 'string', arg: 'thing' },
      }),
      "invalid schema: the arg name 'thing' is used by both 'a' and 'b'"
    )
  );

  // A repeated short name is refused.
  $.check`two fields cannot share a short name`(
    $.eq(
      schemaError({
        a: { type: 'string', arg: 'alpha', short: 'a' },
        b: { type: 'string', arg: 'beta', short: 'a' },
      }),
      "invalid schema: the short name 'a' is used by both 'a' and 'b'"
    )
  );

  // A short name that is another field's arg name fails.
  $.check`a short name cannot collide with an arg name`(
    $.eq(
      schemaError({
        a: { type: 'string', arg: 'x' },
        b: { type: 'string', arg: 'beta', short: 'x' },
      }),
      "invalid schema: the short name 'x' conflicts with the arg name of 'a'"
    )
  );

  // A field with the same arg and short name fails.
  $.check`an arg name cannot be a short name`(
    $.eq(
      schemaError({
        a: { type: 'string', arg: 'x', short: 'x' },
      }),
      "invalid schema: the short name 'x' conflicts with the arg name of 'a'"
    )
  );
});


/******************************************************************************/


/* describe() reports the schema metadata for help output. */
aegis.test`Describe`(() => {
  const config = defineConfig({
    app: {
      name: { type: 'string', doc: 'the application name', default: 'demo' },
      port: { type: 'port', doc: 'the port', env: 'PORT', arg: 'port', short: 'p', default: 3000 },
    },
    secret: { type: 'string', sensitive: true, required: true },
    tags: { type: 'array', items: 'string', min: 1, max: 3, separator: ';', default: [] },
    publicUrl: { type: 'url', protocols: ['https:'], default: null, nullable: true },
    level: { type: 'enum', values: ['error', 'info'], default: 'info' },
    nextPort: { type: 'integer', default: ({ get }) => get('app.port') + 1 },
    zero: { type: 'port', allowZero: true, default: 0 },
  });

  const described = config.describe();

  // The fields come out in schema order with dotted paths.
  $.check`describe lists every field in schema order`(
    $.deepEquals(described.map(field => field.path), [
      'app.name',
      'app.port',
      'secret',
      'tags',
      'publicUrl',
      'level',
      'nextPort',
      'zero',
    ])
  );

  // A field with no wiring gets nulls and false flags.
  $.check`a plain field carries its metadata`(
    $.deepEquals(described[0], {
      path: 'app.name',
      type: 'string',
      doc: 'the application name',
      env: null,
      arg: null,
      short: null,
      required: false,
      nullable: false,
      sensitive: false,
      default: 'demo',
      dynamic: false,
      runtime: false,
    })
  );

  // env, arg, short and default are reported.
  $.check`the env and command line wiring are described`(
    $.eq(described[1].env, 'PORT'),
    $.eq(described[1].arg, 'port'),
    $.eq(described[1].short, 'p'),
    $.eq(described[1].default, 3000)
  );

  // required and sensitive are reported.
  $.check`a required sensitive field is described`(
    $.eq(described[2].required, true),
    $.eq(described[2].sensitive, true),
    $.eq(described[2].default, null)
  );

  // items, min and max are reported.
  $.check`array bounds and item type are described`(
    $.eq(described[3].items, 'string'),
    $.eq(described[3].min, 1),
    $.eq(described[3].max, 3)
  );

  // The protocol list is reported.
  $.check`url protocols are described`(
    $.deepEquals(described[4].protocols, ['https:'])
  );

  // The allowed values are reported.
  $.check`enum values are described`(
    $.deepEquals(described[5].values, ['error', 'info'])
  );

  // A dynamic default is flagged, has no value and still needs a value.
  $.check`a dynamic default is marked as such`(
    $.eq(described[6].dynamic, true),
    $.eq(described[6].default, null),
    $.eq(described[6].required, true)
  );

  const nullable = defineConfig({
    computed: { type: 'string', nullable: true, default: () => undefined },
  }).describe()[0];

  // A nullable dynamic default can fall back to null.
  $.check`a nullable dynamic default is not required`(
    $.eq(nullable.dynamic, true),
    $.eq(nullable.required, false)
  );

  const requiredNullable = defineConfig({
    requiredNullable: { type: 'string', nullable: true, required: true },
  }).describe()[0];

  // A nullable field is never required, because null is a value.
  $.check`a required nullable field is not required`(
    $.eq(requiredNullable.required, false)
  );

  // allowZero is reported.
  $.check`allowZero is described`(
    $.eq(described[7].allowZero, true),
    $.eq(described[7].default, 0)
  );

  // nullable and separator are reported.
  $.check`nullable and separator are described`(
    $.eq(described[0].nullable, false),
    $.eq(described[3].separator, ';')
  );

  // Only the declared properties are present.
  $.check`properties that were not declared are not invented`(
    $.eq(Object.hasOwn(described[0], 'values'), false),
    $.eq(Object.hasOwn(described[0], 'items'), false),
    $.eq(Object.hasOwn(described[0], 'allowZero'), false)
  );
});


/******************************************************************************/


/* describe() must not share values with the config. */
aegis.test`Describe Copies`(() => {
  const config = defineConfig({
    any: { type: '*', default: { nested: { value: 1 } } },
    secret: { type: 'string', sensitive: true, default: 'hunter2' },
  });

  const described = config.describe();

  // A sensitive default is hidden in the output.
  $.check`a sensitive default is redacted`(
    $.eq(described[1].default, '[REDACTED]')
  );

  described[0].default.nested.value = 99;

  // Changing the result does not change the config.
  $.check`a described default is a copy`(
    $.eq(config.describe()[0].default.nested.value, 1)
  );
});


/******************************************************************************/


/* What a config may do before load() is called. */
aegis.test`Access Before Load`(() => {
  const config = defineConfig({
    logging: {
      level: { type: 'enum', values: ['info', 'debug'], default: 'info' },
    },
  });

  // has() answers from the schema alone.
  $.check`has sees groups and fields without a load`(
    $.eq(config.has('logging'), true),
    $.eq(config.has('logging.level'), true),
    $.eq(config.has('nope'), false),
    $.eq(config.has(''), false),
    $.eq(config.has(3), false)
  );

  // get() asks for a load first.
  $.check`get refuses to work before a load`(
    $.throwsMessage(() => config.get(), 'configuration has not been loaded; call load() first'),
    $.throwsMessage(() => config.get('logging.level'), 'configuration has not been loaded; call load() first')
  );

  // dump() asks for a load first.
  $.check`dump refuses to work before a load`(
    $.throwsMessage(() => config.dump(), 'configuration has not been loaded; call load() first')
  );

  // The inspector says the config is not loaded.
  $.check`inspect explains that the config is not loaded`(
    $.eq(inspect(config), 'Config (not loaded)')
  );

  // describe() needs no values.
  $.check`describe works without a load`(
    $.eq(config.describe().length, 1)
  );
});


/******************************************************************************/


/* Options given to defineConfig for one config. */
aegis.test`Instance Options`(() => {
  const config = defineConfig(
    { types: { upper: { coerce: value => value.toUpperCase() } } },
    { value: { type: 'upper', default: 'abc' } }
  );

  config.load(isolatedOptions());

  // A type from the options applies to this config.
  $.check`an instance type can be used by its schema`(
    $.eq(config.get('value'), 'ABC')
  );

  // The two-argument form is options first and schema second.
  $.check`config options come before the schema`(
    $.throwsMessage(
      () => defineConfig(
        { value: { type: 'string', default: 'x' } },
        { redactionText: '***' }
      ),
      "unknown config option 'value'"
    )
  );

  // A misspelled option is named, and the options object must be plain.
  $.check`unknown config options are rejected`(
    $.throwsMessage(
      () => defineConfig({ nope: true }, {}),
      "unknown config option 'nope'"
    ),
    $.throwsMessage(() => defineConfig(new Map(), {}), 'config options must be an object'),
    $.throwsMessage(() => defineConfig(new Set(), {}), 'config options must be an object'),
    $.throwsMessage(
      () => defineConfig(new (class Options {})(), {}),
      'config options must be an object'
    )
  );

  // An empty or non-string redaction text fails.
  $.check`the redaction text must be usable`(
    $.throwsMessage(() => defineConfig({ redactionText: '' }, {}), 'redactionText must be a non-empty string'),
    $.throwsMessage(() => defineConfig({ redactionText: 3 }, {}), 'redactionText must be a non-empty string')
  );

  // An array in place of an object fails.
  $.check`instance types must be an object`(
    $.throwsMessage(() => defineConfig({ types: [] }, {}), 'types must be an object'),
    $.throwsMessage(() => defineConfig({ parsers: [] }, {}), 'parsers must be an object')
  );
});


/******************************************************************************/


/* Environment names, inference and the instance prefix. */
aegis.test`Environment Naming`(() => {
  const inferred = defineConfig({
    port: { type: 'port', env: infer },
    server: {
      port: { type: 'port', env: infer },
      host: { type: 'string', env: 'HOST' },
    },
    plain: { type: 'string' },
  });

  const envOf = (config, path) => config.describe().find(field => field.path === path).env;

  $.check`the infer sentinel derives names from field paths`(
    $.eq(envOf(inferred, 'port'), 'PORT'),
    $.eq(envOf(inferred, 'server.port'), 'SERVER_PORT'),
    $.eq(envOf(inferred, 'server.host'), 'HOST'),
    $.eq(envOf(inferred, 'plain'), null)
  );

  // The sentinel is the shared registry symbol so separate library copies agree.
  $.check`infer is the shared symbol`(
    $.eq(infer, Symbol.for('@odatnurd/agordisto.inferEnvVar')),
    $.eq(typeof infer, 'symbol'),
    $.eq(
      envOf(defineConfig({ a: { type: 'string', env: Symbol.for('@odatnurd/agordisto.inferEnvVar') } }), 'a'),
      'A'
    )
  );

  // A local symbol with the same text is not the sentinel.
  $.check`only the shared infer symbol is accepted`(
    $.eq(
      schemaError({ a: { type: 'string', env: Symbol('@odatnurd/agordisto.inferEnvVar') } }),
      "invalid schema: 'a' has an invalid env name"
    ),
    $.eq(
      schemaError({ a: { type: 'string', env: Symbol() } }),
      "invalid schema: 'a' has an invalid env name"
    )
  );

  // Runtime fields still have no env wiring.
  $.check`runtime fields reject infer`(
    $.eq(
      schemaError({ a: { type: 'string', runtime: true, env: infer, default: () => 'x' } }),
      "invalid schema: 'a' is a runtime field and must not have an env name"
    )
  );

  // Prefix applies to explicit and inferred names as given, with no separator.
  const prefixed = defineConfig(
    { envPrefix: 'APP_' },
    {
      port: { type: 'port', env: infer },
      service: {
        name: { type: 'string', env: 'NAME' },
        plain: { type: 'string' },
      },
    }
  );

  $.check`envPrefix is prepended to every env name`(
    $.eq(envOf(prefixed, 'port'), 'APP_PORT'),
    $.eq(envOf(prefixed, 'service.name'), 'APP_NAME'),
    $.eq(envOf(prefixed, 'service.plain'), null)
  );

  const exact = defineConfig({ envPrefix: 'app' }, { value: { type: 'string', env: 'VALUE' } });
  const exactInferred = defineConfig(
    { envPrefix: 'app' },
    { server: { port: { type: 'port', env: infer } } }
  );
  $.check`envPrefix is attached exactly as given`(
    $.eq(envOf(exact, 'value'), 'appVALUE'),
    $.eq(envOf(exactInferred, 'server.port'), 'appSERVER_PORT')
  );

  // Validation for the option.
  $.check`envPrefix must be a usable string`(
    $.throwsMessage(
      () => defineConfig({ envPrefix: '' }, {}),
      "envPrefix must be a non-empty string without whitespace or '='"
    ),
    $.throwsMessage(
      () => defineConfig({ envPrefix: 'APP ' }, {}),
      "envPrefix must be a non-empty string without whitespace or '='"
    ),
    $.throwsMessage(
      () => defineConfig({ envPrefix: 'APP=1' }, {}),
      "envPrefix must be a non-empty string without whitespace or '='"
    ),
    $.throwsMessage(
      () => defineConfig({ envPrefix: 3 }, {}),
      "envPrefix must be a non-empty string without whitespace or '='"
    )
  );

  // Collisions are checked on final names after prefixing.
  $.check`env collisions use inferred and prefixed names`(
    $.eq(
      schemaError({
        port: { type: 'port', env: infer },
        other: { type: 'port', env: 'PORT' },
      }),
      "invalid schema: the env name 'PORT' is used by both 'port' and 'other'"
    ),
    $.eq(
      schemaError({
        foo: { bar: { type: 'string', env: infer } },
        foo_bar: { type: 'string', env: infer },
      }),
      "invalid schema: the env name 'FOO_BAR' is used by both 'foo.bar' and 'foo_bar'"
    ),
    $.throwsMessage(
      () => defineConfig(
        { envPrefix: 'APP_' },
        {
          port: { type: 'port', env: infer },
          other: { type: 'port', env: 'PORT' },
        }
      ),
      "invalid schema: the env name 'APP_PORT' is used by both 'port' and 'other'"
    )
  );

  // The caller's schema is not changed, even when inference or a prefix fills
  // in the name.
  const schema = {
    server: {
      port: { type: 'port', env: infer },
      host: { type: 'string', env: 'HOST' },
    },
    plain: { type: 'string' },
  };
  const options = { envPrefix: 'APP_' };
  defineConfig(options, schema);
  const second = defineConfig({ envPrefix: 'OTHER_' }, schema);

  $.check`defining a config does not change the schema or options`(
    $.eq(schema.server.port.env, infer),
    $.eq(schema.server.host.env, 'HOST'),
    $.eq(Object.hasOwn(schema.plain, 'env'), false),
    $.eq(options.envPrefix, 'APP_'),
    $.deepEquals(Object.keys(options), ['envPrefix']),
    $.eq(envOf(second, 'server.port'), 'OTHER_SERVER_PORT'),
    $.eq(envOf(second, 'server.host'), 'OTHER_HOST')
  );
});


/******************************************************************************/
