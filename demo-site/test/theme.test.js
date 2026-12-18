import fs from 'node:fs';
import vm from 'node:vm';

import { aegis, $ } from '@axel669/aegis';

import './aegis_setup.js';


/******************************************************************************/


export const name = 'Theme pre-paint mirrors';


/******************************************************************************/


/* Read one file relative to this test file. */
const source = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const indexHtml = source('../src/index.html');
const themeSource = source('../src/lib/theme.js');
const themeRuntime = themeSource.replace(/^export /gm, '');


/******************************************************************************/


/* Return all single-quoted strings found in a piece of text. */
const quotedStrings = text => [...text.matchAll(/'([^']*)'/g)].map(match => match[1]);


/******************************************************************************/


/* Return the first capture group of a pattern, and throw when there is no
 * match. */
function matchOne(text, pattern, label) {
  const match = text.match(pattern);
  if (match === null) {
    throw new Error(`Could not find ${label}`);
  }
  return match[1];
}

const prePaintScript = source('../static/theme-init.js');
const prePaintTag = '<script src="./theme-init.js"></script>';
const prePaintIndex = indexHtml.indexOf(prePaintTag);
const firstStyleIndex = indexHtml.indexOf('<link rel="stylesheet"');


/******************************************************************************/


/* Build a fake browser environment with classes, storage and media query
 * state. */
function createEnvironment({ saved = null, mediaDark = false, storageThrows = false } = {}) {
  const classes = new Set();
  const root = {
    dataset: {},
    classList: {
      // Add one class name to the fake root element.
      add(name) {
        classes.add(name);
      },

      // Add or remove one class name according to the force flag.
      toggle(name, force) {
        if (force === true) {
          classes.add(name);
        }
        else {
          classes.delete(name);
        }
      },
    },
  };
  const storage = {
    // Return the saved scheme, or throw when storage is blocked.
    getItem() {
      if (storageThrows === true) {
        throw new Error('blocked');
      }
      return saved;
    },

    // Accept a storage write; the fake storage does not keep values.
    setItem() {},
  };
  const media = {
    matches: mediaDark,

    // Ignore a media query listener being added.
    addEventListener() {},

    // Ignore a media query listener being removed.
    removeEventListener() {},
  };
  const context = {
    localStorage: storage,
    window: { matchMedia: () => media },
    document: { documentElement: root },
  };
  return { context, classes, root };
}


/******************************************************************************/


/* Return the visible theme classes and stored scheme attribute. */
function outcome(environment) {
  return {
    classes: [...environment.classes].sort(),
    scheme: environment.root.dataset.scheme,
  };
}


/******************************************************************************/


/* Run the HTML pre-paint script in a fake environment and return the outcome. */
function runPrePaint(options) {
  const environment = createEnvironment(options);
  vm.runInNewContext(prePaintScript, environment.context);

  return outcome(environment);
}


/******************************************************************************/


/* Run theme.js in a fake environment, read and apply the scheme, and return
 * the outcome. */
function runTheme(options) {
  const environment = createEnvironment(options);
  vm.runInNewContext(themeRuntime, environment.context);

  const scheme = vm.runInContext('readScheme()', environment.context);
  vm.runInContext(`applyScheme(${JSON.stringify(scheme)})`, environment.context);

  return outcome(environment);
}


/******************************************************************************/


aegis.test`theme-init.js matches theme.js and the HTML has no inline script`(() => {
  const themeKey = matchOne(themeSource, /export const STORAGE_KEY = '([^']+)';/, 'theme STORAGE_KEY');
  const htmlKey = matchOne(prePaintScript, /const STORAGE_KEY = '([^']+)';/, 'theme-init STORAGE_KEY');
  const themeSchemes = quotedStrings(
    matchOne(themeSource, /export const SCHEMES = \[([^\]]+)\];/, 'theme SCHEMES')
  );
  const htmlSchemes = quotedStrings(
    matchOne(prePaintScript, /const SCHEMES = \[([^\]]+)\];/, 'theme-init SCHEMES')
  );
  const themeDefault = matchOne(
    themeSource,
    /export function readScheme\(\) \{[\s\S]*?return isValidScheme\(saved\) \? saved : '([^']+)';/,
    'theme readScheme fallback'
  );
  const htmlDefault = matchOne(
    prePaintScript,
    /let scheme = '([^']+)';/,
    'theme-init default scheme'
  );
  const inlineScripts = [...indexHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(match => /\bsrc\s*=/.test(match[1]) === false);

  $.check`the external pre-paint script is before the styles and no inline script remains`(
    $.eq(prePaintIndex >= 0, true),
    $.eq(firstStyleIndex >= 0, true),
    $.eq(prePaintIndex < firstStyleIndex, true),
    $.eq(inlineScripts.length, 0)
  );

  $.check`the storage key, choice list and fallback are the same`(
    $.eq(htmlKey, themeKey),
    $.deepEquals(htmlSchemes, themeSchemes),
    $.eq(htmlDefault, themeDefault),
    $.eq(themeSchemes.includes('auto') && themeSchemes.includes('light') && themeSchemes.includes('dark'), true)
  );

  const cases = [
    { label: 'auto light', saved: null, mediaDark: false, scheme: 'auto', className: 'wa-light' },
    { label: 'auto dark', saved: null, mediaDark: true, scheme: 'auto', className: 'wa-dark' },
    { label: 'stored auto light', saved: 'auto', mediaDark: false, scheme: 'auto', className: 'wa-light' },
    { label: 'stored auto dark', saved: 'auto', mediaDark: true, scheme: 'auto', className: 'wa-dark' },
    { label: 'stored light on dark system', saved: 'light', mediaDark: true, scheme: 'light', className: 'wa-light' },
    { label: 'stored dark on light system', saved: 'dark', mediaDark: false, scheme: 'dark', className: 'wa-dark' },
    { label: 'invalid stored value', saved: 'bogus', mediaDark: true, scheme: 'auto', className: 'wa-dark' },
    { label: 'blocked storage dark', saved: null, mediaDark: true, storageThrows: true, scheme: 'auto', className: 'wa-dark' },
    { label: 'blocked storage light', saved: 'light', mediaDark: true, storageThrows: true, scheme: 'auto', className: 'wa-dark' },
  ];

  $.check`the pre-paint scheme logic matches theme.js for every stored and system choice`(
    ...cases.flatMap(item => {
      const expected = { classes: [item.className], scheme: item.scheme };
      const prePaint = runPrePaint(item);
      const theme = runTheme(item);
      return [
        $.deepEquals(prePaint, expected, item.label),
        $.deepEquals(theme, expected, item.label),
        $.deepEquals(prePaint, theme, `${item.label} parity`),
      ];
    })
  );
});


/******************************************************************************/
