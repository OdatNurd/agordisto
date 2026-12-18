import { aegis, $ } from '@axel669/aegis';

import './aegis_setup.js';
import { dotenvParser } from '../src/lib/dotenv-mode.js';


/******************************************************************************/


export const name = 'Dotenv editor mode';


/******************************************************************************/


/* A small stand-in for CodeMirror's StringStream, with just the methods the
 * dotenv mode uses. Each call starts with a fresh state so every case is
 * independent. */
function createStream(line) {
  return {
    string: line,
    pos: 0,
    start: 0,

    // Return true at the end of the line.
    eol() {
      return this.pos >= this.string.length;
    },

    // Return true at the start of the line.
    sol() {
      return this.pos === 0;
    },

    // Move the stream position to the end of the line.
    skipToEnd() {
      this.pos = this.string.length;
    },

    // Match a pattern at the current position and advance when it matches.
    match(pattern) {
      const found = this.string.slice(this.pos).match(pattern);
      if (found === null || found.index > 0) {
        return null;
      }
      this.pos += found[0].length;
      return found;
    },
  };
}


/******************************************************************************/


/* Tokenize every line of .env text and return the token labels for each line. */
function tokenize(text) {
  const state = dotenvParser.startState();

  return text.split('\n').map(line => {
    if (line === '') {
      return [];
    }

    const stream = createStream(line);
    const tokens = [];

    while (stream.eol() === false) {
      stream.start = stream.pos;
      const type = dotenvParser.token(stream, state);

      if (stream.pos === stream.start) {
        throw new Error(`The dotenv mode did not advance at "${line}".`);
      }

      if (typeof type === 'string' && type !== '') {
        tokens.push(`${line.slice(stream.start, stream.pos)}:${type}`);
      }

      if (tokens.length > 500) {
        throw new Error(`The dotenv mode looped at "${line}".`);
      }
    }

    return tokens;
  });
}


/******************************************************************************/


/* Flatten the tokenized lines into a single list. */
const flat = text => tokenize(text).flat();


/******************************************************************************/


aegis.test`Dotenv keys, comments and values`(() => {
  $.check`keys, export, comments and ignored lines follow Node 24`(
    $.deepEquals(
      flat([
        '# note',
        'API_KEY=secret',
        '  export   HOST = example.com',
        'INLINE=abc#tail',
        'SPACED = value with spaces',
        'export =weird',
        '"A QUOTED KEY"=ok',
        '=no key',
        'NO_EQUALS',
      ].join('\n')),
      [
        '# note:comment',
        'API_KEY:propertyName', '=:operator', 'secret:string',
        'export:keyword', 'HOST:propertyName', '=:operator', 'example.com:string',
        'INLINE:propertyName', '=:operator', 'abc:string', '#tail:comment',
        'SPACED:propertyName', '=:operator', 'value with spaces:string',
        'export:propertyName', '=:operator', 'weird:string',
        '"A QUOTED KEY":propertyName', '=:operator', 'ok:string',
      ]
    )
  );
});


/******************************************************************************/


aegis.test`Dotenv quoting`(() => {
  const lines = tokenize([
    "SINGLE='one $NAME two'",
    "REF='x ${A} y'",
    'HEREDOC="line1\\nline2"',
    'MULTI="first ${A}',
    'second ${B:-two}"',
    'NEXT=1',
    'AFTER="x" # note',
    'JUNK="x" tail',
    "SINGLE_ESC='it\\'s' tail",
    'BLANK="first',
    '',
    'still quoted"',
    'LAST=ok',
  ].join('\n'));

  $.check`quotes, escapes, multiline values and trailing text follow Node 24`(
    $.deepEquals(lines, [
      ['SINGLE:propertyName', '=:operator', "':string", 'one $NAME two:string', "':string"],
      ['REF:propertyName', '=:operator', "':string", 'x :string', '${A}:variableName', ' y:string', "':string"],
      ['HEREDOC:propertyName', '=:operator', '":string', 'line1:string', '\\n:escape', 'line2:string', '":string'],
      ['MULTI:propertyName', '=:operator', '":string', 'first :string', '${A}:variableName'],
      ['second :string', '${B:-two}:variableName', '":string'],
      ['NEXT:propertyName', '=:operator', '1:string'],
      ['AFTER:propertyName', '=:operator', '":string', 'x:string', '":string', '# note:comment'],
      ['JUNK:propertyName', '=:operator', '":string', 'x:string', '":string'],
      ["SINGLE_ESC:propertyName", '=:operator', "':string", "it\\:string", "':string"],
      ['BLANK:propertyName', '=:operator', '":string', 'first:string'],
      [],
      ['still quoted:string', '":string'],
      ['LAST:propertyName', '=:operator', 'ok:string'],
    ])
  );
});


/******************************************************************************/


aegis.test`Dotenv expansion references`(() => {
  $.check`valid references, escapes and invalid forms follow expandEnv rules`(
    $.deepEquals(
      flat([
        'BARE=$NAME and $ and $$${A}',
        'REFS=${NAME}-${NAME:-fallback}-${NAME:-}',
        'NESTED=${NAME:-${OTHER} more} and ${NAME:-$${OTHER} more}',
        'BAD1=${NAME:+alt}',
        'BAD2=${NAME-default}',
        'BAD3=${}',
        'BAD4=${1BAD}',
        'BAD5=${NAME',
        'HASH=${NAME:-#default}',
        'ESCAPED=$${NAME}',
      ].join('\n')),
      [
        'BARE:propertyName', '=:operator', '$NAME and $ and :string', '$$:escape', '${A}:variableName',
        'REFS:propertyName', '=:operator', '${NAME}:variableName', '-:string',
        '${NAME:-fallback}:variableName', '-:string', '${NAME:-}:variableName',
        'NESTED:propertyName', '=:operator', '${NAME:-${OTHER} more}:variableName', ' and :string',
        '${NAME:-$${OTHER} more}:variableName',
        'BAD1:propertyName', '=:operator', '${NAME:+alt}:invalid',
        'BAD2:propertyName', '=:operator', '${NAME-default}:invalid',
        'BAD3:propertyName', '=:operator', '${}:invalid',
        'BAD4:propertyName', '=:operator', '${1BAD}:invalid',
        'BAD5:propertyName', '=:operator', '${NAME:invalid',
        'HASH:propertyName', '=:operator', '${NAME:-:invalid', '#default}:comment',
        'ESCAPED:propertyName', '=:operator', '$$:escape', '{NAME}:string',
      ]
    )
  );
});


/******************************************************************************/
