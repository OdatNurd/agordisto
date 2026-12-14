/******************************************************************************/


import JSON5 from 'json5';
import { parse as parseYaml } from 'yaml';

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


/* The list of parsers that are always available.
 *
 * Both .json and .json5 use JSON5 so that comments and trailing commas work in
 * either file, which is a large part of the reason for moving away from
 * JSON.parse in the first place. */
parserRegistry.register('.json', text => JSON5.parse(text));
parserRegistry.register('.json5', text => JSON5.parse(text));
parserRegistry.register('.yaml', text => parseYaml(text));
parserRegistry.register('.yml', text => parseYaml(text));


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
