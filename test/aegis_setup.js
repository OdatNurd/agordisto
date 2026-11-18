/******************************************************************************/


import { inspect, isDeepStrictEqual } from 'node:util';

import { aegis } from '@axel669/aegis';

import { ConfigValidationError } from '../lib/index.js';


/******************************************************************************/


/* Aegis 0.4 runs every test file in its own worker thread, and assertions are
 * registered per module instance, so the extra assertions are registered here
 * and every test file imports this module for the side effect.
 *
 * Some of this came from cf-aegis, but it is a Cloudflare helper package and
 * bringing it in would pull Miniflare into the tests; so we reimplement here */
aegis.createAssertion({
  name: 'isArray',
  type: 'value',
  run: source => Array.isArray(source) === true,
  error: source => `Expected an array, got ${inspect(source)}`,
});


aegis.createAssertion({
  name: 'isPlainObject',
  type: 'value',
  run: source => source !== null &&
    typeof source === 'object' &&
    Array.isArray(source) === false &&
    Object.getPrototypeOf(source) === Object.prototype,
  error: source => `Expected a plain object, got ${inspect(source)}`,
});


aegis.createAssertion({
  name: 'deepEquals',
  type: 'value',
  run: (source, expected) => isDeepStrictEqual(source, expected),
  error: (source, expected) => `Expected ${inspect(expected, { depth: 6, breakLength: Infinity })}, got ${inspect(source, { depth: 6, breakLength: Infinity })}`,
});


/* The built-in throws assertion only says that something was thrown.
 *
 * Most of the errors in this library promise a specific message, and a test
 * that only checks "something failed" would pass for the wrong failure. */
aegis.createAssertion({
  name: 'throwsMessage',
  type: 'func',
  run: (result, expected) => result.ok === false &&
    (expected === undefined || result.error?.message === expected),
  error: (_result, expected) => expected === undefined
    ? 'Expected the function to throw'
    : `Expected the function to throw ${JSON.stringify(expected)}`,
});


/******************************************************************************/


/* Run a function and return either its value or the error that it raised. This
 * keeps a failure check in the same assertion style as the rest of a test. */
export function caught(fn) {
  try {
    return fn();
  } catch (error) {
    return error;
  }
}


/* Keep only the validation error that the library promises; a different throw
 * is a different problem and must not be mistaken for the expected failure. */
export const validationError = result =>
  result instanceof ConfigValidationError ? result : null;


/******************************************************************************/
