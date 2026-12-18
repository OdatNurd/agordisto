import { StreamLanguage } from '@codemirror/language';

import { findEnvReferenceClose, parseEnvReferenceBody } from '../../../lib/env-syntax.js';

const SPACES = /^[ \t]+/;
const QUOTES = new Set(['"', "'", '`']);


/******************************************************************************/


/* Read one `${...}` reference at stream.pos. `limit` stops the scan before an
 * unquoted comment.
 *
 * The name and reference rules come from the shared syntax module the library
 * itself uses. */
function referenceToken(stream, limit) {
  const text = stream.string;
  const start = stream.pos;
  const close = findEnvReferenceClose(text, start + 2, limit);

  if (close === -1) {
    stream.pos = limit;
    return 'invalid';
  }

  const body = text.slice(start + 2, close);
  const reference = parseEnvReferenceBody(body);

  stream.pos = close + 1;
  return reference.status === 'valid' ? 'variableName' : 'invalid';
}


/******************************************************************************/


/* Tokenize a `$$` escape or a `${...}` reference at the current position. */
function dollarToken(stream, limit) {
  const next = stream.string[stream.pos + 1];

  if (next === '$') {
    stream.pos += 2;
    return 'escape';
  }

  if (next === '{') {
    return referenceToken(stream, limit);
  }

  return null;
}


/******************************************************************************/


/* Consume part of a quoted value, stopping at the closing quote, an escape or
 * a reference. */
function tokenQuoted(stream, state) {
  const text = stream.string;
  const quote = state.quote;
  const char = text[stream.pos];

  if (char === quote) {
    stream.pos += 1;
    state.quote = '';
    state.phase = 'trailing';

    return 'string';
  }

  if (char === '$') {
    const token = dollarToken(stream, text.length);
    if (token !== null) {
      return token;
    }
  }

  if (quote === '"' && char === '\\' && text[stream.pos + 1] === 'n') {
    stream.pos += 2;
    return 'escape';
  }

  const start = stream.pos;
  while (stream.eol() === false) {
    const current = text[stream.pos];
    if (current === quote) {
      break;
    }

    if (current === '$') {
      const next = text[stream.pos + 1];
      if (next === '$' || next === '{') {
        break;
      }
    }

    if (quote === '"' && current === '\\' && text[stream.pos + 1] === 'n') {
      break;
    }

    stream.pos += 1;
  }

  if (stream.pos === start) {
    stream.pos += 1;
  }

  return 'string';
}


/******************************************************************************/


/* Consume part of an unquoted value, stopping at a comment or a reference. */
function tokenUnquoted(stream, state) {
  const text = stream.string;
  const char = text[stream.pos];

  if (char === '#') {
    stream.skipToEnd();
    state.phase = 'trailing';

    return 'comment';
  }

  if (char === '$') {
    const hash = text.indexOf('#', stream.pos);
    const token = dollarToken(stream, hash === -1 ? text.length : hash);

    if (token !== null) {
      return token;
    }
  }

  const start = stream.pos;
  while (stream.eol() === false) {
    const current = text[stream.pos];
    if (current === '#') {
      break;
    }

    if (current === '$') {
      const next = text[stream.pos + 1];
      if (next === '$' || next === '{') {
        break;
      }
    }

    stream.pos += 1;
  }

  if (stream.pos === start) {
    stream.pos += 1;
  }

  return 'string';
}


/******************************************************************************/


/* Start the value after the equals sign, skipping spaces and choosing quoted,
 * unquoted or comment mode. */
function tokenValueStart(stream, state) {
  if (stream.match(SPACES)) {
    return null;
  }

  const text = stream.string;
  const char = text[stream.pos];

  if (char === '#') {
    stream.skipToEnd();
    state.phase = 'trailing';

    return 'comment';
  }

  if (QUOTES.has(char) === true) {
    state.quote = char;
    state.phase = 'quoted';
    stream.pos += 1;

    return 'string';
  }

  state.phase = 'unquoted';
  return tokenUnquoted(stream, state);
}


/******************************************************************************/


/* Consume trailing text after a value and mark a `#` comment. */
function tokenTrailing(stream) {
  if (stream.match(SPACES)) {
    return null;
  }

  const isComment = stream.string[stream.pos] === '#';
  stream.skipToEnd();

  return isComment ? 'comment' : null;
}


/******************************************************************************/


/* Consume the key text up to the equals sign, then move to the value. */
function tokenKey(stream, state) {
  const text = stream.string;
  const equals = state.equals;

  if (stream.pos < equals && stream.match(SPACES)) {
    return null;
  }

  if (stream.pos >= equals) {
    stream.pos = equals + 1;
    state.phase = 'valueStart';

    return 'operator';
  }

  let end = equals;
  while (end > stream.pos && (text[end - 1] === ' ' || text[end - 1] === '\t')) {
    end -= 1;
  }

  if (end === stream.pos) {
    stream.pos = equals;

    return null;
  }

  stream.pos = end;
  return 'propertyName';
}


/******************************************************************************/


/* Start a new line by finding the key or comment. */
function tokenLineStart(stream, state) {
  if (stream.match(SPACES)) {
    return null;
  }

  const text = stream.string;
  const char = text[stream.pos];

  if (char === '#') {
    stream.skipToEnd();

    return 'comment';
  }

  const equals = text.indexOf('=', stream.pos);
  if (equals === -1) {
    stream.skipToEnd();

    return null;
  }

  const key = text.slice(stream.pos, equals).replace(/[ \t]+$/, '');
  if (key === '') {
    stream.skipToEnd();

    return null;
  }

  state.equals = equals;
  state.phase = 'key';

  if (key.startsWith('export ')) {
    stream.pos += 6;

    return 'keyword';
  }

  return tokenKey(stream, state);
}


/******************************************************************************/


/* CodeMirror stream parser for .env files. */
export const dotenvParser = {
  name: 'dotenv',

  /* Return the initial parser state at the start of a line. */
  startState() {
    return { phase: 'lineStart', quote: '', equals: 0 };
  },

  /* Return a copy of the parser state for CodeMirror. */
  copyState(state) {
    return { phase: state.phase, quote: state.quote, equals: state.equals };
  },

  languageData: {
    commentTokens: { line: '#' },
  },

  /* Dispatch to the tokenizer for the current part of the line. */
  token(stream, state) {
    if (stream.sol() === true && state.phase !== 'quoted') {
      state.phase = 'lineStart';
    }

    switch (state.phase) {
      case 'quoted':
        return tokenQuoted(stream, state);

      case 'trailing':
        return tokenTrailing(stream);

      case 'unquoted':
        return tokenUnquoted(stream, state);

      case 'valueStart':
        return tokenValueStart(stream, state);

      case 'key':
        return tokenKey(stream, state);

      default:
        return tokenLineStart(stream, state);
    }
  },
};


/******************************************************************************/


/* Create the CodeMirror language support for .env files. */
export function dotenv() {
  return StreamLanguage.define(dotenvParser);
}


/******************************************************************************/
