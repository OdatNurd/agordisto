/******************************************************************************/


/* The start of an identifier. Schema names must match the whole match; env
 * references use the leading name from a larger expression. */
export const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*/;


/******************************************************************************/


/* Find the '}' that closes a reference, starting after its opening '${'.
 *
 * Braces inside a default must pair, so a nested reference or a literal ${...}
 * escape keeps its own braces.
 *
 * The optional limit stops the scan before text that is not part of the
 * reference. Returns -1 when there is no closing brace. */
export function findEnvReferenceClose(text, index, limit = text.length) {
  let depth = 0;

  while (index < limit) {
    if (text[index] === '{') {
      depth += 1;
    } else if (text[index] === '}') {
      if (depth === 0) {
        return index;
      }
      depth -= 1;
    }

    index += 1;
  }

  return -1;
}


/******************************************************************************/


/* Classify the text between '${' and its closing '}'. Returns one of:
 *   { status: 'empty' }
 *   { status: 'invalid' }
 *   { status: 'valid', name, defaultValue }
 *   { status: 'colon', name, form }
 *   { status: 'dash', name }
 * The caller owns the wording of its error messages. */
export function parseEnvReferenceBody(body) {
  if (body === '') {
    return { status: 'empty' };
  }

  const match = IDENTIFIER.exec(body);
  if (match === null) {
    return { status: 'invalid' };
  }

  const name = match[0];
  const rest = body.slice(name.length);

  if (rest.startsWith(':-')) {
    return { status: 'valid', name, defaultValue: rest.slice(2) };
  }
  if (rest.startsWith(':')) {
    return { status: 'colon', name, form: rest.startsWith(':+') ? ':+' : ':' };
  }
  if (rest.startsWith('-')) {
    return { status: 'dash', name };
  }
  if (rest !== '') {
    return { status: 'invalid' };
  }

  return { status: 'valid', name, defaultValue: undefined };
}


/******************************************************************************/
