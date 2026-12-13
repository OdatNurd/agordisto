/******************************************************************************/


import { inspect } from 'node:util';


/******************************************************************************/


/* The most characters that a value may take up in an error report.
 *
 * A long value should not turn one line of a report into a wall of text, and a
 * truncated value is still enough to recognise what was provided, in theory. */
const MAX_VALUE_LENGTH = 120;


/******************************************************************************/


/* Render a configuration value for an error message in a form that is short,
 * unambiguous and never contains a newline; this allows us to stick all of the
 * errors together in the output report.
 *
 * This shows the offending value for a normal field. A sensitive field never
 * has its value rendered at all; see Config#recordError(). */
export function formatValue(value) {
  let text;

  if (value === null || value === undefined) {
    text = String(value);
  } else if (typeof value === 'string') {
    text = JSON.stringify(value);
  } else if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    text = String(value);
  } else if (value instanceof URL) {
    text = JSON.stringify(value.href);
  } else {
    text = inspect(value, {
      depth: 1,
      breakLength: Infinity,
      compact: true,
      maxArrayLength: 10,
      maxStringLength: 80,
    });
  }

  return text.length > MAX_VALUE_LENGTH
    ? `${text.slice(0, MAX_VALUE_LENGTH - 3)}...`
    : text;
}


/******************************************************************************/


/* Build the human readable report for a list of validation errors that fell out
 * as a result of a broken configuration. */
function formatErrors(errors) {
  const count = errors.length;
  const header = `Configuration validation failed (${count} ${count === 1 ? 'error' : 'errors'}):`;

  const lines = errors.map(error => {
    const where = error.path === ''
      ? `[${error.source}]`
      : `${error.path} [${error.source}]`;

    return `  - ${where}: ${error.message}`;
  });

  return [header, ...lines].join('\n');
}


/******************************************************************************/


/* This class represents the error that is thrown when the configuration cannot
 * be resolved or does not validate. Every problem that was found is collected
 * before the throw, so one call reports all of the failures rather than only
 * the first, because I find it highly annoying to fix a problem only for there
 * to be others.
 *
 * Each entry in the errors array has a path, the source that supplied the
 * value, a message and a code of missing, invalid, unknown, runtime or
 * parse. */
export class ConfigValidationError extends Error {
  constructor(errors) {
    const entries = errors.map(error => Object.freeze({
      path: error.path,
      source: error.source,
      message: error.message,
      code: error.code,
    }));

    super(formatErrors(entries));

    this.name = 'ConfigValidationError';
    this.errors = Object.freeze(entries);
  }
}


/******************************************************************************/
