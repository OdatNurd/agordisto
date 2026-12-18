/******************************************************************************/


import { inspect, isDeepStrictEqual } from 'node:util';

import { aegis } from '@axel669/aegis';


/******************************************************************************/


/* Aegis 0.4 registers assertions per module instance, so extra assertions are
 * registered by importing this file for its side effect. */
aegis.createAssertion({
  name: 'deepEquals',
  type: 'value',
  run: (source, expected) => isDeepStrictEqual(source, expected),
  error: (source, expected) => `Expected ${inspect(expected, { depth: 6, breakLength: Infinity })}, got ${inspect(source, { depth: 6, breakLength: Infinity })}`,
});


/******************************************************************************/
