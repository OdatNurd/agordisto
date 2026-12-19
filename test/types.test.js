import { aegis, $ } from '@axel669/aegis';

import { ConfigValidationError, defineConfig, formatDuration, registerType } from '../lib/index.js';
import { caught, validationError } from './aegis_setup.js';
import { isolatedOptions, removeDir, tempDir, writeFile } from './helpers.js';


/******************************************************************************/


export const name = 'Types';


/* Load a one-field schema with no files, environment or command line unless a
 * test asks for them. */
const load = (field, options = {}) => defineConfig({ value: field }).load(isolatedOptions(options));

const value = (field, options = {}) => load(field, options).get('value');

const failure = (field, options = {}) =>
  validationError(caught(() => load(field, options)));

const errorOf = (field, options = {}) => {
  const result = failure(field, options);
  return result === null ? null : result.errors[0];
};

/* Load a field that has a usable default and then try to override it with a
 * value that a file or a set() call could provide. */
const setError = (field, bad) => {
  const config = load({ required: false, ...field });
  const result = validationError(caught(() => config.set('value', bad)));

  return result === null ? null : result.errors[0];
};

const fromEnv = (field, text) => load({ env: 'VALUE', ...field }, { env: { VALUE: text } });

const envValue = (field, text) => fromEnv(field, text).get('value');

const envError = (field, text) => {
  const result = validationError(caught(() => fromEnv(field, text)));

  return result === null ? null : result.errors[0];
};


/* A global type used by the custom type tests, plus two types that are only
 * useful because they fail in a specific way. Registering these must happen
 * before the configs that use them are defined. */
registerType('shout', {
  coerce: source => (typeof source === 'string' ? source.toUpperCase() : source),
  validate: source => (typeof source === 'string' ? true : 'expected text to shout'),
});

registerType('boom', {
  coerce: () => {
    throw new Error('boom failed');
  },
});

registerType('maybe', {
  validate: source => (source === 'yes' ? true : 'expected yes'),
});

/* A type that names the exact value that failed, the way the array type does
 * for its items. */
registerType('tagged', {
  coerce() {
    throw Object.assign(new Error('tagged failed'), { value: 'inner' });
  },
});

registerType('deep', {
  validate() {
    throw Object.assign(new Error('deep no'), { value: 'leaf' });
  },
});


const filesDir = tempDir('types');
writeFile(filesDir, 'string.json', '{"value": 3}');
writeFile(filesDir, 'integer.json', '{"value": "3"}');
writeFile(filesDir, 'url.json', '{"value": "https://example.com/x"}');
writeFile(filesDir, 'array.json', '{"value": "a,b"}');
writeFile(filesDir, 'list.env', 'VALUE=a\\,b,c\n');
writeFile(filesDir, 'list-quoted.env', 'VALUE="a\\,b,c"\n');
writeFile(filesDir, 'list-quoted-double.env', 'VALUE="a\\\\,b,c"\n');
writeFile(filesDir, 'list-newline.env', 'VALUE="a\\nb,c"\n');
writeFile(filesDir, 'items.json', '{"value": ["a", 3]}');
writeFile(filesDir, 'duration.json', '{"value": "1h30m"}');
writeFile(filesDir, 'shout.json', '{"value": "hello"}');
writeFile(filesDir, 'cidr.json', '{"value": "172.36.1.0/24"}');
writeFile(filesDir, 'cidr-object.json', '{"value": {"address": "10.1.0.0", "prefix": 16}}');


/******************************************************************************/


/* The string type takes text as it is and checks a length range. */
aegis.test`String`(() => {
  // A plain default passes through unchanged.
  $.check`a string default is returned`(
    $.eq(value({ type: 'string', default: 'text' }), 'text')
  );

  // An empty variable is a string, not a missing value.
  $.check`an empty environment value is a valid string`(
    $.eq(envValue({ type: 'string' }, ''), '')
  );

  // A value below min or above max fails.
  $.check`the length range is enforced`(
    $.eq(
      envError({ type: 'string', min: 2 }, 'a').message,
      'expected at least 2 characters, received "a"'
    ),
    $.eq(
      envError({ type: 'string', max: 3 }, 'abcd').message,
      'expected at most 3 characters, received "abcd"'
    )
  );

  // A length on the bound is accepted.
  $.check`the bounds are inclusive`(
    $.eq(envValue({ type: 'string', min: 2, max: 3 }, 'ab'), 'ab'),
    $.eq(envValue({ type: 'string', min: 2, max: 3 }, 'abc'), 'abc')
  );
});


/******************************************************************************/


/* The boolean type reads a known word from the environment only. */
aegis.test`Boolean`(() => {
  const accepted = [
    ['true', true],
    ['TRUE', true],
    ['yes', true],
    ['on', true],
    ['ON', true],
    ['enabled', true],
    ['1', true],
    [' false ', false],
    ['False', false],
    ['no', false],
    ['off', false],
    ['Off', false],
    ['disabled', false],
    ['0', false],
  ];

  for (const [text, expected] of accepted) {
    // Each accepted spelling maps to true or false.
    $.check`'${text}' reads as ${expected}`(
      $.eq(envValue({ type: 'boolean' }, text), expected)
    );
  }

  // A word that is not in the list fails.
  $.check`anything else is a failure`(
    $.eq(
      envError({ type: 'boolean' }, 'yep').message,
      'expected a boolean (true, false, 1, 0, yes or no, on or off, enabled or disabled), received "yep"'
    ),
    $.eq(
      envError({ type: 'boolean' }, 'maybe').message,
      'expected a boolean (true, false, 1, 0, yes or no, on or off, enabled or disabled), received "maybe"'
    )
  );

  // A flag sets true and its --no- form sets false.
  $.check`the command line can set both values`(
    $.eq(value({ type: 'boolean', arg: 'value' }, { argv: ['--value'] }), true),
    $.eq(value({ type: 'boolean', arg: 'value' }, { argv: ['--no-value'] }), false)
  );

  // A string from set() is not read as a boolean.
  $.check`a non-boolean from a file or set is not coerced`(
    $.eq(
      setError({ type: 'boolean', default: true }, 'true').message,
      'expected a boolean (true, false, 1, 0, yes or no, on or off, enabled or disabled), received "true"'
    )
  );
});


/******************************************************************************/


/* The number type is finite and can have a lower and upper bound. */
aegis.test`Number`(() => {
  // Plain, padded and exponent forms all parse.
  $.check`numbers are read from strings`(
    $.eq(envValue({ type: 'number' }, '3.5'), 3.5),
    $.eq(envValue({ type: 'number' }, ' 42 '), 42),
    $.eq(envValue({ type: 'number' }, '1e3'), 1000)
  );

  // An empty or non-numeric value fails.
  $.check`empty and non-numeric strings fail`(
    $.eq(
      envError({ type: 'number' }, '').message,
      'expected a finite number, received ""'
    ),
    $.eq(
      envError({ type: 'number' }, 'abc').message,
      'expected a finite number, received "abc"'
    ),
    $.eq(
      envError({ type: 'number' }, 'Infinity').message,
      'expected a finite number, received "Infinity"'
    )
  );

  // min, max and both together each give their own message.
  $.check`the range is enforced one end at a time`(
    $.eq(
      envError({ type: 'number', min: 1 }, '0').message,
      'expected a number of at least 1, received "0"'
    ),
    $.eq(
      envError({ type: 'number', max: 2 }, '3').message,
      'expected a number of at most 2, received "3"'
    ),
    $.eq(
      envError({ type: 'number', min: 1, max: 2 }, '3').message,
      'expected a number between 1 and 2, received "3"'
    )
  );

  // A string outside the environment is not coerced.
  $.check`a string from a file or set is not a number`(
    $.eq(
      setError({ type: 'number', default: 1 }, '2').message,
      'expected a finite number, received "2"'
    )
  );

  // A non-finite number is refused.
  $.check`NaN and Infinity are not finite`(
    $.eq(setError({ type: 'number', default: 1 }, Number.NaN).message, 'expected a finite number, received NaN'),
    $.eq(setError({ type: 'number', default: 1 }, Number.POSITIVE_INFINITY).message, 'expected a finite number, received Infinity')
  );
});


/******************************************************************************/


/* The integer type refuses a fraction rather than cutting it down. */
aegis.test`Integer`(() => {
  // Plain, padded and .0 forms are integers.
  $.check`integers are read from strings`(
    $.eq(envValue({ type: 'integer' }, '3'), 3),
    $.eq(envValue({ type: 'integer' }, '03'), 3),
    $.eq(envValue({ type: 'integer' }, '3.0'), 3)
  );

  // 3.5 fails from the environment and from set().
  $.check`a fraction is not cut down`(
    $.eq(
      envError({ type: 'integer' }, '3.5').message,
      'expected an integer, received "3.5"'
    ),
    $.eq(
      setError({ type: 'integer', default: 1 }, 3.5).message,
      'expected an integer, received 3.5'
    )
  );

  // A value outside min and max fails.
  $.check`the range is enforced`(
    $.eq(
      envError({ type: 'integer', min: 2, max: 4 }, '5').message,
      'expected an integer between 2 and 4, received "5"'
    )
  );
});


/******************************************************************************/


/* The port type is an integer from 1 to 65535 unless it is widened. */
aegis.test`Port`(() => {
  // Both ends of the range are accepted.
  $.check`a normal port is accepted`(
    $.eq(envValue({ type: 'port' }, '8080'), 8080),
    $.eq(envValue({ type: 'port' }, '1'), 1),
    $.eq(envValue({ type: 'port' }, '65535'), 65535)
  );

  // Zero, 65536 and a negative number fail.
  $.check`the default range starts at one`(
    $.eq(
      envError({ type: 'port' }, '0').message,
      'expected a port number between 1 and 65535, received "0"'
    ),
    $.eq(
      envError({ type: 'port' }, '65536').message,
      'expected a port number between 1 and 65535, received "65536"'
    ),
    $.eq(
      envError({ type: 'port' }, '-1').message,
      'expected a port number between 1 and 65535, received "-1"'
    )
  );

  // allowZero moves the lower bound down to zero.
  $.check`zero is allowed when it is asked for`(
    $.eq(envValue({ type: 'port', allowZero: true }, '0'), 0),
    $.eq(
      envError({ type: 'port', allowZero: true }, '65536').message,
      'expected a port number between 0 and 65535, received "65536"'
    )
  );

  // A fraction fails from set().
  $.check`a fraction is not a port`(
    $.eq(
      setError({ type: 'port', default: 80 }, 3000.5).message,
      'expected a port number, received 3000.5'
    )
  );

  // min and max narrow the bounds and the message.
  $.check`a schema can narrow the range`(
    $.eq(
      envError({ type: 'port', min: 8000 }, '7000').message,
      'expected a port number between 8000 and 65535, received "7000"'
    ),
    $.eq(
      envError({ type: 'port', max: 9000 }, '9001').message,
      'expected a port number between 1 and 9000, received "9001"'
    )
  );
});


/******************************************************************************/


/* The url type turns a string into a URL object. */
aegis.test`URL`(() => {
  const parsed = envValue({ type: 'url' }, 'https://example.com/a?b=1');

  // The value is a URL with the same href.
  $.check`an environment value becomes a URL instance`(
    $.instanceof(parsed, URL),
    $.eq(parsed.href, 'https://example.com/a?b=1')
  );

  // A default string is parsed too.
  $.check`a string default is coerced`(
    $.instanceof(value({ type: 'url', default: 'https://example.com/' }), URL)
  );

  const cloned = (() => {
    const original = new URL('https://example.com/copy');
    const config = load({ type: 'url', default: 'https://example.com/' });
    config.set('value', original);
    const stored = config.get('value');

    return stored instanceof URL && stored !== original && stored.href === original.href;
  })();

  // The stored URL is a copy, not the object that was given.
  $.check`a URL from a set() call is cloned`(
    $.eq(cloned, true)
  );

  // A protocol list rejects a protocol that is not in it.
  $.check`protocols can be limited`(
    $.eq(
      envValue({ type: 'url', protocols: ['http:', 'https:'] }, 'http://example.com/').protocol,
      'http:'
    ),
    $.includes(
      envError({ type: 'url', protocols: ['https:'] }, 'http://example.com/').message,
      'the protocol "http:" is not allowed (expected one of: https:)'
    )
  );

  // Text that is not a URL fails.
  $.check`an unusable string is rejected`(
    $.eq(
      envError({ type: 'url' }, 'not a url').message,
      'expected a URL, received "not a url"'
    )
  );

  // A number from set() fails.
  $.check`a non-string is rejected strictly`(
    $.eq(
      setError({ type: 'url', default: 'https://example.com/' }, 3).message,
      'expected a URL, received 3'
    )
  );
});


/******************************************************************************/


/* The enum type allows only the values that the schema lists. */
aegis.test`Enum`(() => {
  // The match is exact, so a different case fails.
  $.check`a string enum uses the exact value`(
    $.eq(envValue({ type: 'enum', values: ['error', 'info'] }, 'info'), 'info'),
    $.eq(
      envError({ type: 'enum', values: ['error', 'info'] }, 'INFO').message,
      'expected one of: "error", "info", received "INFO"'
    )
  );

  // A number reads from its text in the environment.
  $.check`a numeric enum accepts the string form`(
    $.eq(envValue({ type: 'enum', values: [1, 2, 3] }, '2'), 2),
    $.eq(envValue({ type: 'enum', values: [1, 2, 3] }, ' 2 '), 2),
    $.eq(
      envError({ type: 'enum', values: [1, 2, 3] }, 'two').message,
      'expected one of: 1, 2, 3, received "two"'
    )
  );

  // The text form is not accepted from set().
  $.check`a numeric enum is strict from a file or set`(
    $.eq(
      setError({ type: 'enum', values: [1, 2, 3], default: 1 }, '2').message,
      'expected one of: 1, 2, 3, received "2"'
    )
  );

  // An empty value is not a zero.
  $.check`an empty string does not become zero`(
    $.eq(
      envError({ type: 'enum', values: [0, 1] }, '').message,
      'expected one of: 0, 1, received ""'
    )
  );
});


/******************************************************************************/


/* The array type splits a text value and checks each item. */
aegis.test`Array`(() => {
  // Items are split on the separator and trimmed.
  $.check`a comma separated value is split and trimmed`(
    $.deepEquals(envValue({ type: 'array' }, 'a,b,c'), ['a', 'b', 'c']),
    $.deepEquals(envValue({ type: 'array' }, ' a , b '), ['a', 'b'])
  );

  // Empty items stay, wherever they are.
  $.check`empty items are kept`(
    $.deepEquals(envValue({ type: 'array' }, 'a,,b'), ['a', '', 'b']),
    $.deepEquals(envValue({ type: 'array' }, 'a,b,'), ['a', 'b', '']),
    $.deepEquals(envValue({ type: 'array' }, ' a , b , '), ['a', 'b', '']),
    $.deepEquals(envValue({ type: 'array' }, 'a,b,,'), ['a', 'b', '', ''])
  );

  // A leading separator makes an empty item too.
  $.check`a leading separator makes an empty item`(
    $.deepEquals(envValue({ type: 'array' }, ',a,b'), ['', 'a', 'b']),
    $.deepEquals(envValue({ type: 'array' }, ','), ['', ''])
  );

  // An empty text or [] gives an empty list.
  $.check`an empty value is an empty array`(
    $.deepEquals(envValue({ type: 'array' }, ''), []),
    $.deepEquals(envValue({ type: 'array' }, '   '), []),
    $.deepEquals(envValue({ type: 'array' }, '[]'), [])
  );

  // A bracketed value is read as JSON.
  $.check`JSON in the environment is parsed`(
    $.deepEquals(envValue({ type: 'array', items: 'integer' }, '[1,2,3]'), [1, 2, 3]),
    $.deepEquals(envValue({ type: 'array' }, '["a","b"]'), ['a', 'b'])
  );

  // JSON elements keep their JSON types in a text value too.
  $.check`JSON elements are not converted from text`(
    $.eq(
      envError({ type: 'array' }, '[1,2,3]').message,
      'at index 0: expected a string, received 1'
    ),
    $.eq(
      envError({ type: 'array', items: 'integer' }, '["1","2"]').message,
      'at index 0: expected an integer, received "1"'
    )
  );

  // Text without brackets is a plain separated list.
  $.check`a value without brackets is a separated list`(
    $.deepEquals(envValue({ type: 'array' }, 'not json,other'), ['not json', 'other'])
  );

  // A broken JSON value fails as an array.
  $.check`malformed JSON fails as an array`(
    $.eq(
      envError({ type: 'array' }, '[1,').message,
      'expected an array, received "[1,"'
    )
  );

  // A bad item names its index.
  $.check`items are checked by index`(
    $.includes(
      envError({ type: 'array', items: 'integer' }, '[1,"2"]').message,
      'at index 1: expected an integer'
    )
  );

  // The report shows the item, not the whole array.
  $.check`a bad item shows the item from a file`(
    $.eq(
      errorOf({ type: 'array', items: 'string' }, { files: ['items.json'], cwd: filesDir }).message,
      'at index 1: expected a string, received 3'
    ),
    $.eq(
      envError({ type: 'array' }, '[1,2]').message,
      'at index 0: expected a string, received 1'
    ),
    $.eq(
      setError({ type: 'array', items: 'string', default: [] }, ['a', 3]).message,
      'at index 1: expected a string, received 3'
    )
  );

  // A numeric item that is not finite keeps the text that was typed.
  $.check`a bad number keeps the typed text`(
    $.eq(
      envError({ type: 'array', items: 'integer' }, '1,x').message,
      'at index 1: expected an integer, received "x"'
    ),
    $.eq(
      errorOf(
        { type: 'array', items: 'integer', arg: 'value' },
        { argv: ['--value', '3', '--value', 'x'] }
      ).message,
      'at index 1: expected an integer, received "x"'
    )
  );

  // An undefined item is shown rather than left out.
  $.check`an undefined item is shown`(
    $.eq(
      setError({ type: 'array', items: 'string', default: [] }, [undefined]).message,
      'at index 0: expected a string, received undefined'
    )
  );

  // An object item is shown in the report.
  $.check`an object item is shown`(
    $.eq(
      setError({ type: 'array', items: 'string', default: [] }, [{ a: 1 }]).message,
      'at index 0: expected a string, received { a: 1 }'
    )
  );

  // A nested array error names the deepest item.
  $.check`a nested array names the deepest item`(
    $.eq(
      errorOf({ type: 'array', items: 'array', default: [[1, 2]] }).message,
      'at index 0: at index 0: expected a string, received 1'
    )
  );

  // A rule for the whole array still shows the whole array.
  $.check`a length error shows the whole array`(
    $.eq(
      errorOf(
        { type: 'array', items: 'string', min: 3 },
        { files: ['items.json'], cwd: filesDir }
      ).message,
      "expected at least 3 items, received [ 'a', 3 ]"
    )
  );

  // A sensitive array never shows the item.
  $.check`sensitive items stay redacted`(
    $.eq(
      errorOf(
        { type: 'array', items: 'string', sensitive: true },
        { files: ['items.json'], cwd: filesDir }
      ).message,
      'invalid value (value redacted)'
    )
  );

  // A custom item type can name its own failing value, from coerce or validate.
  $.check`a custom item can name its value`(
    $.eq(
      errorOf({ type: 'array', items: 'tagged', default: ['x'] }).message,
      'item 0: tagged failed, received "inner"'
    ),
    $.eq(
      errorOf({ type: 'array', items: 'deep', default: ['x'] }).message,
      'at index 0: deep no, received "leaf"'
    )
  );

  // min and max count items.
  $.check`the length range is enforced`(
    $.eq(
      envError({ type: 'array', min: 2 }, 'one').message.startsWith('expected at least 2 items'),
      true
    ),
    $.eq(
      envError({ type: 'array', max: 2 }, 'a,b,c').message.startsWith('expected at most 2 items'),
      true
    )
  );

  // A backslash keeps the separator or itself as literal text.
  $.check`a backslash escapes the separator and itself`(
    $.deepEquals(envValue({ type: 'array' }, 'a\\,b,c'), ['a,b', 'c']),
    $.deepEquals(envValue({ type: 'array' }, 'a\\\\b,c'), ['a\\b', 'c']),
    $.deepEquals(envValue({ type: 'array' }, 'C:\\temp,a'), ['C:\\temp', 'a']),
    $.deepEquals(envValue({ type: 'array' }, 'a\\'), ['a\\']),
    $.deepEquals(envValue({ type: 'array' }, '\\,a'), [',a'])
  );

  // The escape works with a custom separator, including a longer one.
  $.check`escapes work with a custom separator`(
    $.deepEquals(envValue({ type: 'array', separator: ';' }, 'a\\;b;c'), ['a;b', 'c']),
    $.deepEquals(envValue({ type: 'array', separator: '::' }, 'a\\::b::c'), ['a::b', 'c']),
    $.deepEquals(envValue({ type: 'array', separator: ';' }, 'a\\\\;b'), ['a\\', 'b'])
  );

  // A chosen separator splits the value.
  $.check`the separator can be changed`(
    $.deepEquals(envValue({ type: 'array', separator: ';' }, 'a;b;'), ['a', 'b', '']),
    $.deepEquals(envValue({ type: 'array', separator: '; ' }, 'a; b; '), ['a', 'b', '']),
    $.deepEquals(envValue({ type: 'array', separator: ' ' }, 'a b '), ['a', 'b', ''])
  );

  // A backslash survives env file parsing and escapes the separator.
  $.check`a backslash escape works through an env file`(
    $.deepEquals(
      load({ type: 'array', env: 'VALUE' }, { cwd: filesDir, envFiles: 'list.env' }).get('value'),
      ['a,b', 'c']
    )
  );

  // A quoted env value reaches the array layer as parsed text.
  $.check`a quoted env value is parsed before the list is split`(
    $.deepEquals(
      load({ type: 'array', env: 'VALUE' }, { cwd: filesDir, envFiles: 'list-quoted.env' }).get('value'),
      ['a,b', 'c']
    ),
    $.deepEquals(
      load({ type: 'array', env: 'VALUE' }, { cwd: filesDir, envFiles: 'list-quoted-double.env' }).get('value'),
      ['a\\', 'b', 'c']
    ),
    $.deepEquals(
      load({ type: 'array', env: 'VALUE' }, { cwd: filesDir, envFiles: 'list-newline.env' }).get('value'),
      ['a\nb', 'c']
    )
  );

  // Repeated flags build the list. Each option is one item, without unescaping.
  $.check`the command line repeats the option`(
    $.deepEquals(
      value({ type: 'array', arg: 'value' }, { argv: ['--value', 'a', '--value', 'b'] }),
      ['a', 'b']
    ),
    $.deepEquals(
      value({ type: 'array', arg: 'value' }, { argv: ['--value', 'a\\,b', '--value', 'c'] }),
      ['a\\,b', 'c']
    ),
    $.deepEquals(
      value({ type: 'array', arg: 'value' }, { argv: ['--value', 'only'] }),
      ['only']
    ),
    $.deepEquals(
      value({ type: 'array', arg: 'value', default: [] }, { argv: [] }),
      []
    )
  );

  // A string in a file is not split.
  $.check`a string from a file is not an array`(
    $.eq(
      errorOf({ type: 'array' }, { files: ['array.json'], cwd: filesDir }).message,
      'expected an array, received "a,b"'
    )
  );
});


/******************************************************************************/


/* The * type accepts any value and keeps it as it is. */
aegis.test`Wildcard`(() => {
  // An object default stays an object.
  $.check`an object is accepted and kept together`(
    $.deepEquals(
      value({ type: '*', default: { a: 1, b: [2, 3] } }),
      { a: 1, b: [2, 3] }
    )
  );

  // The environment always gives a string.
  $.check`an environment value stays a string`(
    $.eq(envValue({ type: '*' }, 'anything'), 'anything')
  );

  // required, optional and nullable work as usual.
  $.check`the normal required rules still apply`(
    $.eq(errorOf({ type: '*' }).code, 'missing'),
    $.eq(value({ type: '*', required: false }), undefined),
    $.eq(value({ type: '*', default: null, nullable: true }), null)
  );

  const schema = { any: { type: '*', default: { nested: { value: 1 } } } };
  const first = defineConfig(schema).load(isolatedOptions());
  first.get('any').nested.value = 99;
  const second = defineConfig(schema).load(isolatedOptions());

  // Changing one config does not touch the next one.
  $.check`a static default is copied for each config`(
    $.eq(second.get('any').nested.value, 1)
  );
});


/******************************************************************************/


/* A type can be registered for every config or for one of them. */
aegis.test`Custom Types`(() => {
  // The registered coerce and validate are used.
  $.check`a global type can coerce and validate`(
    $.eq(envValue({ type: 'shout' }, 'hello'), 'HELLO'),
    $.eq(
      setError({ type: 'shout', default: 'x' }, 3).message,
      'expected text to shout, received 3'
    )
  );

  // The message from validate appears in the error.
  $.check`a custom validator message is used`(
    $.eq(
      envError({ type: 'maybe' }, 'no').message,
      'expected yes, received "no"'
    )
  );

  // An error thrown by coerce stops the load.
  $.check`a custom coerce error is used`(
    $.eq(
      errorOf({ type: 'boom', default: 'x', required: false }).message,
      'boom failed, received "x"'
    )
  );

  // A custom type can name the exact value that failed, outside an array too.
  $.check`a custom type can name the value`(
    $.eq(
      errorOf({ type: 'tagged', default: 'x' }).message,
      'tagged failed, received "inner"'
    ),
    $.eq(
      errorOf({ type: 'deep', default: 'x' }).message,
      'deep no, received "leaf"'
    )
  );

  // A custom type can be the item type of an array.
  $.check`a custom type works as an item type`(
    $.deepEquals(envValue({ type: 'array', items: 'shout' }, 'a,b'), ['A', 'B'])
  );

  // A custom type sees and coerces strings from a config file too.
  $.check`a custom type coerces a string from a config file`(
    $.eq(
      value({ type: 'shout' }, { files: ['shout.json'], cwd: filesDir }),
      'HELLO'
    )
  );

  // A type given to defineConfig applies to that config only.
  $.check`an instance type is used by its schema`(
    $.eq(
      (() => {
        const config = defineConfig(
          { types: { half: { coerce: source => source / 2 } } },
          { value: { type: 'half', default: 4 } }
        );

        config.load(isolatedOptions());
        return config.get('value');
      })(),
      2
    )
  );

  // A name that exists cannot be registered again.
  $.check`a duplicate registration is refused`(
    $.throwsMessage(
      () => registerType('shout', {}),
      "the 'shout' type is already registered"
    ),
    $.throwsMessage(
      () => registerType('string', {}),
      "the 'string' type is already registered"
    )
  );

  // An empty name, a space, or a bad member is refused.
  $.check`a bad definition is refused`(
    $.throwsMessage(() => registerType('', {}), 'a type name must be a non-empty string'),
    $.throwsMessage(() => registerType('x y', {}), "the type name 'x y' must not contain whitespace"),
    $.throwsMessage(() => registerType('bad_shape', 3), "the 'bad_shape' type requires a definition object"),
    $.throwsMessage(() => registerType('bad_bounds', { bounds: 'yes' }), "the bounds member of the 'bad_bounds' type must be a boolean"),
    $.throwsMessage(() => registerType('bad_coerce', { coerce: 3 }), "the coerce member of the 'bad_coerce' type must be a function"),
    $.throwsMessage(() => registerType('bad_validate', { validate: 3 }), "the validate member of the 'bad_validate' type must be a function")
  );

  // A type opts into min and max with bounds: true, then reads them itself.
  const sized = {
    bounds: true,
    validate(source, { field }) {
      return source.length < field.min
        ? `expected at least ${field.min} characters`
        : true;
    },
  };

  const bounded = defineConfig(
    { types: { sized } },
    { value: { type: 'sized', min: 3, max: 4, default: 'abc' } }
  ).load(isolatedOptions());

  $.check`a custom type can accept and enforce bounds`(
    $.eq(bounded.get('value'), 'abc'),
    $.eq(
      validationError(caught(() => bounded.set('value', 'ab'))).errors[0].message,
      'expected at least 3 characters, received "ab"'
    ),
    $.throwsMessage(
      () => defineConfig(
        { types: { plain: {} } },
        { value: { type: 'plain', min: 1 } }
      ),
      "invalid schema: 'value' has min or max but the 'plain' type does not accept bounds"
    )
  );
});


/******************************************************************************/


/* A value from a file keeps the type that JSON gave it. */
aegis.test`Files Are Strict`(() => {
  // A JSON number does not become a string.
  $.check`a number is not a string`(
    $.eq(
      errorOf({ type: 'string' }, { files: ['string.json'], cwd: filesDir }).message,
      'expected a string, received 3'
    )
  );

  // A JSON string does not become an integer.
  $.check`a string is not an integer`(
    $.eq(
      errorOf({ type: 'integer' }, { files: ['integer.json'], cwd: filesDir }).message,
      'expected an integer, received "3"'
    )
  );

  // A url field still parses a string.
  $.check`a URL string is explicitly coercible`(
    $.eq(
      load({ type: 'url' }, { files: ['url.json'], cwd: filesDir }).get('value').href,
      'https://example.com/x'
    )
  );
});


/******************************************************************************/


/* A nullable field turns an empty value into null. */
aegis.test`Nullable`(() => {
  // An empty variable gives null for each type.
  $.check`an empty string is null for a nullable field`(
    $.eq(envValue({ type: 'integer', nullable: true }, ''), null),
    $.eq(envValue({ type: 'boolean', nullable: true }, ''), null),
    $.eq(envValue({ type: 'url', nullable: true }, ''), null),
    $.eq(envValue({ type: 'string', nullable: true }, ''), null)
  );

  // Without nullable an empty value must still fit the type.
  $.check`an empty string fails when the field is not nullable`(
    $.eq(
      envError({ type: 'integer' }, '').message,
      'expected an integer, received ""'
    ),
    $.eq(envValue({ type: 'string' }, ''), '')
  );

  // No value at all gives null, even when the field is required.
  $.check`a missing nullable field resolves to null`(
    $.eq(value({ type: 'integer', nullable: true }), null),
    $.eq(value({ type: 'integer', nullable: true, required: true }), null)
  );
});


/* A null value must pass load, set and validate. */
aegis.test`Nullable Validation`(() => {
  const config = defineConfig({
    text: { type: 'string', default: null, nullable: true },
    url: { type: 'url', default: null, nullable: true },
    level: { type: 'enum', values: ['info'], default: null, nullable: true },
    port: { type: 'port', default: null, nullable: true },
    count: { type: 'number', default: null, nullable: true },
    flag: { type: 'boolean', default: null, nullable: true },
  }).load(isolatedOptions());

  // Every type accepts null when nullable is set.
  $.check`validate accepts a nullable null`(
    $.eq(config.validate(), config),
    $.eq(config.get('text'), null),
    $.eq(config.get('port'), null)
  );

  config.set('text', null);

  // set(null) keeps null and validate accepts it.
  $.check`a nullable null survives a set and validate`(
    $.eq(config.get('text'), null),
    $.eq(config.source('text'), 'set'),
    $.eq(config.validate(), config)
  );
});


/* A custom type that throws is reported as a validation error. */
aegis.test`A Throwing Type`(() => {
  const throwing = {
    validate() {
      throw new Error('the type said no');
    },
  };

  const top = caught(() => defineConfig(
    { types: { pick: throwing } },
    { value: { type: 'pick', default: 'x' } }
  ).load(isolatedOptions()));

  // A thrown error becomes an error entry for the field.
  $.check`a throwing top-level validate is an aggregated error`(
    $.instanceof(top, ConfigValidationError),
    $.eq(top.errors[0].path, 'value'),
    $.eq(top.errors[0].message, 'the type said no, received "x"')
  );

  const item = caught(() => defineConfig(
    { types: { pick: throwing } },
    { list: { type: 'array', items: 'pick', default: ['x'] } }
  ).load(isolatedOptions()));

  // The index of the item is in the message.
  $.check`a throwing item validate names the index`(
    $.instanceof(item, ConfigValidationError),
    $.eq(item.errors[0].message.includes('at index 0: the type said no'), true)
  );

  const secret = caught(() => defineConfig(
    { types: { pick: throwing } },
    { value: { type: 'pick', default: 'hunter2', sensitive: true } }
  ).load(isolatedOptions()));

  // A sensitive field hides the thrown message.
  $.check`a sensitive type error is redacted`(
    $.eq(secret.errors[0].message, 'invalid value (value redacted)'),
    $.eq(secret.message.includes('hunter2'), false)
  );

  let strict = false;
  const later = {
    validate() {
      if (strict === true) {
        throw new Error('now invalid');
      }

      return true;
    },
  };

  const config = defineConfig(
    { types: { pick: later } },
    { value: { type: 'pick', default: 'x' } }
  ).load(isolatedOptions());

  strict = true;
  const checked = caught(() => config.validate());

  // A type that throws after load fails validate.
  $.check`validate catches a type that throws now`(
    $.instanceof(checked, ConfigValidationError),
    $.eq(checked.errors[0].message, 'now invalid, received "x"')
  );
});


/* The duration type reads a number with a unit and stores milliseconds. */
aegis.test`Duration`(() => {
  // Each unit and the grouped forms become milliseconds.
  $.check`durations are read as milliseconds`(
    $.eq(envValue({ type: 'duration' }, '500ms'), 500),
    $.eq(envValue({ type: 'duration' }, '30s'), 30000),
    $.eq(envValue({ type: 'duration' }, '5m'), 300000),
    $.eq(envValue({ type: 'duration' }, '2h'), 7200000),
    $.eq(envValue({ type: 'duration' }, '3d'), 259200000),
    $.eq(envValue({ type: 'duration' }, '1h30m'), 5400000),
    $.eq(envValue({ type: 'duration' }, '1h25m15s'), 5115000),
    $.eq(envValue({ type: 'duration' }, '3d4h'), 273600000)
  );

  // A fraction of a unit is rounded to a whole millisecond, and zero is valid.
  $.check`fractions and zero are accepted`(
    $.eq(envValue({ type: 'duration' }, '1.5h'), 5400000),
    $.eq(envValue({ type: 'duration' }, '0s'), 0)
  );

  // A number is already milliseconds; a string works from a default or a file.
  $.check`a number and a string from other layers work`(
    $.eq(value({ type: 'duration', default: 1500 }), 1500),
    $.eq(value({ type: 'duration', default: '2h' }), 7200000),
    $.eq(
      load({ type: 'duration' }, { cwd: filesDir, files: ['duration.json'] }).get('value'),
      5400000
    )
  );

  // A string without a unit, or with a gap or an unknown unit, fails.
  $.check`a duration needs a unit for each part`(
    $.eq(
      envError({ type: 'duration' }, '30').message,
      'expected a duration such as 30s, 5m, 1h30m or 3d4h, received "30"'
    ),
    $.eq(
      envError({ type: 'duration' }, '1h 30m').message,
      'expected a duration such as 30s, 5m, 1h30m or 3d4h, received "1h 30m"'
    ),
    $.eq(
      envError({ type: 'duration' }, '1w').message,
      'expected a duration such as 30s, 5m, 1h30m or 3d4h, received "1w"'
    )
  );

  // A negative number fails, and the bounds are given in milliseconds.
  $.check`number values and bounds are checked`(
    $.eq(
      setError({ type: 'duration', default: 0 }, -1).message,
      'expected a duration such as 30s, 5m, 1h30m or 3d4h, received -1'
    ),
    $.eq(
      envError({ type: 'duration', min: 5000 }, '1s').message,
      'expected a duration of at least 5000 milliseconds, received "1s"'
    ),
    $.eq(
      envError({ type: 'duration', max: 1000 }, '2s').message,
      'expected a duration of at most 1000 milliseconds, received "2s"'
    ),
    $.eq(envValue({ type: 'duration', min: 5000, max: 10000 }, '5s'), 5000)
  );

  // Milliseconds are exact only up to Number.MAX_SAFE_INTEGER, so a value past
  // that point is refused rather than stored with a silent loss of precision.
  $.check`a value past the exact range fails`(
    $.eq(
      envError({ type: 'duration' }, '104250000d').message,
      'expected a duration such as 30s, 5m, 1h30m or 3d4h, received "104250000d"'
    )
  );
});


/* formatDuration() turns a stored value back into text for display. */
aegis.test`Format Duration`(() => {
  // The largest unit comes first and a zero part is left out.
  $.check`milliseconds become duration text`(
    $.eq(formatDuration(0), '0ms'),
    $.eq(formatDuration(1), '1ms'),
    $.eq(formatDuration(1500), '1s500ms'),
    $.eq(formatDuration(300000), '5m'),
    $.eq(formatDuration(5400000), '1h30m'),
    $.eq(formatDuration(5115000), '1h25m15s'),
    $.eq(formatDuration(273600000), '3d4h')
  );

  // Every text that it returns is read back as the same number of milliseconds,
  // including the largest value that a duration can hold.
  $.check`the text reads back as the same value`(
    $.eq(envValue({ type: 'duration' }, formatDuration(0)), 0),
    $.eq(envValue({ type: 'duration' }, formatDuration(1500)), 1500),
    $.eq(envValue({ type: 'duration' }, formatDuration(5400000)), 5400000),
    $.eq(
      envValue({ type: 'duration' }, formatDuration(Number.MAX_SAFE_INTEGER)),
      Number.MAX_SAFE_INTEGER
    )
  );

  // A value that is not a whole number of milliseconds is refused, because no
  // duration can hold it.
  $.check`a bad argument fails`(
    $.throwsMessage(
      () => formatDuration(-1),
      'formatDuration() needs a whole number of milliseconds, zero or more'
    ),
    $.throwsMessage(
      () => formatDuration(1.5),
      'formatDuration() needs a whole number of milliseconds, zero or more'
    ),
    $.throwsMessage(
      () => formatDuration('30s'),
      'formatDuration() needs a whole number of milliseconds, zero or more'
    )
  );
});


/******************************************************************************/


/* The ip type accepts an IPv4 or IPv6 address. */
aegis.test`IP`(() => {
  $.check`IPv4 and IPv6 addresses are accepted`(
    $.eq(envValue({ type: 'ip' }, '192.168.0.1'), '192.168.0.1'),
    $.eq(envValue({ type: 'ip' }, '::1'), '::1'),
    $.eq(envValue({ type: 'ip' }, '2001:db8::1'), '2001:db8::1'),
    $.eq(envValue({ type: 'ip' }, ' 10.0.0.1 '), '10.0.0.1')
  );

  $.check`an address that is not valid fails`(
    $.eq(
      envError({ type: 'ip' }, '999.1.1.1').message,
      'expected an IPv4 or IPv6 address, received "999.1.1.1"'
    ),
    $.eq(
      envError({ type: 'ip' }, 'localhost').message,
      'expected an IPv4 or IPv6 address, received "localhost"'
    ),
    $.eq(
      envError({ type: 'ip' }, '10.0.0').message,
      'expected an IPv4 or IPv6 address, received "10.0.0"'
    )
  );
});


/******************************************************************************/


/* The netmask type stores a dotted quad and accepts a prefix length. */
aegis.test`Netmask`(() => {
  // A dotted quad stays as it is, without leading zeroes.
  $.check`a dotted quad netmask is accepted`(
    $.eq(envValue({ type: 'netmask' }, '255.255.255.0'), '255.255.255.0'),
    $.eq(envValue({ type: 'netmask' }, '255.255.255.000'), '255.255.255.0')
  );

  // A prefix is turned into the dotted quad form.
  $.check`a prefix becomes a dotted quad`(
    $.eq(envValue({ type: 'netmask' }, '24'), '255.255.255.0'),
    $.eq(envValue({ type: 'netmask' }, '/24'), '255.255.255.0'),
    $.eq(envValue({ type: 'netmask' }, '/25'), '255.255.255.128'),
    $.eq(envValue({ type: 'netmask' }, '/0'), '0.0.0.0'),
    $.eq(envValue({ type: 'netmask' }, '/32'), '255.255.255.255'),
    $.eq(value({ type: 'netmask', default: 16 }), '255.255.0.0')
  );

  // A mask with a hole, an out of range octet or prefix, an IPv6 value, and
  // junk all fail.
  $.check`an unusable netmask fails`(
    $.eq(
      envError({ type: 'netmask' }, '255.0.255.0').message,
      'expected a netmask such as 255.255.255.0 or /24, received "255.0.255.0"'
    ),
    $.eq(
      envError({ type: 'netmask' }, '255.255.255.256').message,
      'expected a netmask such as 255.255.255.0 or /24, received "255.255.255.256"'
    ),
    $.eq(
      envError({ type: 'netmask' }, '/33').message,
      'expected a netmask such as 255.255.255.0 or /24, received "/33"'
    ),
    $.eq(
      envError({ type: 'netmask' }, '255.255.0').message,
      'expected a netmask such as 255.255.255.0 or /24, received "255.255.0"'
    ),
    $.eq(
      envError({ type: 'netmask' }, '/64').message,
      'expected a netmask such as 255.255.255.0 or /24, received "/64"'
    ),
    $.eq(
      envError({ type: 'netmask' }, 'ffff:ffff:ffff:ffff::').message,
      'expected a netmask such as 255.255.255.0 or /24, received "ffff:ffff:ffff:ffff::"'
    )
  );
});


/******************************************************************************/


/* The cidr type stores an address and a prefix length. */
aegis.test`CIDR`(() => {
  // The text form becomes the stored pair, and the text is trimmed.
  $.check`a network is split into an address and a prefix`(
    $.deepEquals(envValue({ type: 'cidr' }, '172.16.1.0/24'), {
      address: '172.16.1.0',
      prefix: 24,
    }),
    $.deepEquals(envValue({ type: 'cidr' }, ' 10.0.0.5/8 '), {
      address: '10.0.0.5',
      prefix: 8,
    }),
    $.deepEquals(value({ type: 'cidr', default: { address: '192.168.0.0', prefix: 16 } }), {
      address: '192.168.0.0',
      prefix: 16,
    })
  );

  // A file can hold the text or the object, and both ends of the IPv4 range are
  // valid.
  $.check`a file and the ends of the range work`(
    $.deepEquals(
      load({ type: 'cidr' }, { cwd: filesDir, files: ['cidr.json'] }).get('value'),
      { address: '172.36.1.0', prefix: 24 }
    ),
    $.deepEquals(
      load({ type: 'cidr' }, { cwd: filesDir, files: ['cidr-object.json'] }).get('value'),
      { address: '10.1.0.0', prefix: 16 }
    ),
    $.deepEquals(envValue({ type: 'cidr' }, '0.0.0.0/0'), {
      address: '0.0.0.0',
      prefix: 0,
    }),
    $.deepEquals(envValue({ type: 'cidr' }, '255.255.255.255/32'), {
      address: '255.255.255.255',
      prefix: 32,
    })
  );

  // IPv6 uses the same form, with a prefix up to 128.
  $.check`an IPv6 network uses a longer prefix`(
    $.deepEquals(envValue({ type: 'cidr' }, '2001:db8::/32'), {
      address: '2001:db8::',
      prefix: 32,
    }),
    $.deepEquals(envValue({ type: 'cidr' }, '::1/128'), {
      address: '::1',
      prefix: 128,
    })
  );

  // Text without a slash, an address that is not one, and a prefix that is too
  // long all fail.
  $.check`a network that is not usable fails`(
    $.eq(
      envError({ type: 'cidr' }, '172.16.1.0').message,
      'expected a network such as 172.16.1.0/24, received "172.16.1.0"'
    ),
    $.eq(
      envError({ type: 'cidr' }, 'nope/24').message,
      'expected a network such as 172.16.1.0/24, received "nope/24"'
    ),
    $.eq(
      envError({ type: 'cidr' }, '172.16.1.0/').message,
      'expected a network such as 172.16.1.0/24, received "172.16.1.0/"'
    ),
    $.eq(
      envError({ type: 'cidr' }, '172.16.1.0/33').message,
      'expected a prefix length from 0 to 32, received "172.16.1.0/33"'
    ),
    $.eq(
      envError({ type: 'cidr' }, '2001:db8::/129').message,
      'expected a prefix length from 0 to 128, received "2001:db8::/129"'
    )
  );

  // The object form is checked the same way as the text.
  const network = { address: '172.16.1.0', prefix: 8 };

  $.check`an object that is not a network fails`(
    $.eq(
      setError({ type: 'cidr', default: network }, 'nope').message,
      'expected a network such as 172.16.1.0/24, received "nope"'
    ),
    $.eq(
      setError({ type: 'cidr', default: network }, 24).message,
      'expected a network such as 172.16.1.0/24, received 24'
    ),
    $.eq(
      setError({ type: 'cidr', default: network }, { prefix: 8 }).message,
      'expected a network such as 172.16.1.0/24, received { prefix: 8 }'
    ),
    $.eq(
      setError({ type: 'cidr', default: network }, { address: 'nope', prefix: 8 }).message,
      'expected a network such as 172.16.1.0/24, received { address: \'nope\', prefix: 8 }'
    ),
    $.eq(
      setError({ type: 'cidr', default: network }, { address: '172.16.1.0', prefix: 33 }).message,
      'expected a prefix length from 0 to 32, received { address: \'172.16.1.0\', prefix: 33 }'
    ),
    $.eq(
      setError({ type: 'cidr', default: network }, { address: '172.16.1.0', prefix: -1 }).message,
      'expected a prefix length from 0 to 32, received { address: \'172.16.1.0\', prefix: -1 }'
    ),
    $.eq(
      setError({ type: 'cidr', default: network }, { address: '172.16.1.0', prefix: 1.5 }).message,
      'expected a prefix length from 0 to 32, received { address: \'172.16.1.0\', prefix: 1.5 }'
    )
  );
});


/******************************************************************************/


/* The email type splits a bare address or a name and an address. */
aegis.test`Email`(() => {
  // A bare address has no name.
  $.check`a bare address is accepted`(
    $.deepEquals(envValue({ type: 'email' }, 'user@example.com'), {
      address: 'user@example.com',
      name: null,
    }),
    $.deepEquals(envValue({ type: 'email' }, '  user@example.com '), {
      address: 'user@example.com',
      name: null,
    })
  );

  // A name with the address in angle brackets fills both parts.
  $.check`a name and an address are split`(
    $.deepEquals(envValue({ type: 'email' }, 'Jane Doe <jane@example.com>'), {
      address: 'jane@example.com',
      name: 'Jane Doe',
    }),
    $.deepEquals(envValue({ type: 'email' }, '"Doe, Jane" <jane@example.com>'), {
      address: 'jane@example.com',
      name: 'Doe, Jane',
    }),
    $.deepEquals(envValue({ type: 'email' }, '<jane@example.com>'), {
      address: 'jane@example.com',
      name: null,
    })
  );

  // A value with no usable address fails, and the raw text is shown.
  $.check`an address is required`(
    $.eq(
      envError({ type: 'email' }, 'nope').message,
      'expected an email address, or a name with the address in angle brackets, received "nope"'
    ),
    $.eq(
      envError({ type: 'email' }, 'Jane <nope>').message,
      'expected an email address, or a name with the address in angle brackets, received "Jane <nope>"'
    ),
    $.eq(
      envError({ type: 'email' }, 'a b@example.com').message,
      'expected an email address, or a name with the address in angle brackets, received "a b@example.com"'
    ),
    $.eq(
      envError({ type: 'email' }, 'a@b..c').message,
      'expected an email address, or a name with the address in angle brackets, received "a@b..c"'
    ),
    $.eq(
      envError({ type: 'email' }, 'a@b.c.').message,
      'expected an email address, or a name with the address in angle brackets, received "a@b.c."'
    )
  );
});


/******************************************************************************/


aegis.setup(() => removeDir(filesDir));


/******************************************************************************/
