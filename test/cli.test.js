import { aegis, $ } from '@axel669/aegis';

import { ConfigValidationError, defineConfig } from '../lib/index.js';
import { caught, validationError } from './aegis_setup.js';
import { isolatedOptions } from './helpers.js';


/******************************************************************************/


export const name = 'Command Line Arguments';


const schema = {
  port: { type: 'port', env: 'PORT', arg: 'port', short: 'p', default: 3000 },
  log: { type: 'boolean', arg: 'log', short: 'l', default: true },
  verbose: { type: 'boolean', arg: 'verbose', short: 'v', default: false },
  tags: { type: 'array', items: 'string', arg: 'tag', default: [] },
  name: { type: 'string', arg: 'name', default: 'default' },
  plain: { type: 'string', default: 'plain' },
};


const load = (argv, options = {}) => defineConfig(schema).load(isolatedOptions({ argv, ...options }));

const failure = (argv, options = {}) =>
  validationError(caught(() => load(argv, options)));


/******************************************************************************/


/* How an option takes a value: long form, equals form and short alias. */
aegis.test`Reading Values`(() => {
  // `--port 8080`: the next word is the value.
  $.check`a long option takes the next value`(
    $.eq(load(['--port', '8080']).get('port'), 8080)
  );

  // `--port=8080`: the value follows the equals sign.
  $.check`a long option can use equals`(
    $.eq(load(['--port=8080']).get('port'), 8080)
  );

  // `-p 8080`: the short alias takes the next word too.
  $.check`a short option takes the next value`(
    $.eq(load(['-p', '8080']).get('port'), 8080)
  );

  // `--name=` gives an empty string, not a missing value.
  $.check`an empty value is an empty string`(
    $.eq(load(['--name=']).get('name'), '')
  );

  // A word is taken whole, so a space inside it is kept.
  $.check`a value with spaces survives`(
    $.eq(load(['--name', 'a b']).get('name'), 'a b')
  );
});


/******************************************************************************/


/* A boolean option is a switch: it takes no value, and --no- sets it false. */
aegis.test`Booleans`(() => {
  // A bare flag sets the field to true.
  $.check`a boolean option sets true`(
    $.eq(load(['--verbose']).get('verbose'), true)
  );

  // `--no-log` and `--no-verbose` set their field to false.
  $.check`a negative boolean sets false`(
    $.eq(load(['--no-log']).get('log'), false),
    $.eq(load(['--no-verbose']).get('verbose'), false)
  );

  // The short alias sets the same field.
  $.check`a short boolean works`(
    $.eq(load(['-v']).get('verbose'), true)
  );

  // A later flag beats an earlier one, so `--no-log --log` is true.
  $.check`the last negative wins`(
    $.eq(load(['--no-log', '--log']).get('log'), true)
  );
});


/******************************************************************************/


/* An array option collects one value for each time it appears. */
aegis.test`Arrays`(() => {
  // Two occurrences make a two item list, in order.
  $.check`a repeated option builds a list`(
    $.deepEquals(load(['--tag', 'a', '--tag', 'b']).get('tags'), ['a', 'b'])
  );

  // The equals form can repeat as well.
  $.check`equals form repeats too`(
    $.deepEquals(load(['--tag=a', '--tag=b']).get('tags'), ['a', 'b'])
  );

  // One occurrence is a list with one item.
  $.check`one occurrence is a one item list`(
    $.deepEquals(load(['--tag', 'only']).get('tags'), ['only'])
  );

  // No occurrence keeps the empty default.
  $.check`no occurrences is an empty list`(
    $.deepEquals(load([]).get('tags'), [])
  );
});


/******************************************************************************/


/* What the parser skips, and what it leaves alone when it is off. */
aegis.test`Isolation`(() => {
  const config = load(['--other', 'x', 'positional', '--port', '8080', '--nope']);

  // Unknown flags and bare words are skipped without an error.
  $.check`unknown flags and positionals are ignored`(
    $.eq(config.get('port'), 8080),
    $.eq(config.get('name'), 'default')
  );

  // A field with no arg name is never read from argv.
  $.check`a field without an arg is not taken from the command line`(
    $.eq(load(['--plain', 'changed']).get('plain'), 'plain')
  );

  // parseCli: false leaves every field at its default.
  $.check`parsing can be turned off`(
    $.eq(load(['--port', '8080'], { parseCli: false }).get('port'), 3000),
    $.eq(load(['--verbose'], { parseCli: false }).get('verbose'), false)
  );
});


/******************************************************************************/


/* The command line is the strongest layer, and its source is recorded. */
aegis.test`Precedence`(() => {
  const config = load(['--port', '7000'], { env: { PORT: '9000' } });

  // With both set, argv wins and the source names the cli.
  $.check`the command line beats the environment`(
    $.eq(config.get('port'), 7000),
    $.eq(config.source('port'), 'cli:--port')
  );

  const short = load(['-p', '7000'], { env: { PORT: '9000' } });

  // A short flag still records the long name as its source.
  $.check`the provenance names the long flag`(
    $.eq(short.source('port'), 'cli:--port')
  );
});


/******************************************************************************/


/* Options that cannot be read, and values that fail validation. */
aegis.test`Failures`(() => {
  // The last word is a flag, so the error names that flag.
  $.check`a missing string value names the option`(
    $.throwsMessage(
      () => load(['--port']),
      "the '--port' option requires a value"
    ),
    $.throwsMessage(
      () => load(['--name']),
      "the '--name' option requires a value"
    )
  );

  // An array option with no value fails the same way.
  $.check`a missing array value names the option`(
    $.throwsMessage(
      () => load(['--tag']),
      "the '--tag' option requires a value"
    )
  );

  const invalid = failure(['--port', '99999']);

  // A port above 65535 is a validation error on the cli layer.
  $.check`a bad value is a validation error`(
    $.instanceof(invalid, ConfigValidationError),
    $.eq(invalid.errors[0].path, 'port'),
    $.eq(invalid.errors[0].source, 'cli:--port'),
    $.eq(invalid.errors[0].message, 'expected a port number between 1 and 65535, received "99999"')
  );

  const boolean = failure(['--log=maybe']);

  // `--log=maybe` is not a boolean, and the error names the flag.
  $.check`a boolean option with text fails validation`(
    $.eq(boolean.errors[0].source, 'cli:--log'),
    $.eq(boolean.errors[0].message, 'expected a boolean (true, false, 1, 0, yes or no, on or off, enabled or disabled), received "maybe"')
  );

  const list = failure(['--tag', 'a', '--tag', 'b'], {
    env: {},
  });

  // Two plain strings pass, so no error is raised.
  $.check`a list of strings is accepted`(
    $.eq(list, null)
  );
});


/******************************************************************************/
