/******************************************************************************/


import JSON5 from 'json5';
import { parse as parseYaml } from 'yaml';

import { SYNTAX_ERROR_TEXT, isPlace, parserError } from './errors.js';
import { createRegistry } from './registry.js';


/******************************************************************************/


/* A helper that will normalize a file extension to a lower case extension with
 * a leading dot, so that "YAML" and ".yaml" name the same parser. */
const normalizeExtension = extension => {
  // The provided value has to be a string.
  if (typeof extension !== 'string') {
    throw new TypeError('a parser extension must be a string');
  }

  // Trim and lower case the string; the extension has to actually exist.
  const text = extension.trim().toLowerCase();
  if (text === '' || text === '.') {
    throw new TypeError('a parser extension must not be empty');
  }

  // Return a version of the extension that has a leading dot.
  return text.startsWith('.') === true ? text : `.${text}`;
};


/* Validate that the value given, which is intended to be the parser for a
 * specific extension, is actually usable as one. */
const checkParser = (extension, parse) => {
  if (typeof parse !== 'function') {
    throw new TypeError(`the parser for '${extension}' must be a function`);
  }
};


/******************************************************************************/


/* The registry of parsers that every config instance starts with. */
const parserRegistry = createRegistry({
  normalize: normalizeExtension,
  prepare: (extension, parse) => {
    checkParser(extension, parse);
    return parse;
  },
  localError: 'parsers must be an object',
  duplicateError: extension => `a parser for the '${extension}' extension is already registered`,
  unknownError: extension => {
    // A missing, blank or non-string extension has no name to show.
    const shown = typeof extension === 'string' && extension.trim() !== ''
      ? extension
      : '(none)';

    return `no parser is registered for the '${shown}' extension`;
  },
});


/* The place that a package error names, in the shape this library reports. A
 * part that is not a number of one or more is left out, so a bad error cannot
 * break the report. */
const place = (line, column) => ({
  line: isPlace(line) === true ? line : undefined,
  column: isPlace(column) === true ? column : undefined,
});


/* Read the line and column from a JSON5 parser error, if it has them. */
const json5Place = error => place(error?.lineNumber, error?.columnNumber);


/* Read the first line and column from a YAML parser error, if it has them. */
const yamlPlace = error => {
  // YAML reports positions in a list; the first entry is the start.
  const first = error?.linePos?.[0];

  return place(first?.line, first?.col);
};


/* Turn a package error into a ParserError. A built-in parser then takes the
 * same route as one from a package: the report shows the reason and the place,
 * and the original text waits for the detail mode. */
const parserFailure = (error, position) => {
  const failure = parserError(SYNTAX_ERROR_TEXT, position);

  // Keep the package error for detail mode without exposing it in safe mode.
  failure.cause = error;
  return failure;
};


/* Build a parser that turns any thrown package error into a ParserError. */
const builtInParser = (parse, position) => text => {
  try {
    return parse(text);
  } catch (error) {
    // Give every package error the same shape before the library reports it.
    throw parserFailure(error, position(error));
  }
};


/* The built-in JSON5 parser, used for both .json and .json5 files. */
const parseJson5 = builtInParser(text => JSON5.parse(text), json5Place);

/* The built-in YAML parser, used for both .yaml and .yml files. */
const parseYamlText = builtInParser(text => parseYaml(text), yamlPlace);


/* The list of parsers that are always available.
 *
 * Both .json and .json5 use JSON5 so that comments and trailing commas work in
 * either file, which is a large part of the reason for moving away from
 * JSON.parse in the first place. */
parserRegistry.register('.json', parseJson5);
parserRegistry.register('.json5', parseJson5);
parserRegistry.register('.yaml', parseYamlText);
parserRegistry.register('.yml', parseYamlText);


/******************************************************************************/


/* Register a parser for a file extension in the global registry, assigning the
 * specific parser to handle the given extension. The extension itself is
 * normalized, so callers can pass "toml" or ".toml", regardless of case, and
 * still hit the right thing.
 *
 * The parser is called with the contents of the file as a string and must
 * return the parsed object, or throw if the file cannot be parsed. */
export function registerParser(extension, parse) {
  parserRegistry.register(extension, parse);
}


/******************************************************************************/


/* This creates the view of the file parser registry that a single configuration
 * instance will use.
 *
 * This starts with the global parser list that is available to everyone, and
 * can add or replace them as needed. This allows for things like replacing the
 * standard JSON parser with something else, as desired.
 *
 * The result is an object with methods that find the parser for an extension or
 * a format name. */
export function createParserRegistry(local) {
  const registry = parserRegistry.view(local);

  return {
    // Find the parser for an extension, raising a clear error when there is
    // none rather than letting a file fail in some less obvious way. The view
    // normalizes the extension, so case and the leading dot do not matter.
    get(extension) {
      return registry.get(extension);
    },

    // Find the parser for a format name that a file entry gave. The name is
    // matched the same way as an extension, so "json5" and ".JSON5" name the
    // same parser, but the error talks about the format rather than an
    // extension because that is what the entry wrote.
    getFormat(name) {
      // Report the format wording when no parser handles this name.
      if (registry.has(name) === false) {
        throw new Error(`no parser is registered for the '${name}' format`);
      }

      return registry.get(name);
    },
  };
}


/******************************************************************************/
