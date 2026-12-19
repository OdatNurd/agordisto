/******************************************************************************/


import fs from 'node:fs';
import path from 'node:path';

import { checkBoolean, isPlainObject } from './util.js';


/******************************************************************************/


/* Normalize a files option into entries with a path and required flag.
 *
 * The noun names the kind of file in the error message. An entry can be a
 * filename or an object with a path and an optional required flag.
 *
 * The resolve callback turns a caller-specific entry form into either of those,
 * and withFormat also keeps and validates the format name. */
export function normalizeFileEntries(files, options = {}) {
  const {
    noun,
    required = false,
    resolve = entry => entry,
    withFormat = false,
  } = options;

  // Accept a single entry or a list, then normalize every item in it.
  return (Array.isArray(files) === true ? files : [files]).map(item => {
    // Resolve caller-specific entry forms before checking their shape.
    const entry = resolve(item);

    // A plain filename uses the shared required flag.
    if (typeof entry === 'string' && entry !== '') {
      return { path: entry, required };
    }

    if (isPlainObject(entry) === true && typeof entry.path === 'string' && entry.path !== '') {
      // An object entry may set its own required flag.
      if (entry.required !== undefined) {
        checkBoolean(entry.required, `the required flag for '${entry.path}'`);
      }

      const normalized = {
        path: entry.path,
        required: entry.required === undefined ? required : entry.required,
      };

      // A format name is optional, but it must be non-empty text when kept.
      // Leave it off the entry when it was not given so the key stays absent.
      if (withFormat === true && entry.format !== undefined) {
        if (typeof entry.format !== 'string') {
          throw new TypeError(`the format for '${entry.path}' must be a string`);
        }

        if (entry.format.trim() === '') {
          throw new TypeError(`the format for '${entry.path}' must be a non-empty string`);
        }

        normalized.format = entry.format;
      }

      return normalized;
    }

    // Anything else cannot name a file.
    throw new TypeError(`${noun} must contain filenames or objects with a path`);
  });
}


/******************************************************************************/


/* Read one text file for a loader, returning null when the file does not exist
 * and is allowed to be missing.
 *
 * The noun names the kind of file in the message ("configuration" or "env"), so
 * that both loaders report a missing or unreadable file the same way. The
 * filename comes back with the content because a caller reports where a value
 * came from, and because a parser is chosen from the extension.
 *
 * A file is read as UTF-8 and one leading byte order mark (U+FEFF) is removed
 * here, before any parser sees the text. That covers the built-in parsers and
 * custom parsers alike. A U+FEFF anywhere else in the file is left alone. */
export function readTextFile(name, options = {}) {
  const { cwd, required = false, noun } = options;

  // Resolve the requested name against the caller's working directory.
  const filename = path.resolve(cwd, name);

  try {
    // Read as UTF-8 and strip one leading byte order mark if it is present.
    const text = fs.readFileSync(filename, 'utf8');

    return {
      filename,
      content: text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text,
    };
  } catch (error) {
    // A file that is not there is only a problem when it was required.
    if (error.code === 'ENOENT') {
      if (required === true) {
        throw new Error(`cannot read required ${noun} file: ${name}`, { cause: error });
      }

      return null;
    }

    throw new Error(`cannot read ${noun} file '${name}': ${error.message}`, { cause: error });
  }
}


/******************************************************************************/


/* Read, parse and report one loader file, without callbacks.
 *
 * The result tells the caller what happened:
 *   { status: 'missing' } optional file is not there
 *   { status: 'ok', filename, parsed } parsed content; undefined for an
 *                                       empty file or a parser that returns
 *                                       nothing
 *   { status: 'resolve-failed', error } resolveParser() threw
 *   { status: 'parse-failed', error } the parser threw
 *
 * resolveParser gets the absolute filename and returns the parser to call with
 * the file content. A lookup failure and a parser failure stay apart because
 * the two loaders report them in different ways. */
export function readParsedFile(entry, options = {}) {
  const { cwd, noun, resolveParser } = options;

  // Read the file first; a missing optional file ends this loader step.
  const file = readTextFile(entry.path, { cwd, required: entry.required, noun });

  if (file === null) {
    return { status: 'missing' };
  }

  // An empty file has no parsed content, so no parser is resolved for it.
  if (file.content.trim() === '') {
    return { status: 'ok', filename: file.filename, parsed: undefined };
  }

  // Keep the parser lookup and the parse in separate tries so the caller can
  // tell which one failed.
  let parser;
  try {
    parser = resolveParser(file.filename);
  } catch (error) {
    return { status: 'resolve-failed', error };
  }

  try {
    return { status: 'ok', filename: file.filename, parsed: parser(file.content) };
  } catch (error) {
    return { status: 'parse-failed', error };
  }
}


/******************************************************************************/
