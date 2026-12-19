/******************************************************************************/


/* The start of an identifier. Schema names must match the whole name; env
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

  // Scan forward, counting nested braces until the matching close is found.
  while (index < limit) {
    if (text[index] === '{') {
      // A nested opening brace must pair with its own closing brace.
      depth += 1;
    } else if (text[index] === '}') {
      // The first unpaired closing brace ends the reference.
      if (depth === 0) {
        return index;
      }

      // This closing brace belongs to a nested brace pair.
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
  // An empty body has its own status so the caller can name the problem.
  if (body === '') {
    return { status: 'empty' };
  }

  // The name must start like an identifier; the rest decides the form.
  const match = IDENTIFIER.exec(body);
  if (match === null) {
    return { status: 'invalid' };
  }

  const name = match[0];
  const rest = body.slice(name.length);

  // ':-' is the only form that carries a default value.
  if (rest.startsWith(':-')) {
    return { status: 'valid', name, defaultValue: rest.slice(2) };
  }

  if (rest.startsWith(':')) {
    // Plain ':' and ':+' are refused by the caller.
    return { status: 'colon', name, form: rest.startsWith(':+') ? ':+' : ':' };
  }

  if (rest.startsWith('-')) {
    // '-' is the dotenv-expand form; the caller gives it a hint.
    return { status: 'dash', name };
  }

  if (rest !== '') {
    // Any other trailing text makes the reference invalid.
    return { status: 'invalid' };
  }

  // A bare name is valid and has no default.
  return { status: 'valid', name, defaultValue: undefined };
}


/******************************************************************************/
