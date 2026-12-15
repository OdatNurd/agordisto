import { aegis, $ } from '@axel669/aegis';

import {
  ConfigValidationError,
  defineConfig,
  parserError,
  registerParser,
} from '../lib/index.js';
// A second copy of the error module, like a bundle and a host each having their
// own copy of the package.
import { parserError as parserErrorFromCopy } from '../lib/errors.js?second-copy';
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
writeFile(dir, 'bom.json5', "\uFEFF{ name: 'bom-json5' }");
writeFile(dir, 'bom.yaml', '\uFEFFname: bom-yaml\n');
writeFile(dir, 'bom-only.json5', '\uFEFF');
writeFile(dir, 'mid-bom.json5', "{ name: 'a\uFEFFb' }");
writeFile(dir, 'value.bomtext', '\uFEFFname=bomtext\n');
writeFile(dir, 'mid-bom.bomtext', 'name=a\uFEFFb\n');
writeFile(dir, 'custom.toml', 'name = toml\n');
writeFile(dir, 'value.ini', 'name=ini\n');
writeFile(dir, 'noext', '{}');

// A yaml file that fails to parse and holds something secret on the line that
// the yaml message would quote.
writeFile(dir, 'secret.yaml', 'apiKey: hunter2\n  nested: yes\n');
writeFile(dir, 'multiline.yaml', 'a: [1, 2\nb: :\n');
writeFile(dir, 'value.explode', 'name=explode\n');
writeFile(dir, 'value.refuse', 'name=refuse\n');
writeFile(dir, 'value.bare', 'name=bare\n');
writeFile(dir, 'value.column', 'name=column\n');
writeFile(dir, 'value.line', 'name=line\n');
writeFile(dir, 'value.odd', 'name=odd\n');
writeFile(dir, 'value.second', 'name=second\n');


/* A tiny parser for the custom format tests; the point is that a format can be
 * added without touching the library. */
const parseKeyValue = text => ({
  name: text.split('=')[1].trim(),
});

registerParser('toml', parseKeyValue);


/* Parsers that fail in the three ways that a report has to handle: a plain
 * error with a place, a stated reason with a place, and a stated reason
 * alone. */
const parseExplode = () => {
  const error = new Error('parser broke near hunter2');
  error.line = 3;
  error.column = 7;
  throw error;
};

const parseRefuse = () => {
  throw parserError('duplicate key', { line: 2, column: 4 });
};

const parseBare = () => {
  throw parserError('the file is empty in a way that is not allowed');
};

const parseColumn = () => {
  throw parserError('bad byte', { column: 6 });
};

const parseLine = () => {
  throw parserError('short file', { line: 5 });
};

const parseOdd = () => {
  // A parser is free to throw something that is not an Error at all.
  throw 'not an error';
};

const parseSecond = () => {
  throw parserErrorFromCopy('duplicate key', { line: 2, column: 4 });
};

registerParser('explode', parseExplode);
registerParser('refuse', parseRefuse);
registerParser('bare', parseBare);
registerParser('column', parseColumn);
registerParser('line', parseLine);
registerParser('odd', parseOdd);
registerParser('second', parseSecond);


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


/* A UTF-8 byte order mark at the start of a file is not part of the text. */
aegis.test`Byte Order Mark`(() => {
  // The built-in parsers read files saved with a BOM.
  $.check`a leading byte order mark is removed for the built-in parsers`(
    $.eq(load({ files: ['bom.json5'] }).get('name'), 'bom-json5'),
    $.eq(load({ files: ['bom.yaml'] }).get('name'), 'bom-yaml')
  );

  // A file of only a BOM counts as empty and is skipped.
  $.check`a file that holds only a byte order mark is empty`(
    $.eq(load({ files: ['bom-only.json5'] }).get('name'), 'default')
  );

  // Only the mark at the start is removed.
  $.check`a byte order mark inside a value is kept`(
    $.eq(load({ files: ['mid-bom.json5'] }).get('name'), 'a\uFEFFb')
  );

  // A custom parser sees the same clean text as a built-in parser.
  const seen = [];
  const observer = text => {
    seen.push(text);
    return { name: text.split('=')[1].trim() };
  };

  const config = defineConfig(schema, { parsers: { '.bomtext': observer } });
  config.load(isolatedOptions({
    cwd: dir,
    files: ['value.bomtext', 'mid-bom.bomtext'],
  }));

  $.check`a custom parser receives text without the leading byte order mark`(
    $.eq(seen[0], 'name=bomtext\n'),
    $.eq(seen[0].charCodeAt(0) === 0xFEFF, false),
    $.eq(config.get('name'), 'a\uFEFFb')
  );

  $.check`a byte order mark inside the text reaches a custom parser`(
    $.eq(seen[1], 'name=a\uFEFFb\n')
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


/* A file that fails to parse, whatever parser reads it. The report names the
 * file and the place, and never copies the line that failed. */
aegis.test`Parse Errors`(() => {
  // The yaml message quotes the line, which here holds a secret.
  const yaml = failure({ files: ['secret.yaml'] });

  $.check`a yaml error shows the place and no file text`(
    $.eq(yaml.errors[0].code, 'parse'),
    $.eq(yaml.errors[0].source, 'file:secret.yaml'),
    $.eq(yaml.errors[0].message, 'cannot parse file: syntax error at line 1, column 9'),
    $.eq(yaml.errors[0].message.includes('hunter2'), false)
  );

  // JSON5 names the place in its own way and gets the same report.
  const json = failure({ files: ['bad.json5'] });

  $.check`a json5 error shows the place and no file text`(
    $.eq(json.errors[0].message, 'cannot parse file: syntax error at line 1, column 9')
  );

  // An error from a custom parser is not trusted either, but its place is used.
  const custom = failure({ files: ['value.explode'] });

  $.check`a custom parser error shows its place and not its message`(
    $.eq(custom.errors[0].message, 'cannot parse file: syntax error at line 3, column 7')
  );

  // A parser that states a reason has it shown, because it promised that the
  // message holds no file text.
  const stated = failure({ files: ['value.refuse'] });

  $.check`a parser error shows the reason that the parser states`(
    $.eq(stated.errors[0].message, 'cannot parse file: duplicate key at line 2, column 4')
  );

  // The mark on the error works when a second copy of the package builds it.
  const second = failure({ files: ['value.second'] });

  $.check`a parser error from another copy keeps its reason`(
    $.eq(second.errors[0].message, 'cannot parse file: duplicate key at line 2, column 4')
  );

  // Without a place, the reason stands alone.
  const bare = failure({ files: ['value.bare'] });

  $.check`a parser error without a place is the reason`(
    $.eq(bare.errors[0].message, 'cannot parse file: the file is empty in a way that is not allowed')
  );

  // A place needs only one of its two parts.
  const column = failure({ files: ['value.column'] });
  const line = failure({ files: ['value.line'] });

  $.check`a line or a column can stand alone`(
    $.eq(column.errors[0].message, 'cannot parse file: bad byte at column 6'),
    $.eq(line.errors[0].message, 'cannot parse file: short file at line 5')
  );

  // Something that is not an Error is still safe to report.
  const odd = failure({ files: ['value.odd'] });

  $.check`a value that is not an Error is a syntax error`(
    $.eq(odd.errors[0].message, 'cannot parse file: syntax error')
  );

  // Detail mode shows the message from the parser, for debugging.
  const detail = validationError(caught(() => defineConfig(schema, { parseErrors: 'detail' })
    .load(isolatedOptions({ cwd: dir, files: ['value.explode'] }))));

  $.check`detail mode shows the parser message`(
    $.eq(detail.errors[0].message.includes('parser broke near hunter2'), true)
  );

  // A built-in parser keeps its own message for that mode too.
  const detailYaml = validationError(caught(() => defineConfig(schema, { parseErrors: 'detail' })
    .load(isolatedOptions({ cwd: dir, files: ['secret.yaml'] }))));

  $.check`detail mode shows the built-in parser message`(
    $.eq(detailYaml.errors[0].message.includes('Nested mappings'), true),
    $.eq(detailYaml.errors[0].message.endsWith('\n'), false)
  );

  // A multi-line detail message still takes one line in the report.
  const detailMultiline = validationError(caught(() => defineConfig(schema, { parseErrors: 'detail' })
    .load(isolatedOptions({ cwd: dir, files: ['multiline.yaml'] }))));

  $.check`a multi-line parser detail message is collapsed in the report`(
    $.eq(detailMultiline.errors.length, 1),
    $.eq(detailMultiline.message.split('\n').length, 2),
    $.eq(detailMultiline.message.startsWith('Configuration validation failed (1 error):\n  - [file:multiline.yaml]: cannot parse file: '), true),
    $.eq(detailMultiline.message.includes('a: [1, 2 b: :'), true),
    $.eq(detailMultiline.errors[0].message.includes('\n'), true)
  );

  // Any other mode is refused.
  $.check`an unknown parse error mode is refused`(
    $.throwsMessage(
      () => defineConfig(schema, { parseErrors: 'loud' }),
      'parseErrors must be one of: safe, detail'
    )
  );

  // The error is a normal Error, so a parser can build it and throw it.
  $.check`a parser error is an Error with a name`(
    $.instanceof(parserError('nope'), Error),
    $.eq(parserError('nope').name, 'ParserError'),
    $.eq(parserError('nope').message, 'nope')
  );

  // A place must be a whole number of one or more, and only these two keys.
  $.check`a bad parser error place is refused`(
    $.throwsMessage(
      () => parserError('nope', { line: 0 }),
      'a parser error line must be a whole number of 1 or more'
    ),
    $.throwsMessage(
      () => parserError('nope', { column: 1.5 }),
      'a parser error column must be a whole number of 1 or more'
    ),
    $.throwsMessage(
      () => parserError('nope', { col: 2 }),
      "unknown parser error position option 'col'"
    ),
    $.throwsMessage(
      () => parserError('nope', new Map()),
      'parser error position options must be an object'
    ),
    $.throwsMessage(
      () => parserError('nope', new Set()),
      'parser error position options must be an object'
    ),
    $.throwsMessage(
      () => parserError('nope', new (class Options {})()),
      'parser error position options must be an object'
    ),
    $.throwsMessage(() => parserError(''), 'a parser error message must be a non-empty string'),
    $.throwsMessage(
      () => parserError('two\nlines'),
      'a parser error message must not contain a newline'
    )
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
