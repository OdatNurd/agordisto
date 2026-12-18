/******************************************************************************/


// The storage key that stores the current color schema, and the list of schemes
// we know about.
export const STORAGE_KEY = 'agordisto.demo.scheme';
export const SCHEMES = ['auto', 'light', 'dark'];

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');


/******************************************************************************/


/* Report whether a value is one of the three scheme choices. */
export function isValidScheme(value) {
  return SCHEMES.includes(value);
}


/******************************************************************************/


/* Read the saved scheme, falling back to auto when storage is blocked or holds
 * an unknown value. */
export function readScheme() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return isValidScheme(saved) ? saved : 'auto';
  }
  catch {
    return 'auto';
  }
}


/******************************************************************************/


/* Save a valid scheme choice, and fall back to auto for an unknown value. */
export function writeScheme(scheme) {
  try {
    localStorage.setItem(STORAGE_KEY, isValidScheme(scheme) ? scheme : 'auto');
  }
  catch {
    // Storage can be disabled; the session still works with the chosen scheme.
  }
}


/******************************************************************************/


/* Resolve a scheme choice to light or dark, using the system preference for
 * auto. */
export function resolveScheme(scheme) {
  if (scheme === 'light' || scheme === 'dark') {
    return scheme;
  }

  return darkQuery.matches ? 'dark' : 'light';
}


/******************************************************************************/


/* Set the Web Awesome theme classes and the data attribute on the document
 * root. */
export function applyScheme(scheme) {
  const resolved = resolveScheme(scheme);
  const root = document.documentElement;

  root.classList.toggle('wa-dark', resolved === 'dark');
  root.classList.toggle('wa-light', resolved === 'light');
  root.dataset.scheme = isValidScheme(scheme) ? scheme : 'auto';
}


/******************************************************************************/


/* Apply system theme changes while the choice is auto, and return a function
 * that stops watching. */
export function watchScheme(scheme) {
  if (scheme !== 'auto') {
    return () => {};
  }

  // Apply the current system scheme when the media query changes.
  const update = () => applyScheme('auto');
  darkQuery.addEventListener('change', update);
  return () => darkQuery.removeEventListener('change', update);
}


/******************************************************************************/


/* Return the next scheme in the auto, light, dark cycle. */
export function nextScheme(scheme) {
  const index = SCHEMES.indexOf(scheme);
  return SCHEMES[(index + 1) % SCHEMES.length];
}


/******************************************************************************/


/* Return the display label for a scheme choice. */
export function schemeLabel(scheme) {
  if (scheme === 'light') {
    return 'Light';
  }
  if (scheme === 'dark') {
    return 'Dark';
  }
  return 'Auto';
}


/******************************************************************************/
