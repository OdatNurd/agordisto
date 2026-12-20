/******************************************************************************/


import { checkBounds } from './common.js';


/******************************************************************************/


/* The units that a duration can name, in milliseconds, smallest first so that a
 * text scan tries "ms" before "m" and never reads "5ms" as five minutes.
 * formatDuration() walks the same list backwards to write the largest unit that
 * fits first. */
const DURATION_UNITS = [
  ['ms', 1],
  ['s', 1000],
  ['m', 60000],
  ['h', 3600000],
  ['d', 86400000],
];

/* Look up each unit by its text while reading a duration. */
const DURATION_BY_UNIT = new Map(DURATION_UNITS);

/* Read the unit names in list order so a scan tries "ms" before "m". */
const DURATION_TOKEN = new RegExp(
  `(\\d+(?:\\.\\d+)?|\\.\\d+)(${DURATION_UNITS.map(([unit]) => unit).join('|')})`,
  'g'
);


/* Turn duration text into milliseconds, or return the text when it is not made
 * only of a number and a unit, one pair after another. */
const readDuration = text => {
  const trimmed = text.trim();

  if (trimmed === '') {
    return text;
  }

  let total = 0;
  let end = 0;

  // Each match has to start where the previous one ended, so "1h 30m" and "1x"
  // fail rather than being read as the parts that happen to match.
  for (const match of trimmed.matchAll(DURATION_TOKEN)) {
    if (match.index !== end) {
      return text;
    }

    total += Number(match[1]) * DURATION_BY_UNIT.get(match[2]);
    end = match.index + match[0].length;
  }

  if (end !== trimmed.length) {
    return text;
  }

  return Math.round(total);
};


/******************************************************************************/


/* Turn a whole number of milliseconds back into duration text.
 *
 * The largest unit that fits comes first, and a part with a count of zero is
 * left out, so 5400000 becomes "1h30m". Every text that this returns is one
 * that the duration type reads back as the same number of milliseconds. */
export const formatDuration = milliseconds => {
  // Only non-negative safe integers have an exact text form.
  if (Number.isSafeInteger(milliseconds) === false || milliseconds < 0) {
    throw new TypeError('formatDuration() needs a whole number of milliseconds, zero or more');
  }

  let text = '';
  let left = milliseconds;

  // Walk the list backwards so the largest unit comes first, and skip units
  // with a zero count.
  for (let index = DURATION_UNITS.length - 1; index >= 0; index -= 1) {
    const [unit, size] = DURATION_UNITS[index];
    const count = Math.floor(left / size);

    if (count > 0) {
      text += `${count}${unit}`;
      left -= count * size;
    }
  }

  return text === '' ? '0ms' : text;
};


/******************************************************************************/


/* A length of time, stored as an integer number of milliseconds.
 *
 * A string has to name its unit, because a bare "30" is a guess, and a wrong
 * guess in a timeout is expensive. Grouped forms such as "3d4h" and "1h25m15s"
 * are the ones that people write in a runbook. A number is taken as
 * milliseconds, which is what a value computed in code means. */
export const durationType = {
  bounds: true,
  coerce(value) {
    return typeof value === 'string' ? readDuration(value) : value;
  },
  validate(value, { field }) {
    // A value past the exact range of a JavaScript number cannot be held as
    // a whole number, so it is refused rather than rounded in silence.
    if (Number.isSafeInteger(value) === false || value < 0) {
      return 'expected a duration such as 30s, 5m, 1h30m or 3d4h';
    }

    return checkBounds(value, field, 'a duration', { unit: 'milliseconds' });
  },
};


/******************************************************************************/
