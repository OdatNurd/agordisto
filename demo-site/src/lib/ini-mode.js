import { StreamLanguage } from '@codemirror/language';

const SPACES = /^[ \t]+/;
const NUMBER = /^-?\d+(?:\.\d+)?$/;


/******************************************************************************/


/* Return the end of text[start, end) with trailing spaces removed. */
function trimEnd(text, start, end) {
  let stop = end;

  // Walk backward over spaces and tabs to find the real end index.
  while (stop > start && (text[stop - 1] === ' ' || text[stop - 1] === '\t')) {
    stop -= 1;
  }

  return stop;
}


/******************************************************************************/


/* Consume the key text up to the equals sign, then move to the value. */
function tokenKey(stream, state) {
  // At the equals sign, consume it and switch to the value phase.
  if (stream.pos >= state.equals) {
    stream.pos = state.equals + 1;
    state.phase = 'value';

    return 'operator';
  }

  // Trim trailing whitespace before the equals sign.
  stream.pos = trimEnd(stream.string, stream.pos, state.equals);
  return 'propertyName';
}


/******************************************************************************/


/* Consume the value after the equals sign as a boolean, number or string. */
function tokenValue(stream, state) {
  if (stream.eol()) {
    return null;
  }

  const text = stream.string;
  const end = trimEnd(text, stream.pos, text.length);
  const value = text.slice(stream.pos, end);
  stream.pos = end;
  state.phase = 'lineEnd';

  // Give booleans, numbers and plain strings distinct token styles.
  if (value === 'true' || value === 'false') {
    return 'bool';
  }

  return NUMBER.test(value) === true ? 'number' : 'string';
}


/******************************************************************************/


/* Start a line by finding a comment, section header or key. */
function tokenLineStart(stream, state) {
  const text = stream.string;
  const char = text[stream.pos];

  // Comments swallow the rest of the line.
  if (char === ';' || char === '#') {
    stream.skipToEnd();
    return 'comment';
  }

  // Section headers run to the matching closing bracket.
  if (char === '[') {
    const close = text.indexOf(']', stream.pos + 1);
    if (close !== -1) {
      stream.pos = close + 1;
      state.phase = 'lineEnd';

      return 'header';
    }

    stream.skipToEnd();
    return 'invalid';
  }

  // Key lines need an equals sign; anything else is invalid.
  const equals = text.indexOf('=', stream.pos);
  if (equals === -1) {
    stream.skipToEnd();
    return 'invalid';
  }

  state.equals = equals;
  state.phase = 'key';
  return tokenKey(stream, state);
}


/******************************************************************************/


/* CodeMirror stream parser for INI files. */
export const iniParser = {
  name: 'ini',

  // Return the initial parser state at the start of a line.
  startState() {
    return { phase: 'lineStart', equals: 0 };
  },

  // Return a copy of the parser state for CodeMirror.
  copyState(state) {
    return { phase: state.phase, equals: state.equals };
  },

  languageData: {
    commentTokens: { line: ';' },
  },

  // Skip spaces, then dispatch to the tokenizer for the current phase.
  token(stream, state) {
    // Reset the phase at the start of each line.
    if (stream.sol() === true) {
      state.phase = 'lineStart';
    }

    if (stream.match(SPACES)) {
      return null;
    }

    // Dispatch according to where the parser is in the line.
    switch (state.phase) {
      case 'key':
        return tokenKey(stream, state);

      case 'value':
        return tokenValue(stream, state);

      case 'lineEnd':
        stream.skipToEnd();
        return 'invalid';

      default:
        return tokenLineStart(stream, state);
    }
  },
};


/******************************************************************************/


/* Create the CodeMirror language support for INI files. */
export function ini() {
  return StreamLanguage.define(iniParser);
}


/******************************************************************************/
