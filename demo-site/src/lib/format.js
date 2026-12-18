/* Value formatting shared by the fields list, the defaults list, the JSON views,
 * and the console. */

import { inspect } from './shims/inspect.js';


/******************************************************************************/


/* Turn a primitive value into the text shown in the UI, or return null when
 * the value needs the general formatter. */
function formatScalar(value) {
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }

  if (value === null) {
    return 'null';
  }

  if (value === undefined) {
    return 'undefined';
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (typeof value === 'bigint') {
    return `${value}n`;
  }

  return null;
}


/******************************************************************************/


/* Turn a value into indented JSON text, and use the fallback when JSON cannot
 * represent it. */
function stringify(value, fallback) {
  try {
    const text = JSON.stringify(value, null, 2);
    return text === undefined ? fallback : text;
  }
  catch {
    return fallback;
  }
}


/******************************************************************************/


/* Format a value as JSON text for the read-only views. */
export function formatJson(value) {
  return stringify(value, 'undefined');
}


/******************************************************************************/


/* Format a value for the fields and defaults lists, keeping sensitive strings
 * and short arrays readable. */
export function formatValue(value, options = {}) {
  const { sensitive = false, compactArray = false } = options;

  if (sensitive === true && typeof value === 'string') {
    return value;
  }

  const scalar = formatScalar(value);
  if (scalar !== null) {
    return scalar;
  }

  if (compactArray === true &&
      Array.isArray(value) === true &&
      value.every(item => item === null || typeof item !== 'object')) {
    try {
      return JSON.stringify(value);
    }
    catch {
      return String(value);
    }
  }

  return stringify(value, String(value));
}


/******************************************************************************/


/* Format one field value with its sensitivity flag applied. */
export function formatFieldValue(value, field) {
  return formatValue(value, {
    sensitive: field?.sensitive === true,
    compactArray: true,
  });
}


/******************************************************************************/


/* Format a value for the console result, with a short form for common
 * objects. */
export function formatReplValue(value) {
  const scalar = formatScalar(value);

  if (scalar !== null) {
    return scalar;
  }

  if (typeof value === 'function') {
    return `[Function: ${value.name || '(anonymous)'}]`;
  }

  if (typeof value === 'symbol') {
    return value.toString();
  }

  if (typeof value.dump === 'function' && typeof value.describe === 'function') {
    try {
      return JSON.stringify(value.dump(), null, 2);
    }
    catch {
      // Fall through to the generic formatter.
    }
  }

  if (value instanceof Error) {
    return `${value.name}: ${value.message}`;
  }

  if (value instanceof URL) {
    return value.href;
  }

  if (value instanceof Map || value instanceof Set || value instanceof RegExp) {
    return inspect(value, { depth: 4 });
  }

  try {
    const rendered = JSON.stringify(value, null, 2);

    if (rendered !== undefined) {
      return rendered;
    }
  }
  catch {
    // Circular or otherwise not JSON-shaped: fall through to inspect().
  }

  return inspect(value, { depth: 4 });
}


/******************************************************************************/
