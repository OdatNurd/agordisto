/******************************************************************************/


/* Split command line text into argv tokens, respecting quotes and backslash
 * escapes.
 *
 * Returns the tokens and an error message when a quote is left open. */
export function tokenizeArguments(text) {
  const input = typeof text === 'string' ? text : '';
  const tokens = [];
  let current = '';
  let inToken = false;
  let quote = null;

  // Walk one character at a time and build tokens in place.
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];

    // Inside a quote, keep reading until the matching quote appears.
    if (quote !== null) {
      if (char === quote) {
        quote = null;
      }
      else if (quote === '"' && char === '\\' && index + 1 < input.length) {
        // Backslash escapes the next character inside double quotes only.
        index += 1;
        current += input[index];
      }
      else {
        current += char;
      }

      continue;
    }

    // Whitespace outside quotes closes the current token.
    if (/\s/.test(char) === true) {
      if (inToken === true) {
        tokens.push(current);
        current = '';
        inToken = false;
      }

      continue;
    }

    // Either quote starts a token and opens a quoted run.
    if (char === "'" || char === '"') {
      quote = char;
      inToken = true;

      continue;
    }

    // An unquoted backslash escapes the next character, or stands alone.
    if (char === '\\') {
      inToken = true;
      if (index + 1 < input.length) {
        index += 1;
        current += input[index];
      }
      else {
        current += '\\';
      }

      continue;
    }

    current += char;
    inToken = true;
  }

  // An open quote is a hard error, not a partial token list.
  if (quote !== null) {
    return {
      tokens: [],
      error: `Unclosed ${quote === "'" ? 'single' : 'double'} quote in command line arguments.`,
    };
  }

  // Flush the last token when input did not end on whitespace.
  if (inToken === true) {
    tokens.push(current);
  }

  return { tokens, error: null };
}


/******************************************************************************/
