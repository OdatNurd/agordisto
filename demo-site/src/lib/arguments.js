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

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];

    if (quote !== null) {
      if (char === quote) {
        quote = null;
      }
      else if (quote === '"' && char === '\\' && index + 1 < input.length) {
        index += 1;
        current += input[index];
      }
      else {
        current += char;
      }

      continue;
    }

    if (/\s/.test(char) === true) {
      if (inToken === true) {
        tokens.push(current);
        current = '';
        inToken = false;
      }

      continue;
    }

    if (char === "'" || char === '"') {
      quote = char;
      inToken = true;

      continue;
    }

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

  if (quote !== null) {
    return {
      tokens: [],
      error: `Unclosed ${quote === "'" ? 'single' : 'double'} quote in command line arguments.`,
    };
  }

  if (inToken === true) {
    tokens.push(current);
  }

  return { tokens, error: null };
}


/******************************************************************************/
