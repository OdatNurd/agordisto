/******************************************************************************/


import JSON5 from 'json5';
import { parse as parseYaml } from 'yaml';

import { SYNTAX_ERROR_TEXT, parserError } from './errors.js';
import { createRegistry } from './registry.js';


/******************************************************************************/


/* A helper that will normalize a file extension to a lower case extension with
 * a leading dot, so that "YAML" and ".yaml" name the same parser. */
const normalizeExtension = extension => {
  // The provided value has to be a string.
  if (typeof extension !== 'string') {
    throw new TypeError('a parser extension must be a string');
  }

  // Trim up and lower case the string; the extension has to actually exist.
  const text = extension.trim().toLowerCase();
  if (text === '' || text === '.') {
    throw new TypeError('a parser extension must not be empty');
  }

  // Return a version of the extension that has no period.
  return text.startsWith('.') === true ? text : `.${text}`;
};


/* A key for a name that is used like an extension, so that "json5" and
 * ".JSON5" name the same parser. */
const parserKey = text => {
  const trimmed = text.trim().toLowerCase();
  return trimmed.startsWith('.') === true ? trimmed : `.${trimmed}`;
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
    const shown = extension === '' ? '(none)' : extension;
    return `no parser is registered for the '${shown}' extension`;
  },
});


/* The place that a package error names, in the shape this library reports. A
 * part that is not a whole number is left out, so a bad error cannot break the
 * report. */
const place = (line, column) => ({
  line: Number.isInteger(line) === true ? line : undefined,
  column: Number.isInteger(column) === true ? column : undefined,
});


const json5Place = error => place(error?.lineNumber, error?.columnNumber);


const yamlPlace = error => {
  const first = error?.linePos?.[0];

  return place(first?.line, first?.col);
};


/* Turn a package error into a ParserError. A built-in parser then takes the
 * same route as one from a package: the report shows the reason and the place,
 * and the original text waits for the detail mode. */
const parserFailure = (error, position) => {
  const failure = parserError(SYNTAX_ERROR_TEXT, position);
  failure.cause = error;
  return failure;
};


const parseJson5 = text => {
  try {
    return JSON5.parse(text);
  } catch (error) {
    throw parserFailure(error, json5Place(error));
  }
};


const parseYamlText = text => {
  try {
    return parseYaml(text);
  } catch (error) {
    throw parserFailure(error, yamlPlace(error));
  }
};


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
 * The return is an object with a handler in it that can get you the handler to
 * use based on the provided extension. */
export function createParserRegistry(local) {
  const registry = parserRegistry.view(local);

  return {
    /* Find the parser for an extension, raising a clear error when there is
     * none rather than letting a file fail in some less obvious way. */
    get(extension) {
      // A value that is not a string has no extension at all, which the
      // registry reports as '(none)'.
      if (typeof extension !== 'string' || extension.trim() === '') {
        return registry.get('');
      }

      return registry.get(parserKey(extension));
    },

    /* Find the parser for a format name that a file entry gave. The name is
     * matched the same way as an extension, so "json5" and ".JSON5" name the
     * same parser, but the error talks about the format rather than an
     * extension because that is what the entry wrote. */
    getFormat(name) {
      const key = parserKey(name);

      if (registry.has(key) === false) {
        throw new Error(`no parser is registered for the '${name}' format`);
      }

      return registry.get(key);
    },
  };
}


/******************************************************************************/
