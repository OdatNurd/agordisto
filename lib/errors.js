/******************************************************************************/


import { inspect } from 'node:util';

import { checkOptions, checkString, errorMessage } from './util.js';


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

  if (text.length <= MAX_VALUE_LENGTH) {
    return text;
  }

  let cut = MAX_VALUE_LENGTH - 3;
  const last = text.charCodeAt(cut - 1);
  const next = text.charCodeAt(cut);

  // Do not cut between the two halves of a surrogate pair.
  if (last >= 0xD800 && last <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) {
    cut -= 1;
  }

  return `${text.slice(0, cut)}...`;
}


/******************************************************************************/


/* Collapse whitespace so one record takes one line in the report. */
const oneLine = text => String(text).replace(/\s+/g, ' ').trim();


/* Build the human readable report for a list of validation errors that fell out
 * as a result of a broken configuration. */
function formatErrors(errors) {
  const count = errors.length;
  const header = `Configuration validation failed (${count} ${count === 1 ? 'error' : 'errors'}):`;

  const lines = errors.map(error => {
    const path = oneLine(error.path);
    const source = oneLine(error.source);
    const message = oneLine(error.message);
    const where = path === ''
      ? `[${source}]`
      : `${path} [${source}]`;

    return `  - ${where}: ${message}`;
  });

  return [header, ...lines].join('\n');
}


/******************************************************************************/


/* Build one validation error record, keeping the shape that
 * ConfigValidationError expects in one place. */
export const errorRecord = (path, source, code, message) =>
  ({ path, source, code, message });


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
    const entries = errors.map(error => Object.freeze(
      errorRecord(error.path, error.source, error.code, error.message)
    ));

    super(formatErrors(entries));

    this.name = 'ConfigValidationError';
    this.errors = Object.freeze(entries);
  }
}


/******************************************************************************/


/* The text that a report gives for a parse error that states no reason of its
 * own. The built-in parsers use it too, so the text has one home. */
export const SYNTAX_ERROR_TEXT = 'syntax error';


/* The mark that a parser error carries. A shared symbol keeps the mark working
 * when two copies of this package are loaded, which happens when a bundle and
 * its host each have their own. */
const PARSER_ERROR = Symbol.for('@odatnurd/agordisto/parser-error');


/* True when the value is an error that a parser built with parserError(). */
const isParserError = value =>
  value !== null && typeof value === 'object' && value[PARSER_ERROR] === true;


/* The keys that a parser error position may have. */
const POSITION_KEYS = new Set(['line', 'column']);


/* True for a number that can name a line or a column; both count from one. */
const isPlace = value => Number.isInteger(value) && value >= 1;


/* The error that a file parser throws to give the library a reason and a place
 * to report.
 *
 * A parser is the only code that knows where a file stopped making sense. It is
 * also the only code that has the file text, so the message must not contain
 * that text: a field marked sensitive cannot protect an error that belongs to
 * the whole file.
 *
 * The position is a line and a column that count from one. Either one may be
 * left out. */
class ParserError extends Error {
  constructor(message, position = {}) {
    checkString(message, 'a parser error message');
    checkOptions(position, POSITION_KEYS, 'parser error position');

    // The report gives one line to each problem, so the reason stays on one.
    if (message.includes('\n') === true || message.includes('\r') === true) {
      throw new TypeError('a parser error message must not contain a newline');
    }

    for (const key of POSITION_KEYS) {
      if (position[key] !== undefined && isPlace(position[key]) === false) {
        throw new TypeError(`a parser error ${key} must be a whole number of 1 or more`);
      }
    }

    super(message);

    this.name = 'ParserError';

    // The mark is not enumerable, so it stays out of a log or a dump.
    Object.defineProperty(this, PARSER_ERROR, { value: true });

    // Only a place that the parser gave is kept, so the error has no empty
    // fields for a caller to wonder about.
    for (const key of POSITION_KEYS) {
      if (position[key] !== undefined) {
        this[key] = position[key];
      }
    }
  }
}


/* Build the error that a parser throws. Use it when the parser knows why the
 * file is bad, so that its reason reaches the report instead of the generic
 * text that the library uses for an error that it cannot read. */
export const parserError = (message, position) => new ParserError(message, position);


/******************************************************************************/


/* Build the reason that a report gives for a file that a parser refused.
 *
 * The caller adds the file name, so that every parser, built in or not, takes
 * the same route: a built-in parser turns its package error into a ParserError,
 * and a parser from a package can build one with parserError().
 *
 * Only a ParserError has its message shown, because only a ParserError promises
 * that the message is a reason and not file text. The detail mode shows the
 * original message instead, for debugging, since that text can hold the line
 * that failed. */
export function describeParseError(error, detail = false) {
  if (detail === true) {
    // A built-in parser keeps the package error as the cause.
    const original = isParserError(error) ? error.cause ?? error : error;

    if (isParserError(original) === false) {
      return errorMessage(original).trimEnd();
    }
  }

  const reason = isParserError(error) ? error.message : SYNTAX_ERROR_TEXT;

  if (error === null || typeof error !== 'object') {
    return reason;
  }

  const parts = [];

  if (Number.isInteger(error.line) === true) {
    parts.push(`line ${error.line}`);
  }

  if (Number.isInteger(error.column) === true) {
    parts.push(`column ${error.column}`);
  }

  return parts.length === 0 ? reason : `${reason} at ${parts.join(', ')}`;
}


/******************************************************************************/
