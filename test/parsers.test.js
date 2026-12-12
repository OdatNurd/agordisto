import { aegis, $ } from '@axel669/aegis';

import {
  ConfigValidationError,
  defineConfig,
  registerParser,
} from '../lib/index.js';
import { caught, validationError } from './aegis_setup.js';
import { isolatedOptions, removeDir, tempDir, writeFile } from './helpers.js';


/******************************************************************************/


export const name = 'File Parsers';


const schema = {
  name: { type: 'string', default: 'default' },
  port: { type: 'port', default: 3000 },
  logging: {
    level: { type: 'enum', values: ['error', 'info', 'debug'], default: 'info' },
    console: { type: 'boolean', default: true },
  },
  meta: { type: '*', default: null, nullable: true },
};


const dir = tempDir('parsers');

writeFile(dir, 'base.json5', `
{
  // A comment and a trailing comma are why json5 is used for both extensions.
  port: 8000,
  logging: { level: 'debug' },
  meta: { a: 1 },
}
`);

writeFile(dir, 'plain.json', `
{
  // JSON5 reads this even though the extension says json.
  name: 'json-with-comment',
}
`);

writeFile(dir, 'override.yaml', `
name: yaml
port: 9000
logging:
  console: false
`);

writeFile(dir, 'upper.YAML', 'name: upper\n');
writeFile(dir, 'empty.yaml', '');
writeFile(dir, 'empty.json', '');
writeFile(dir, 'empty.json5', '');
writeFile(dir, 'blank.json5', '  \n\t\n');
writeFile(dir, 'bad.json5', '{ name: ');
writeFile(dir, 'top.json', '[1, 2, 3]');
writeFile(dir, 'group.json5', "{ logging: 'nope' }");
writeFile(dir, 'unknown.json5', '{ nope: 1, logging: { nope: 2 } }');
writeFile(dir, 'star.json5', '{ meta: { a: 1, b: [2] } }');
writeFile(dir, 'custom.toml', 'name = toml\n');
writeFile(dir, 'value.ini', 'name=ini\n');
writeFile(dir, 'noext', '{}');


/* A tiny parser for the custom format tests; the point is that a format can be
 * added without touching the library. */
const parseKeyValue = text => ({
  name: text.split('=')[1].trim(),
});

registerParser('toml', parseKeyValue);


/******************************************************************************/


const load = (options = {}) => defineConfig(schema).load(isolatedOptions({ cwd: dir, ...options }));

const failure = options =>
  validationError(caught(() => load(options)));


/******************************************************************************/


/* Each supported extension is read by its parser. */
aegis.test`File Formats`(() => {
  // A .json5 file may hold comments and a trailing comma.
  $.check`json5 is read with comments and trailing commas`(
    $.eq(load({ files: ['base.json5'] }).get('port'), 8000),
    $.eq(load({ files: ['base.json5'] }).get('logging.level'), 'debug')
  );

  // A .json file is read by json5 too.
  $.check`json uses the same parser`(
    $.eq(load({ files: ['plain.json'] }).get('name'), 'json-with-comment')
  );

  // Both yaml extensions work, in any case.
  $.check`yaml and yml are read`(
    $.eq(load({ files: ['override.yaml'] }).get('name'), 'yaml'),
    $.eq(load({ files: ['upper.YAML'] }).get('name'), 'upper')
  );

  // An empty file adds no values, in every format.
  $.check`an empty yaml file is an empty configuration`(
    $.eq(load({ files: ['empty.yaml'] }).get('name'), 'default')
  );

  $.check`an empty json or json5 file is an empty configuration`(
    $.eq(load({ files: ['empty.json'] }).get('name'), 'default'),
    $.eq(load({ files: ['empty.json5'] }).get('name'), 'default')
  );

  $.check`a file of whitespace alone is empty`(
    $.eq(load({ files: ['blank.json5'] }).get('name'), 'default')
  );

  // A required file needs to exist; its content can still be empty.
  $.check`an empty required file is skipped`(
    $.eq(
      load({ files: [{ path: 'empty.json', required: true }] }).get('name'),
      'default'
    )
  );

  // files can be one string.
  $.check`a single filename does not need an array`(
    $.eq(load({ files: 'base.json5' }).get('port'), 8000)
  );

  // An entry can be an object with a path.
  $.check`a file entry can carry required`(
    $.eq(
      load({ files: [{ path: 'base.json5', required: true }] }).get('port'),
      8000
    )
  );
});


/******************************************************************************/


/* A later file beats an earlier one, key by key. */
aegis.test`File Precedence`(() => {
  const later = load({ files: ['base.json5', 'override.yaml'] });

  // The keys in the later file change.
  $.check`a later file wins for the keys it sets`(
    $.eq(later.get('name'), 'yaml'),
    $.eq(later.get('port'), 9000),
    $.eq(later.get('logging.console'), false)
  );

  // A key only in the earlier file stays.
  $.check`keys from an earlier file survive`(
    $.eq(later.get('logging.level'), 'debug')
  );

  // Each source names the file that won.
  $.check`provenance names the winning file`(
    $.eq(later.source('port'), 'file:override.yaml'),
    $.eq(later.source('logging.level'), 'file:base.json5'),
    $.eq(later.source('name'), 'file:override.yaml')
  );

  const earlier = load({ files: ['override.yaml', 'base.json5'] });

  // The reverse order gives the other file.
  $.check`the order can be reversed`(
    $.eq(earlier.get('port'), 8000),
    $.eq(earlier.source('port'), 'file:base.json5')
  );
});


/******************************************************************************/


/* A file that cannot be used, and a file that is missing. */
aegis.test`File Errors`(() => {
  const bad = failure({ files: ['bad.json5'] });

  // Broken JSON5 is a parse error for that file.
  $.check`a parse failure is an aggregated error`(
    $.instanceof(bad, ConfigValidationError),
    $.eq(bad.errors.length, 1),
    $.eq(bad.errors[0].code, 'parse'),
    $.eq(bad.errors[0].path, ''),
    $.eq(bad.errors[0].source, 'file:bad.json5'),
    $.eq(bad.errors[0].message.startsWith('cannot parse file:'), true)
  );

  const top = failure({ files: ['top.json'] });

  // An array at the top of a file fails.
  $.check`the top of a file must be an object`(
    $.eq(top.errors[0].code, 'parse'),
    $.eq(top.errors[0].message, 'expected an object at the top level of the file')
  );

  const group = failure({ files: ['group.json5'] });

  // A string in a group fails.
  $.check`a group must be an object in a file`(
    $.eq(group.errors[0].path, 'logging'),
    $.eq(group.errors[0].code, 'parse'),
    $.eq(group.errors[0].message, 'expected an object for this group')
  );

  // A missing file is not an error.
  $.check`a missing file is skipped`(
    $.eq(load({ files: ['not-there.json5'] }).get('name'), 'default')
  );

  // A missing file that is required is an error.
  $.check`a missing required file stops the load`(
    $.throwsMessage(
      () => load({ files: [{ path: 'not-there.json5', required: true }] }),
      'cannot read required configuration file: not-there.json5'
    )
  );

  // An extension with no parser is a parse error for that file.
  const unknown = failure({ files: ['value.ini'] });

  $.check`an unknown extension is an aggregated parse error`(
    $.instanceof(unknown, ConfigValidationError),
    $.eq(unknown.errors.length, 1),
    $.eq(unknown.errors[0].path, ''),
    $.eq(unknown.errors[0].code, 'parse'),
    $.eq(unknown.errors[0].source, 'file:value.ini'),
    $.eq(
      unknown.errors[0].message,
      "cannot parse file: no parser is registered for the '.ini' extension"
    )
  );

  // A missing file needs no parser.
  $.check`a missing file with an unknown extension is skipped`(
    $.eq(load({ files: ['not-there.ini'] }).get('name'), 'default')
  );

  // One file with no parser does not hide another file's problem.
  const mixed = failure({ files: ['value.ini', 'bad.json5'] });

  $.check`an unknown extension does not hide another error`(
    $.eq(mixed.errors.length, 2),
    $.eq(mixed.errors[0].source, 'file:value.ini'),
    $.eq(mixed.errors[1].source, 'file:bad.json5')
  );

  // A file with no extension at all is named as such.
  const noExt = failure({ files: ['noext'] });

  $.check`a file with no extension is named`(
    $.eq(
      noExt.errors[0].message,
      "cannot parse file: no parser is registered for the '(none)' extension"
    )
  );
});


/******************************************************************************/


/* A parser can be registered for every config or for one of them. */
aegis.test`Custom Parsers`(() => {
  // The registered parser reads the file.
  $.check`a globally registered parser is used`(
    $.eq(load({ files: ['custom.toml'] }).get('name'), 'toml')
  );

  const iniName = (() => {
    const config = defineConfig(schema, { parsers: { '.ini': parseKeyValue } });
    config.load(isolatedOptions({ files: ['value.ini'], cwd: dir }));
    return config.get('name');
  })();

  // A parser given to defineConfig is used there.
  $.check`an instance parser is used by its config`(
    $.eq(iniName, 'ini')
  );

  // A registered extension cannot be registered again.
  $.check`a duplicate global parser is refused`(
    $.throwsMessage(() => registerParser('toml', parseKeyValue), "a parser for the '.toml' extension is already registered"),
    $.throwsMessage(() => registerParser('.json', parseKeyValue), "a parser for the '.json' extension is already registered")
  );

  // An empty, non-string or non-function value is refused.
  $.check`a bad parser registration is refused`(
    $.throwsMessage(() => registerParser('', parseKeyValue), 'a parser extension must not be empty'),
    $.throwsMessage(() => registerParser('.x', 3), "the parser for '.x' must be a function"),
    $.throwsMessage(() => registerParser(3, parseKeyValue), 'a parser extension must be a string')
  );
});


/******************************************************************************/


/* A key that the schema does not have, under each strict mode. */
aegis.test`Unknown Keys`(() => {
  const strict = failure({ files: ['unknown.json5'] });

  // The default mode reports each unknown key.
  $.check`unknown keys fail by default`(
    $.instanceof(strict, ConfigValidationError),
    $.deepEquals(strict.errors.map(error => error.path), ['nope', 'logging.nope']),
    $.deepEquals(strict.errors.map(error => error.code), ['unknown', 'unknown']),
    $.deepEquals(strict.errors.map(error => error.message), ['unknown key', 'unknown key'])
  );

  const warnings = [];
  const warned = load({
    files: ['unknown.json5'],
    strict: 'warn',
    onWarn: message => warnings.push(message),
  });

  // warn mode loads and passes each key to onWarn.
  $.check`warn mode loads and reports`(
    $.eq(warned.get('name'), 'default'),
    $.deepEquals(warnings, [
      "unknown configuration key 'nope' in file 'unknown.json5'",
      "unknown configuration key 'logging.nope' in file 'unknown.json5'",
    ])
  );

  const quiet = [];
  const ignored = load({
    files: ['unknown.json5'],
    strict: 'ignore',
    onWarn: message => quiet.push(message),
  });

  // ignore mode loads and says nothing.
  $.check`ignore mode loads without a report`(
    $.eq(ignored.get('name'), 'default'),
    $.eq(quiet.length, 0)
  );

  // A mode that is not one of the three fails.
  $.check`an unknown strict mode is refused`(
    $.throwsMessage(
      () => load({ strict: 'loud' }),
      'strict must be one of: error, warn, ignore'
    )
  );
});


/******************************************************************************/


/* An object in a * field is kept whole. */
aegis.test`Star Field Objects`(() => {
  const config = load({ files: ['star.json5'] });

  // The object is not split into fields.
  $.check`an object in a star field stays whole`(
    $.deepEquals(config.get('meta'), { a: 1, b: [2] }),
    $.eq(config.source('meta'), 'file:star.json5')
  );
});


/******************************************************************************/


aegis.setup(() => removeDir(dir));


/******************************************************************************/
