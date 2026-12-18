/* Optional browser check for the CodeMirror editors. Run it by hand with
 * `pnpm test:editor`; default `pnpm test` stays Node-only. It needs Chrome or
 * Chromium; set CHROME_PATH when it is not in a standard install path. */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';

import { SCHEMA_GLOBAL_NAMES } from '../src/lib/api-names.js';
import { DEFAULT_SCHEMA_CODE, SAMPLES, WORKSPACE_STORAGE_KEY } from '../output/test/agordisto.js';


/******************************************************************************/


const here = path.dirname(fileURLToPath(import.meta.url));
const clientDirectory = path.resolve(here, '../output/client');
const programFiles = process.env.PROGRAMFILES ?? '';
const programFilesX86 = process.env['PROGRAMFILES(X86)'] ?? '';
const localAppData = process.env.LOCALAPPDATA ?? '';
const chrome = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome-stable',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  programFiles === '' ? null : path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  programFilesX86 === '' ? null : path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  localAppData === '' ? null : path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
].find(candidate => typeof candidate === 'string' && existsSync(candidate) === true);

if (chrome === undefined) {
  throw new Error('Chrome or Chromium is needed. Set CHROME_PATH to its path.');
}


/******************************************************************************/


/* Wait for a number of milliseconds. */
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const primaryModifier = process.platform === 'darwin' ? 4 : 2;
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};
const schemaGlobals = [...SCHEMA_GLOBAL_NAMES].sort();
const warningKeyPhrases = [
  'Demo only',
  'local storage',
  'Do not paste real secrets or passwords',
];
const statusKeyPhrases = {
  loading: ['loading'],
  running: ['running'],
  'schema-error': ['schema', 'error'],
  waiting: ['wait'],
  loaded: ['loaded'],
  error: ['error'],
};
const hasAllPhrases = (text, phrases) => {
  const normalized = text.replace(/\s+/g, ' ').trim().toLowerCase();
  return phrases.every(phrase => normalized.includes(phrase.toLowerCase()));
};


/******************************************************************************/


/* Parse the Cloudflare _headers file into ordered rules. */
function parseHeaderRules(source) {
  const rules = [];
  let rule = null;

  for (const line of source.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#') === true) {
      continue;
    }

    if (/^\s/.test(line) === false) {
      rule = { pattern: trimmed, remove: [], set: [] };
      rules.push(rule);
      continue;
    }

    if (rule === null) {
      continue;
    }

    if (trimmed.startsWith('!') === true) {
      rule.remove.push(trimmed.slice(1).trim().toLowerCase());
      continue;
    }

    const colon = trimmed.indexOf(':');
    if (colon > 0) {
      rule.set.push([
        trimmed.slice(0, colon).trim().toLowerCase(),
        trimmed.slice(colon + 1).trim(),
      ]);
    }
  }

  return rules;
}


/* Apply the matching _headers rules in order, joining repeated headers and
 * detaching headers named by ! lines. */
function applyHeaderRules(headers, rules, pathname) {
  for (const rule of rules) {
    const matches = rule.pattern === '/*' || rule.pattern === pathname;
    if (matches === false) {
      continue;
    }

    for (const name of rule.remove) {
      delete headers[name];
    }

    for (const [name, value] of rule.set) {
      headers[name] = Object.hasOwn(headers, name) === true
        ? `${headers[name]}, ${value}`
        : value;
    }
  }
}


const headerRules = parseHeaderRules(readFileSync(path.join(clientDirectory, '_headers'), 'utf8'));


/******************************************************************************/


/* Serve the built client locally. The first pass blocks the editor chunk so
 * the fallback textarea stays on screen; the second pass serves it normally. */
let editorAllowed = false;
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname);

    if (pathname === '/_headers') {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('not found');
      return;
    }

    if (editorAllowed === false &&
        pathname.startsWith('/code-editor-runtime-') === true &&
        pathname.endsWith('.js') === true) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('not found');
      return;
    }

    const filePath = path.resolve(clientDirectory, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (filePath.startsWith(`${clientDirectory}${path.sep}`) === false) {
      response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('forbidden');
      return;
    }

    const body = await readFile(filePath);
    const headers = {
      'content-type': contentTypes[path.extname(filePath)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    };
    applyHeaderRules(headers, headerRules, pathname);
    response.writeHead(200, headers);

    response.end(body);
  }
  catch {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('not found');
  }
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/`;
const profileDirectory = mkdtempSync(path.join(tmpdir(), 'agordisto-editor-check-'));
let chromeProcess;
let socket;


/******************************************************************************/


try {
  chromeProcess = spawn(chrome, [
    '--headless=new',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDirectory}`,
    'about:blank',
  ], { stdio: 'ignore' });

  const portFile = path.join(profileDirectory, 'DevToolsActivePort');
  let debugPort = null;

  for (let attempt = 0; attempt < 100 && debugPort === null; attempt += 1) {
    if (existsSync(portFile) === true) {
      const parsed = Number(readFileSync(portFile, 'utf8').split('\n')[0]);
      if (Number.isInteger(parsed) && parsed > 0) {
        debugPort = parsed;
        break;
      }
    }

    await delay(50);
  }

  if (debugPort === null) {
    throw new Error('Chrome did not open its debugging port.');
  }

  let targets = null;
  for (let attempt = 0; attempt < 50 && targets === null; attempt += 1) {
    try {
      const response = await globalThis.fetch(`http://127.0.0.1:${debugPort}/json/list`);
      targets = await response.json();
    }
    catch {
      await delay(50);
    }
  }

  const pageTarget = targets?.find(target => target.type === 'page');
  if (pageTarget?.webSocketDebuggerUrl === undefined) {
    throw new Error('Chrome did not provide a page target.');
  }

  socket = new globalThis.WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('Cannot connect to Chrome.')), { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const logEntries = [];

  // Reject and clear every request that is still waiting for a Chrome reply.
  const rejectPending = error => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  };

  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);

    if (message.method === 'Log.entryAdded') {
      logEntries.push(message.params.entry);
      return;
    }

    if (message.id === undefined) {
      return;
    }

    const entry = pending.get(message.id);
    if (entry === undefined) {
      return;
    }

    pending.delete(message.id);
    clearTimeout(entry.timer);
    if (message.error !== undefined) {
      entry.reject(new Error(`${entry.method}: ${message.error.message}`));
    }
    else {
      entry.resolve(message.result);
    }
  });
  socket.addEventListener('close', () => rejectPending(new Error('Chrome closed the debugging connection.')));
  socket.addEventListener('error', () => rejectPending(new Error('Chrome debugging connection failed.')));


  /****************************************************************************/


  /* Send one Chrome DevTools protocol command and wait for its reply. */
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId;

    nextId += 1;

    const timer = setTimeout(() => {
      if (pending.delete(id) === true) {
        reject(new Error(`${method} timed out.`));
      }
    }, 10000);

    pending.set(id, { resolve, reject, method, timer });

    try {
      socket.send(JSON.stringify({ id, method, params }));
    }
    catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(error);
    }
  });


  /****************************************************************************/


  /* Evaluate a JavaScript expression in the page and return its value. */
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });

    if (result.exceptionDetails !== undefined) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? 'Page evaluation failed.');
    }

    return result.result.value;
  };


  /****************************************************************************/


  /* Wait for two animation frames so the page finishes rendering. */
  const settle = () => evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');


  /****************************************************************************/


  /* Poll a page expression until it becomes truthy or the timeout expires. */
  const waitFor = async (expression, label, timeout = 10000) => {
    const deadline = Date.now() + timeout;
    let lastError = null;

    while (Date.now() < deadline) {
      try {
        const value = await evaluate(expression);

        if (value !== false && value !== null && value !== undefined && value !== 0 && value !== '') {
          return value;
        }
      }
      catch (error) {
        lastError = error;
      }

      await delay(50);
    }

    throw new Error(`Timed out waiting for ${label}.${lastError === null ? '' : ` ${lastError.message}`}`);
  };


  /****************************************************************************/


  /* Navigate the page to the test server and wait for it to load. */
  const navigate = async () => {
    await send('Page.navigate', { url: baseUrl });
    await waitFor('document.readyState === "complete"', 'page load');
  };


  /****************************************************************************/


  /* Build an expression that checks the results panel state and status badge text. */
  const statusIs = state => `(() => {
    const panel = document.querySelector('.results-panel');
    const badge = panel?.querySelector('.status-pill');
    if (panel?.dataset.status !== ${JSON.stringify(state)} || badge === null || badge === undefined) {
      return false;
    }
    const text = badge.textContent.replace(/\\s+/g, ' ').trim().toLowerCase();
    const phrases = ${JSON.stringify(statusKeyPhrases[state])};
    return badge.getBoundingClientRect().width > 0 &&
      window.getComputedStyle(badge).visibility !== 'hidden' &&
      phrases.every(phrase => text.includes(phrase));
  })()`;


  /****************************************************************************/


  /* Wait for a run to start and then finish loading. */
  const waitForRun = async (after) => {
    await waitFor(`${statusIs('running')} || ${statusIs('loading')}`, `results to start running ${after}`);
    await waitFor(statusIs('loaded'), `results to finish loading ${after}`);
  };


  /****************************************************************************/


  /* Read the schema code saved in localStorage for the active item. */
  const savedSchema = `(() => {
    const workspace = JSON.parse(localStorage.getItem(${JSON.stringify(WORKSPACE_STORAGE_KEY)}) ?? 'null');
    const item = workspace?.items?.find(entry => entry.id === workspace.activeId);
    return item?.inputs?.schemaCode ?? null;
  })()`;


  /****************************************************************************/


  /* Send one key press with optional modifier flags to the page. */
  const pressKey = async (keyName, code, keyCode, modifiers = 0) => {
    const event = {
      key: keyName,
      code,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode,
      modifiers,
    };

    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  };


  /****************************************************************************/


  /* Click the schema editor and wait for CodeMirror to take focus. Click the
   * visible part of the line: a long line can scroll sideways under the sticky
   * gutter when it is brought into view. */
  const focusSchemaEditor = async () => {
    const point = await evaluate(`(() => {
      const editor = document.querySelector('.code-editor .cm-editor');
      const line = editor.querySelector('.cm-line');
      const scroller = editor.querySelector('.cm-scroller');
      const gutter = editor.querySelector('.cm-gutters');
      line.scrollIntoView({ block: 'center' });
      const lineRect = line.getBoundingClientRect();
      const scrollerRect = scroller.getBoundingClientRect();
      const gutterRect = gutter === null ? lineRect : gutter.getBoundingClientRect();
      const left = Math.max(lineRect.left, gutterRect.right);
      const right = Math.min(lineRect.right, scrollerRect.right);
      return {
        x: right > left ? (left + right) / 2 : gutterRect.right + 12,
        y: lineRect.top + lineRect.height / 2,
      };
    })()`);

    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1,
    });

    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1,
    });

    await waitFor(
      `document.querySelector('.code-editor .cm-editor')?.classList.contains('cm-focused') === true`,
      'CodeMirror focus'
    );
  };


  /****************************************************************************/


  /* Change the active saved item in localStorage and return whether it existed. */
  const updateActiveItem = (change, payload = null) => evaluate(`(() => {
    const key = ${JSON.stringify(WORKSPACE_STORAGE_KEY)};
    const workspace = JSON.parse(localStorage.getItem(key) ?? 'null');
    const item = workspace?.items?.find(entry => entry.id === workspace.activeId);
    if (item === undefined) {
      return false;
    }
    (${change})(item, ${JSON.stringify(payload)});
    localStorage.setItem(key, JSON.stringify(workspace));
    return true;
  })()`);

  /* Set the active saved item's schema and reload the page. */
  const setActiveSchema = async code => {
    const updated = await updateActiveItem(`(item, code) => { item.inputs.schemaCode = code; }`, code);
    assert.equal(updated, true, 'The saved schema can be updated.');
    await navigate();
  };

  /* Click a top-level left tab and wait for its panel to become active. */
  const showLeftTab = async name => {
    await evaluate(`document.querySelector('.workbench-tabs-wrap > .workbench-tabs > wa-tab[panel="${name}"]').click()`);
    await waitFor(`document.querySelector('.input-column wa-tab-panel[name="${name}"]')?.active === true`, `left ${name} tab`);
  };

  /* Measure the saved-items trigger against the left panel and tab row. */
  const savedMenuMetrics = () => evaluate(`(() => {
    const panel = document.querySelector('.input-column .workbench-panel');
    const wrap = panel.querySelector('.workbench-tabs-wrap');
    const menu = wrap.querySelector('.saved-menu');
    const trigger = menu.querySelector('.saved-trigger');
    const group = wrap.querySelector('.workbench-tabs');
    const nav = group.shadowRoot.querySelector('.nav');
    const lastTab = [...group.querySelectorAll(':scope > wa-tab')].at(-1);
    const panelRect = panel.getBoundingClientRect();
    const triggerRect = trigger.getBoundingClientRect();
    const navRect = nav.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    return {
      position: getComputedStyle(menu).position,
      gap: +(triggerRect.left - lastTab.getBoundingClientRect().right).toFixed(1),
      topGap: +(triggerRect.top - panelRect.top).toFixed(1),
      bottomGap: +(navRect.bottom - triggerRect.bottom).toFixed(1),
      centerDiff: +Math.abs((triggerRect.top + triggerRect.height / 2) - ((panelRect.top + navRect.bottom) / 2)).toFixed(1),
      aboveTabs: menuRect.bottom <= navRect.top + 0.5,
      insidePanel: triggerRect.width > 0 && triggerRect.height > 0 &&
        triggerRect.left >= panelRect.left && triggerRect.right <= panelRect.right &&
        triggerRect.top >= panelRect.top && triggerRect.bottom <= panelRect.bottom,
      beforeTabs: (menu.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    };
  })()`);

  /* Assert the saved-items overlay clears the tabs and separator and stays centered. */
  const assertSavedOverlay = layout => {
    assert.equal(layout.position, 'absolute', 'The saved-items menu overlays the tab row.');
    assert.ok(layout.gap > 0, 'The saved-items trigger clears the left tabs.');
    assert.equal(layout.beforeTabs, true, 'The saved-items menu comes before the tabs in DOM order.');
    assert.equal(layout.insidePanel, true, 'The saved-items trigger stays inside the panel.');
    assert.ok(layout.centerDiff <= 1.5, 'The saved-items trigger centers between the panel top and separator.');
    assert.ok(Math.abs(layout.topGap - layout.bottomGap) <= 1.5, 'The saved-items trigger has balanced vertical space.');
    assert.ok(layout.bottomGap > 4, 'The saved-items trigger clears the tab separator.');
  };

  /* Update the active saved item in localStorage and wait for the reload. */
  const patchActiveItem = async (fields, inputs = null) => {
    const updated = await updateActiveItem(`(item, { fields, inputs }) => {
      Object.assign(item, fields);
      if (inputs !== null) {
        Object.assign(item.inputs, inputs);
      }
    }`, { fields, inputs });
    assert.equal(updated, true, 'The active saved item can be updated for testing.');
    await navigate();
    await waitFor(`document.querySelectorAll('.code-editor .cm-editor').length === 3 && document.querySelectorAll('wa-textarea').length === 0`, 'editors after saved-item update');
    await waitFor(statusIs('loaded'), 'load after saved-item update');
  };

  /* Check that a schema hint labels and renders every global as inline code. */
  const assertSchemaHint = (hint, label) => {
    assert.match(hint.text, /\bGlobals\b/i, `${label} labels the global names.`);
    assert.deepEqual([...hint.codes].sort(), schemaGlobals, `${label} renders every schema global as inline code.`);
    for (const name of schemaGlobals) {
      assert.match(hint.text, new RegExp(`\\b${name}\\b`), `${label} lists ${name} as a separate name.`);
    }
  };

  /* Wait until load options and input-layer controls match expected values. */
  const layerStateExpression = `(() => {
    const options = document.querySelector('.options-pane');
    return {
      strict: options.querySelector('wa-select')?.value,
      expand: options.querySelector('wa-switch')?.checked,
      format: document.querySelector('.input-tabs > wa-tab-panel[name="config"] wa-select')?.value,
      cli: document.querySelector('.input-tabs > wa-tab-panel[name="cli"] wa-input')?.value,
    };
  })()`;
  const waitForLayerState = (expected, label) => waitFor(`(() => {
    const state = ${layerStateExpression};
    return Object.entries(${JSON.stringify(expected)}).every(([key, value]) => state[key] === value);
  })()`, label);

  /* Open the saved-items menu and click the first item matching an expression. */
  const chooseDropdownItem = async (match, label) => {
    await evaluate(`document.querySelector('.saved-trigger').click()`);
    await waitFor(`[...document.querySelectorAll('wa-dropdown-item')].some(entry => ${match})`, label);
    await evaluate(`[...document.querySelectorAll('wa-dropdown-item')].find(entry => ${match}).click()`);
  };

  /* Click a saved item by name and wait for the active label. */
  const chooseSavedItem = async name => {
    const literal = JSON.stringify(name);
    await chooseDropdownItem(`entry.value.startsWith('item:') && entry.textContent.trim() === ${literal}`, `saved item ${name}`);
    await waitFor(`document.querySelector('.saved-trigger-label')?.textContent === ${literal}`, `active saved item ${name}`);
  };

  /* Click one saved-items menu item by its value attribute. */
  const chooseMenuItem = async value => {
    await chooseDropdownItem(`entry.value === ${JSON.stringify(value)}`, `menu item ${value}`);
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.bringToFront');

  /* Fallback editing: block the editor chunk, edit the plain textarea, and
   * check that the app receives and runs the new schema. */
  await navigate();
  await waitFor(`(() => {
    const areas = [...document.querySelectorAll('wa-textarea')];
    const hasOne = phrase => areas.filter(area =>
      typeof area.label === 'string' && area.label.toLowerCase().includes(phrase)).length === 1;
    const schema = areas.find(area => typeof area.label === 'string' && /schema/i.test(area.label));
    return document.querySelectorAll('.code-editor .cm-editor').length === 0 &&
      areas.length === 3 &&
      hasOne('schema') === true &&
      hasOne('.env') === true &&
      hasOne('json5') === true &&
      schema?.shadowRoot?.querySelector('textarea') !== null;
  })()`, 'fallback textareas');
  await waitFor(statusIs('loaded'), 'initial fallback load');

  const fallbackHint = await evaluate(`(() => {
    const schema = [...document.querySelectorAll('wa-textarea')].find(area => /schema/i.test(area.label));
    const hint = schema?.querySelector('.code-editor-hint');
    return {
      text: hint?.textContent.trim() ?? '',
      codes: hint === null || hint === undefined ? [] : [...hint.querySelectorAll('code')].map(code => code.textContent.trim()),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  })()`);
  assertSchemaHint(fallbackHint, 'The fallback schema hint');
  assert.ok(fallbackHint.overflow <= 0, 'The fallback schema hint does not overflow the page.');

  const fallbackFocused = await evaluate(`(() => {
    const schema = [...document.querySelectorAll('wa-textarea')].find(area => /schema/i.test(area.label));
    const inner = schema.shadowRoot.querySelector('textarea');
    inner.focus();
    inner.setSelectionRange(inner.value.length, inner.value.length);
    return schema.shadowRoot.activeElement === inner;
  })()`);
  assert.equal(fallbackFocused, true, 'The schema fallback textarea takes focus.');

  const fallbackComment = '\n// fallback edit';
  await send('Input.insertText', { text: fallbackComment });
  await waitFor(
    `(${savedSchema}).endsWith(${JSON.stringify(fallbackComment)}) === true`,
    'fallback edit in localStorage'
  );
  await waitForRun('after the fallback edit');

  /* CodeMirror: edit, scroll down, load a saved example, then check scroll
   * reset and that Ctrl+Z cannot restore text from before the load. */
  editorAllowed = true;
  await evaluate('localStorage.clear(); true');
  await navigate();
  await waitFor(`(() => {
    return document.querySelectorAll('.code-editor .cm-editor').length === 3 &&
      document.querySelectorAll('wa-textarea').length === 0;
  })()`, 'CodeMirror editors');
  await waitFor(statusIs('loaded'), 'initial CodeMirror load');

  const securityUi = await evaluate(`(() => {
    const warning = document.querySelector('.saved-input-warning');
    return {
      warningText: warning?.textContent ?? '',
      warningRole: warning?.getAttribute('role') ?? '',
      warningVisible: warning !== null &&
        warning.getBoundingClientRect().width > 0 &&
        getComputedStyle(warning).visibility !== 'hidden',
      themeScript: document.querySelectorAll('script[src="./theme-init.js"]').length,
    };
  })()`);
  assert.equal(securityUi.warningRole, 'note', 'The saved-input warning is a note.');
  assert.ok(
    hasAllPhrases(securityUi.warningText, warningKeyPhrases),
    'The saved-input warning states its key limits.'
  );
  assert.equal(securityUi.warningVisible, true, 'The saved-input warning is not hidden.');
  assert.equal(securityUi.themeScript, 1, 'The theme pre-paint script is external.');

  const hintUi = await evaluate(`(() => {
    const hint = document.querySelector('.schema-pane .code-editor-hint');
    return {
      text: hint?.textContent.trim() ?? '',
      codes: hint === null || hint === undefined ? [] : [...hint.querySelectorAll('code')].map(code => code.textContent.trim()),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  })()`);
  assertSchemaHint(hintUi, 'The schema hint');
  assert.ok(hintUi.overflow <= 0, 'The schema hint does not overflow the page.');

  /* The sampleConfig() tab sits between Fields and dump() and shows indented
   * static defaults without dynamic or required fields. */
  const resultsTabNames = await evaluate(
    `[...document.querySelectorAll('.results-panel .workbench-tabs > wa-tab')].map(tab => tab.getAttribute('panel'))`
  );
  assert.deepEqual(
    resultsTabNames,
    ['fields', 'sampleConfig', 'dump', 'describe', 'console'],
    'The sampleConfig() tab sits between Fields and dump().'
  );
  await evaluate(`document.querySelector('.results-panel wa-tab[panel="sampleConfig"]').click()`);
  await waitFor(
    `document.querySelector('.results-panel wa-tab-panel[name="sampleConfig"]')?.active === true`,
    'sampleConfig tab active'
  );
  await waitFor(`(() => {
    const highlighter = document.querySelector('.results-panel wa-tab-panel[name="sampleConfig"] wa-code-highlighter');
    const code = highlighter?.code ?? highlighter?.getAttribute('code') ?? '';
    return code.includes('"name": "Agordisto Demo"');
  })()`, 'sampleConfig output');
  const sampleUi = await evaluate(`(() => {
    const highlighter = document.querySelector('.results-panel wa-tab-panel[name="sampleConfig"] wa-code-highlighter');
    return {
      label: highlighter?.label ?? highlighter?.getAttribute('label') ?? '',
      language: highlighter?.language ?? highlighter?.getAttribute('language') ?? '',
      code: highlighter?.code ?? highlighter?.getAttribute('code') ?? '',
    };
  })()`);
  const expectedSample = JSON.stringify({
    app: { name: 'Agordisto Demo' },
    server: { host: '127.0.0.1', port: 3000 },
    debug: false,
    timeout: '30s',
    tags: ['demo'],
  }, null, 2);
  assert.equal(sampleUi.label, 'sampleConfig() output', 'The sample tab labels its output.');
  assert.equal(sampleUi.language, 'json', 'The sample tab highlights the output as JSON.');
  assert.equal(sampleUi.code, expectedSample, 'The sample tab shows the indented static defaults.');
  assert.equal(sampleUi.code.includes('api_key'), false, 'The sample omits required fields without a default.');
  assert.equal(sampleUi.code.includes('greeting'), false, 'The sample omits dynamic defaults.');
  await evaluate(`document.querySelector('.results-panel wa-tab[panel="fields"]').click()`);
  await waitFor(
    `document.querySelector('.results-panel wa-tab-panel[name="fields"]')?.active === true`,
    'fields tab restored after sample check'
  );

  /* The saved-items menu overlays the left tab row, stays visible on every
   * left tab, and comes before the tabs in focus order. */
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await settle();
  assertSavedOverlay(await savedMenuMetrics());

  for (const name of ['options', 'inputs', 'schema']) {
    await showLeftTab(name);
    assert.equal((await savedMenuMetrics()).insidePanel, true, `The saved-items trigger stays visible on the ${name} tab.`);
  }

  await evaluate(`(() => { document.querySelector('.saved-trigger').focus(); return true; })()`);
  assert.equal(await evaluate(`document.activeElement?.classList.contains('saved-trigger') === true`), true, 'The saved-items trigger takes focus.');
  await pressKey('Tab', 'Tab', 9);
  assert.equal(await waitFor(`document.activeElement?.tagName`, 'tab after saved menu'), 'WA-TAB', 'Tab moves to the first left tab.');
  await pressKey('Tab', 'Tab', 9, 8);
  assert.equal(await waitFor(`document.activeElement?.classList.contains('saved-trigger') === true`, 'saved menu after shift-tab'), true, 'Shift+Tab returns to the saved menu.');

  await send('Emulation.setDeviceMetricsOverride', { width: 600, height: 900, deviceScaleFactor: 1, mobile: false });
  await settle();
  const narrowMenu = await savedMenuMetrics();
  assert.equal(narrowMenu.position, 'static', 'Narrow panels keep the saved menu in its own row.');
  assert.equal(narrowMenu.aboveTabs, true, 'The narrow saved menu stays above the tabs without overlap.');
  await send('Emulation.clearDeviceMetricsOverride');
  await settle();

  /* Switching saved items from any left tab updates the displayed controls. */
  const patchedState = {
    strict: 'warn',
    expand: true,
    format: 'json5',
    cli: '--name "Patched JSON"',
  };
  await patchActiveItem({}, {
    strict: 'warn',
    expandEnv: true,
    cliText: '--name "Patched JSON"',
    envRows: [{ name: 'PATCHED_ENV', value: 'yes' }],
    dotenvContent: 'API_KEY=patched-json-key',
    configContent: '{ app: { name: "Patched JSON" } }',
  });
  await showLeftTab('options');
  await waitForLayerState(patchedState, 'patched saved-item controls');
  await chooseSavedItem('YAML Example');
  const yamlState = { strict: 'error', expand: false, format: 'yaml', cli: '--name "From the command line" --debug' };
  await waitForLayerState(yamlState, 'YAML saved-item controls');
  assert.equal(await evaluate(`document.querySelector('.input-column wa-tab-panel[name="options"]')?.active`), true, 'Saved-item selection keeps the current left tab open.');

  await showLeftTab('inputs');
  await evaluate(`document.querySelector('.input-tabs > wa-tab[panel="config"]').click()`);
  await waitFor(
    `document.querySelector('.input-tabs > wa-tab-panel[name="config"]')?.active === true && document.querySelector('.input-tabs > wa-tab-panel[name="config"] .cm-content')?.textContent.includes('YAML works')`,
    'YAML config display'
  );
  await chooseSavedItem('JSON Example');
  await waitFor(`document.querySelector('.input-tabs > wa-tab-panel[name="config"] .cm-content')?.textContent.includes('Patched JSON')`, 'JSON config display');
  await waitForLayerState(patchedState, 'restored saved-item controls');

  await showLeftTab('schema');
  await chooseMenuItem('clear');
  await waitFor(`document.querySelector('.schema-pane .cm-content')?.textContent.includes('Add fields to defineConfig')`, 'empty schema display');
  await waitFor(`(() => {
    const workspace = JSON.parse(localStorage.getItem(${JSON.stringify(WORKSPACE_STORAGE_KEY)}) ?? 'null');
    const item = workspace?.items?.find(entry => entry.id === workspace.activeId);
    return typeof item?.name === 'string' && item.name.trim() !== '' &&
      document.querySelector('.saved-trigger-label')?.textContent === item.name;
  })()`, 'saved-items label after clear');
  await chooseMenuItem('example:json');
  await waitFor(
    `document.querySelector('.schema-pane .cm-content')?.textContent.includes('return defineConfig(') && document.querySelector('.saved-trigger-label')?.textContent === 'JSON Example'`,
    'JSON example display'
  );
  await waitForRun('after restoring the JSON example');

  /* The saved-items menu lists every baked-in sample and can load the custom
   * type and custom parser samples on demand. */
  await evaluate(`document.querySelector('.saved-trigger').click()`);
  await waitFor(`document.querySelector('.saved-dropdown')?.open === true`, 'saved menu open for sample list');
  const exampleEntries = await evaluate(`[...document.querySelectorAll('wa-dropdown-item')]
    .filter(entry => entry.value.startsWith('example:'))
    .map(entry => ({
      value: entry.value,
      label: entry.querySelector('.saved-item-label')?.textContent.trim() ?? '',
      description: entry.querySelector('.saved-example-description')?.textContent.trim() ?? '',
    }))`);
  assert.deepEqual(
    exampleEntries,
    Object.entries(SAMPLES).map(([kind, sample]) => ({
      value: `example:${kind}`,
      label: `Load ${sample.name}`,
      description: sample.description,
    })),
    'The saved-items menu lists every baked-in sample with its description in order.'
  );
  const examplesHeading = await evaluate(`(() => {
    const heading = document.querySelector('.saved-dropdown .saved-menu-heading');
    const firstExample = [...document.querySelectorAll('.saved-dropdown wa-dropdown-item')]
      .find(entry => typeof entry.value === 'string' && entry.value.startsWith('example:'));
    return {
      text: heading?.textContent.trim() ?? '',
      beforeExamples: heading !== null && firstExample !== undefined &&
        (heading.compareDocumentPosition(firstExample) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    };
  })()`);
  assert.equal(examplesHeading.text, 'Examples', 'The sample links sit under an Examples heading.');
  assert.equal(examplesHeading.beforeExamples, true, 'The Examples heading comes before the sample links.');
  await pressKey('Escape', 'Escape', 27);
  await waitFor(`document.querySelector('.saved-dropdown')?.open === false`, 'close sample list menu');

  await chooseMenuItem('example:customType');
  await waitFor(
    `document.querySelector('.schema-pane .cm-content')?.textContent.includes("registerType('size'") && document.querySelector('.saved-trigger-label')?.textContent === 'Custom Type Example'`,
    'custom type example display'
  );
  await waitForRun('after loading the custom type example');
  await waitFor(`[...document.querySelectorAll('.field-row')].some(row =>
    row.querySelector('.field-path')?.textContent === 'uploads.iconSize' &&
    row.querySelector('.field-value')?.textContent === '65536')`, 'custom type field values');

  await chooseMenuItem('example:customParser');
  await waitFor(
    `document.querySelector('.schema-pane .cm-content')?.textContent.includes('Parse the value of an item from an .ini file') && document.querySelector('.saved-trigger-label')?.textContent === 'Custom Parser Example'`,
    'custom parser example display'
  );
  await waitForRun('after loading the custom parser example');
  await waitFor(`[...document.querySelectorAll('.field-row')].some(row =>
    row.querySelector('.field-path')?.textContent === 'features.max_uploads' &&
    row.querySelector('.field-value')?.textContent === '12')`, 'custom parser field values');

  /* The INI config gets real INI highlighting and no missing-parser hint. */
  await showLeftTab('inputs');
  await evaluate(`document.querySelector('.input-tabs > wa-tab[panel="config"]').click()`);
  await waitFor(
    `document.querySelector('.input-tabs > wa-tab-panel[name="config"]')?.active === true && document.querySelector('.input-tabs > wa-tab-panel[name="config"] .cm-content')?.textContent.includes('; The call to registerParser() adds this INI format')`,
    'INI config display'
  );
  const iniHighlight = await evaluate(`(() => {
    const panel = document.querySelector('.input-tabs > wa-tab-panel[name="config"]');
    const lines = [...panel.querySelectorAll('.cm-line')];
    const lineSpans = match => {
      const line = lines.find(entry => entry.textContent.includes(match));
      if (line === undefined) {
        return [];
      }
      return [...line.querySelectorAll('span')].map(span => ({
        className: span.className,
        fontStyle: getComputedStyle(span).fontStyle,
        fontWeight: getComputedStyle(span).fontWeight,
      }));
    };
    return {
      comment: lineSpans('; The call to registerParser() adds this INI format'),
      header: lineSpans('[app]'),
      hintExists: document.querySelector('.format-hint') !== null,
    };
  })()`);
  assert.ok(iniHighlight.comment.length > 0, 'INI comments get a highlight token.');
  assert.ok(iniHighlight.comment.some(span => span.fontStyle === 'italic'), 'INI comments are italic.');
  assert.ok(iniHighlight.header.length > 0, 'INI section headers get a highlight token.');
  assert.ok(
    iniHighlight.header.some(span => Number.parseInt(span.fontWeight, 10) >= 600 || span.fontWeight === 'bold'),
    'INI section headers are bold.'
  );
  assert.notEqual(
    iniHighlight.header[0].className,
    iniHighlight.comment[0].className,
    'INI headers and comments use different highlight tokens.'
  );
  assert.equal(iniHighlight.hintExists, false, 'A schema with an INI parser shows no missing-parser hint.');

  /* Selecting INI without a registered parser shows a hint. */
  await setActiveSchema("return defineConfig({ ok: { type: 'boolean', default: true } });");
  await waitFor(`document.querySelectorAll('.code-editor .cm-editor').length === 3`, 'editors after removing the INI parser');
  await showLeftTab('inputs');
  await evaluate(`document.querySelector('.input-tabs > wa-tab[panel="config"]').click()`);
  await waitFor(
    `document.querySelector('.input-tabs > wa-tab-panel[name="config"]')?.active === true && (document.querySelector('.format-hint')?.textContent ?? '').includes("registerParser('ini'")`,
    'missing INI parser hint'
  );
  const parserHint = await evaluate(`(() => {
    const hint = document.querySelector('.format-hint');
    if (hint === null) {
      return null;
    }
    const rect = hint.getBoundingClientRect();
    return {
      text: hint.textContent.replace(/\\s+/g, ' ').trim(),
      visible: rect.width > 0 && rect.height > 0 && getComputedStyle(hint).visibility !== 'hidden',
      codes: [...hint.querySelectorAll('code')].map(code => code.textContent.trim()),
    };
  })()`);
  assert.ok(parserHint !== null && parserHint.visible, 'The missing INI parser hint is visible.');
  assert.match(parserHint.text, /No \.ini parser is registered\./, 'The hint says the INI parser is missing.');
  assert.match(parserHint.text, /registerParser\('ini', parse\)/, 'The hint shows how to register the INI parser.');
  assert.deepEqual(
    parserHint.codes,
    ['.ini', "registerParser('ini', parse)"],
    'The hint renders the format and call as code.'
  );

  await chooseMenuItem('example:customParser');
  await waitFor(
    `document.querySelector('.saved-trigger-label')?.textContent === 'Custom Parser Example' && (${savedSchema})?.includes("registerParser('ini'") === true`,
    'custom parser example restored'
  );
  await waitForRun('after restoring the custom parser example');

  await chooseMenuItem('example:dynamicPaths');
  await waitFor(
    `document.querySelector('.saved-trigger-label')?.textContent === 'Dynamic Paths Example' && (${savedSchema})?.includes("getOsConfigDir('agordisto-demo')") === true`,
    'dynamic paths example display'
  );
  await waitForRun('after loading the dynamic paths example');
  await waitFor(`(() => {
    const rows = [...document.querySelectorAll('.field-row')];
    const values = Object.fromEntries(rows.map(row => [
      row.querySelector('.field-path')?.textContent,
      {
        value: row.querySelector('.field-value')?.textContent ?? '',
        source: row.querySelector('.source-pill')?.textContent.trim() ?? '',
      },
    ]));
    return values['paths.configDir']?.value.includes('/home/demo/.config/agordisto-demo') === true &&
      values['paths.configDir']?.source === 'dynamic' &&
      values['paths.storageFile']?.value.includes('/home/demo/.config/agordisto-demo/cache/data/dynamic-paths-demo.json') === true &&
      values['paths.storageFile']?.source === 'dynamic' &&
      values['server.url']?.value.includes('http://127.0.0.1:8080/') === true &&
      values['server.url']?.source === 'dynamic';
  })()`, 'dynamic path and URL field values');

  /* Long saved names stay clamped in the menu and clear the tabs. */
  const longName = 'W'.repeat(80);
  await patchActiveItem({ name: longName });
  await send('Emulation.setDeviceMetricsOverride', { width: 700, height: 900, deviceScaleFactor: 1, mobile: false });
  await settle();
  assertSavedOverlay(await savedMenuMetrics());

  await evaluate(`document.querySelector('.saved-trigger').click()`);
  await delay(250);
  const longMenu = await evaluate(`(() => {
    const panel = document.querySelector('.input-column .workbench-panel').getBoundingClientRect();
    const dropdown = document.querySelector('.saved-dropdown');
    const menu = dropdown.shadowRoot.querySelector('#menu');
    const item = [...document.querySelectorAll('wa-dropdown-item')]
      .find(entry => entry.value.startsWith('item:') && entry.textContent.trim() === ${JSON.stringify(longName)});
    const label = item?.querySelector('.saved-item-label');
    const style = label === null || label === undefined ? null : getComputedStyle(label);
    const menuRect = menu.getBoundingClientRect();
    return {
      open: dropdown.open === true,
      insidePanel: menuRect.left >= panel.left - 0.5 && menuRect.right <= panel.right + 0.5,
      itemTitle: item?.title ?? '',
      labelText: label?.textContent ?? '',
      clipped: label !== null && label !== undefined && label.scrollWidth > label.clientWidth,
      ellipsis: style?.textOverflow === 'ellipsis' && style?.overflow === 'hidden' && style?.whiteSpace === 'nowrap',
    };
  })()`);
  assert.equal(longMenu.open, true, 'The saved-items menu opens for the long-name check.');
  assert.equal(longMenu.insidePanel, true, 'The long-name saved-items menu stays inside the left panel.');
  assert.equal(longMenu.itemTitle, longName, 'The saved item exposes the full name on hover.');
  assert.equal(longMenu.labelText, longName, 'The label keeps the full saved name as its text.');
  assert.ok(longMenu.clipped && longMenu.ellipsis, 'The long saved name is clamped with an ellipsis.');
  await pressKey('Escape', 'Escape', 27);
  await waitFor(`document.querySelector('.saved-dropdown')?.open === false`, 'close long-name menu');
  await send('Emulation.clearDeviceMetricsOverride');
  await settle();

  await focusSchemaEditor();
  await pressKey('Home', 'Home', 36, primaryModifier);
  await send('Input.insertText', { text: 'x' });
  await waitFor(`(${savedSchema}).startsWith('x') === true`, 'CodeMirror edit in localStorage');

  const scrolled = await evaluate(`(() => {
    const scroller = document.querySelector('.code-editor .cm-scroller');
    scroller.scrollTop = 400;
    return scroller.scrollTop;
  })()`);
  assert.equal(scrolled, 400, 'The schema editor scrolls down before the saved-item load.');

  await chooseMenuItem('example:json');
  await waitFor(`(${savedSchema}) === ${JSON.stringify(DEFAULT_SCHEMA_CODE)}`, 'JSON example load');
  await waitForRun('after the JSON example load');
  await settle();

  const afterLoad = await evaluate(`(() => {
    const editor = document.querySelector('.code-editor .cm-editor');
    return {
      scrollTop: editor.querySelector('.cm-scroller').scrollTop,
      firstLine: editor.querySelector('.cm-line')?.textContent ?? '',
    };
  })()`);
  assert.equal(afterLoad.scrollTop, 0, 'Loading a saved item resets the editor scroll to the top.');
  assert.ok(afterLoad.firstLine.startsWith('return defineConfig('), 'Loading a saved item restores the schema text.');

  await focusSchemaEditor();
  await pressKey('z', 'KeyZ', 90, primaryModifier);
  await settle();
  assert.equal(
    await evaluate(savedSchema),
    DEFAULT_SCHEMA_CODE,
    'Undo does not bring back text from before a saved-item load.'
  );

  /* Selection colour on the cursor line in both schemes: the active line must
   * not cover the selection layer. */
  await pressKey('a', 'KeyA', 65, primaryModifier);
  await waitFor(`document.querySelectorAll('.code-editor .cm-selectionBackground').length > 0`, 'selection marks');
  const selections = await evaluate(`(() => {
    const root = document.documentElement;
    const editor = document.querySelector('.code-editor .cm-editor');
    const results = [];
    for (const scheme of ['wa-light', 'wa-dark']) {
      root.classList.remove('wa-light', 'wa-dark');
      root.classList.add(scheme);
      const active = editor.querySelector('.cm-activeLine');
      const marks = [...editor.querySelectorAll('.cm-selectionBackground')]
        .filter(mark => mark.getBoundingClientRect().width > 0);
      results.push({
        scheme,
        activeLineBackground: active === null ? null : getComputedStyle(active).backgroundColor,
        markCount: marks.length,
        markBackgrounds: marks.map(mark => getComputedStyle(mark).backgroundColor),
      });
    }
    return results;
  })()`);
  for (const selection of selections) {
    assert.equal(selection.activeLineBackground, 'rgba(0, 0, 0, 0)', `The active line stays clear in ${selection.scheme}.`);
    assert.ok(selection.markCount > 0, `Selection marks show on the cursor line in ${selection.scheme}.`);
    assert.ok(
      selection.markBackgrounds.some(color => color !== 'rgba(0, 0, 0, 0)'),
      `Selection marks have a visible colour in ${selection.scheme}.`
    );
  }
  await pressKey('ArrowLeft', 'ArrowLeft', 37);
  await settle();

  /* Undo still works inside one editing session. */
  await send('Input.insertText', { text: 'x' });
  await waitFor(`(${savedSchema}).startsWith('x') === true`, 'second CodeMirror edit');
  await pressKey('z', 'KeyZ', 90, primaryModifier);
  await waitFor(`(${savedSchema}) === ${JSON.stringify(DEFAULT_SCHEMA_CODE)}`, 'session undo');

  /* Console flow in the real page: switch to the console tab, trigger the
   * 5 second timeout with an infinite loop while pending, block a second
   * submit, then check recovery and a normal expression. */
  const consoleInput = `document.querySelector('.console-form wa-input')`;
  const consoleTabPoint = await evaluate(`(() => {
    const tab = document.querySelector('.results-panel wa-tab[panel="console"]');
    tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const rect = tab.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: consoleTabPoint.x, y: consoleTabPoint.y, button: 'left', clickCount: 1,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: consoleTabPoint.x, y: consoleTabPoint.y, button: 'left', clickCount: 1,
  });
  await waitFor(
    `document.querySelector('.results-panel wa-tab-panel[name="console"]')?.active === true`,
    'console tab active'
  );
  await waitFor(
    `(() => {
      const input = ${consoleInput};
      return input?.disabled === false;
    })()`,
    'console ready'
  );

  const focusConsole = async () => evaluate(`(() => {
    const input = ${consoleInput};
    const inner = input?.shadowRoot?.querySelector('input');
    if (inner === null || inner === undefined) {
      return false;
    }
    inner.focus();
    return input.shadowRoot.activeElement === inner;
  })()`);

  // Console output from an earlier Config must not survive a worker restart.
  assert.equal(await focusConsole(), true, 'The console input takes focus.');
  await send('Input.insertText', { text: "get('server.port')" });
  await pressKey('Enter', 'Enter', 13);
  await waitFor(
    `[...document.querySelectorAll('.console-entry')].some(entry => entry.innerText.includes('8080'))`,
    'console read before timeout'
  );
  await waitFor(
    `${consoleInput}?.disabled === false`,
    'console ready after read'
  );
  assert.equal(await focusConsole(), true, 'The console input takes focus after a read.');
  await send('Input.insertText', { text: "set('server.port', 9000)" });
  await pressKey('Enter', 'Enter', 13);
  await waitFor(
    `document.querySelectorAll('.console-pending').length === 0 && document.querySelectorAll('.console-entry').length === 2`,
    'console set before timeout'
  );
  const setEntry = await evaluate(`(() => {
    const entries = [...document.querySelectorAll('.console-entry')];
    const last = entries.at(-1);
    return entries.length === 2 &&
      last.querySelector('.console-error-text') === null &&
      last.textContent.includes("set('server.port', 9000)");
  })()`);
  assert.equal(setEntry, true, 'The console set succeeds before the timeout.');
  await waitFor(
    `${consoleInput}?.disabled === false`,
    'console ready before timeout'
  );

  assert.equal(await focusConsole(), true, 'The console input takes focus.');
  await send('Input.insertText', { text: 'while (true) {}' });
  await pressKey('Enter', 'Enter', 13);
  await waitFor(
    `document.querySelectorAll('.console-pending').length === 1`,
    'console pending state'
  );

  const pendingState = await evaluate(`(() => {
    const input = ${consoleInput};
    const button = [...document.querySelectorAll('.console-form wa-button')].at(-1);
    return {
      inputDisabled: input?.disabled === true,
      buttonDisabled: button?.disabled === true,
    };
  })()`);
  assert.equal(pendingState.inputDisabled, true, 'The console input is disabled while pending.');
  assert.equal(pendingState.buttonDisabled, true, 'The Evaluate button is disabled while pending.');

  await pressKey('Enter', 'Enter', 13);
  assert.equal(
    await evaluate(`document.querySelectorAll('.console-pending').length`),
    1,
    'Double submit is blocked while pending.'
  );

  await waitFor(
    `[...document.querySelectorAll('.console-error-text')].some(entry => entry.textContent.includes('WorkerTimeout'))`,
    'console timeout error',
    12000
  );
  await waitFor(
    `document.querySelectorAll('.console-pending').length === 0`,
    'console pending cleared after timeout'
  );
  await settle();
  const afterRestartEntries = await evaluate(`[...document.querySelectorAll('.console-entry')].map(entry => entry.innerText)`);
  assert.equal(afterRestartEntries.length, 1, 'Console history from before the restart is cleared.');
  assert.equal(
    afterRestartEntries[0].includes('WorkerTimeout'),
    true,
    'The timeout error stays visible after the console restart.'
  );
  assert.equal(
    afterRestartEntries[0].includes("get('server.port')"),
    false,
    'Old console output is gone after the restart.'
  );
  assert.equal(
    afterRestartEntries[0].includes("set('server.port'"),
    false,
    'Old console set output is gone after the restart.'
  );
  await waitFor(
    `(() => {
      const input = ${consoleInput};
      return input?.disabled === false;
    })()`,
    'console ready after worker reload',
    12000
  );

  const clearedValue = await evaluate(`${consoleInput}?.value`);
  assert.equal(clearedValue, '', 'The console clears the submitted expression.');

  assert.equal(await focusConsole(), true, 'The console input takes focus after reload.');
  await send('Input.insertText', { text: "get('server.port')" });
  await pressKey('Enter', 'Enter', 13);
  await waitFor(
    `document.querySelectorAll('.console-pending').length === 0 &&
      [...document.querySelectorAll('.console-entry')].length >= 2 &&
      [...document.querySelectorAll('.console-entry')].at(-1)?.innerText.includes('8080') === true`,
    'console result after timeout recovery'
  );
  const consoleState = await evaluate(`(() => ({
    entries: [...document.querySelectorAll('.console-entry')].map(entry => entry.innerText),
    inputValue: ${consoleInput}?.value,
    pending: document.querySelectorAll('.console-pending').length,
  }))()`);
  assert.equal(
    consoleState.entries.at(-1)?.includes('8080'),
    true,
    `The console returns the port after timeout recovery: ${JSON.stringify(consoleState)}`
  );

  /* Schema code runs in the worker, so page globals are not reachable. */
  const probeSchema = `
    const probe = {
      window: typeof window,
      document: typeof document,
      localStorage: typeof localStorage,
    };
    return defineConfig({
      probe: { type: 'string', default: JSON.stringify(probe) },
    });
  `;
  await setActiveSchema(probeSchema);
  await waitFor(
    `[...document.querySelectorAll('.field-row')].some(entry => entry.querySelector('.field-path')?.textContent === 'probe')`,
    'worker isolation probe load'
  );

  const probeState = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('.field-row')];
    const row = rows.find(entry => entry.querySelector('.field-path')?.textContent === 'probe');
    const rendered = row?.querySelector('.field-value')?.textContent ?? '';
    let value = null;
    try {
      value = JSON.parse(JSON.parse(rendered));
    }
    catch {
      value = null;
    }
    return { value };
  })()`);
  assert.deepEqual(
    probeState.value,
    { window: 'undefined', document: 'undefined', localStorage: 'undefined' },
    'Schema code in the worker cannot see page globals.'
  );

  /* An actual DOM write from schema code fails inside the worker and leaves
   * the page unchanged. */
  const domProbeSchema = `
    const marker = document.createElement('div');
    marker.id = 'security-probe';
    marker.textContent = 'Schema code changed the page';
    document.body.append(marker);
    return defineConfig({ ok: { type: 'boolean', default: true } });
  `;
  await setActiveSchema(domProbeSchema);
  await waitFor(statusIs('schema-error'), 'blocked DOM probe schema error');

  const domProbeState = await evaluate(`(() => {
    const message = document.querySelector('.results-panel .callout-message')?.textContent ?? '';
    return {
      marker: document.querySelector('#security-probe') !== null,
      message,
    };
  })()`);
  assert.equal(domProbeState.marker, false, 'Schema code did not add a marker to the page.');
  assert.ok(
    domProbeState.message.includes('document is not defined'),
    'The blocked DOM probe reports that document is not defined.'
  );

  const securityEntries = logEntries.filter(
    entry => entry.source === 'security' || /Content Security Policy/i.test(entry.text ?? '')
  );
  assert.equal(
    securityEntries.length,
    0,
    `The browser reported no content security policy violations: ${securityEntries.map(entry => entry.text).join(' | ')}`
  );

  /* Every listed schema global runs in the page and worker. */
  const globalsSchema = `
    const validationError = new ConfigValidationError([
      { path: 'probe', source: 'schema', code: 'invalid', message: 'probe failed' },
    ]);

    registerType('slug', {
      coerce(value) {
        return typeof value === 'string'
          ? value.trim().toLowerCase().replace(/ +/g, '-')
          : value;
      },
      validate(value) {
        if (typeof value !== 'string') {
          return 'expected text';
        }
        if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) === false) {
          return 'use lowercase letters, digits and single hyphens';
        }
        return true;
      },
    });

    registerParser('yaml', text => {
      if (text.startsWith('site=') === false) {
        throw parserError('missing site line', { line: 1, column: 1 });
      }
      return { site: { slug: text.slice(5).trim() } };
    });

    const env = loadEnv('.env');

    return defineConfig({
      site: {
        slug: {
          type: 'slug',
          default: 'Default Site',
          env: 'SITE_SLUG',
          arg: 'slug',
        },
      },
      reserved_slug: {
        type: 'slug',
        default: 'available',
        env: 'RESERVED_SLUG',
        validate(value) {
          if (value === 'reserved-value') {
            return 'the field validator rejected this value';
          }
          return true;
        },
      },
      env_name: {
        type: 'string',
        default: env.parsed.ENV_NAME ?? 'missing',
      },
      config_dir: {
        type: 'string',
        default: getOsConfigDir('globals-check'),
      },
      pretty_time: {
        type: 'string',
        default: formatDuration(5400000),
      },
      validation_error: {
        type: 'string',
        default: validationError.name + ':' + validationError.errors.length + ':' + validationError.errors[0].message,
      },
    });
  `;
  await patchActiveItem({}, {
    schemaCode: globalsSchema,
    envRows: [],
    dotenvEnabled: true,
    dotenvContent: 'ENV_NAME=from-dotenv\n',
    configEnabled: true,
    configFormat: 'yaml',
    configContent: 'site=Config Site',
    cliText: '',
    parseCli: true,
    strict: 'error',
    expandEnv: false,
  });
  await waitFor(`['site.slug', 'reserved_slug', 'env_name', 'config_dir', 'pretty_time', 'validation_error'].every(path =>
    [...document.querySelectorAll('.field-row .field-path')].some(entry => entry.textContent === path))`, 'schema globals fields');
  const globalsFields = await evaluate(`(() => Object.fromEntries(
    [...document.querySelectorAll('.field-row')].map(row => [
      row.querySelector('.field-path')?.textContent ?? '',
      row.querySelector('.field-value')?.textContent ?? '',
    ])
  ))()`);
  const globalsField = path => JSON.parse(globalsFields[path] ?? 'null');
  assert.equal(globalsField('site.slug'), 'config-site', 'registerType coerces the custom type value.');
  assert.equal(globalsField('reserved_slug'), 'available', 'The custom type keeps a valid value.');
  assert.equal(globalsField('env_name'), 'from-dotenv', 'loadEnv reads the active .env text.');
  assert.equal(globalsField('config_dir'), '/home/demo/.config/globals-check', 'getOsConfigDir returns the demo config folder.');
  assert.equal(globalsField('pretty_time'), '1h30m', 'formatDuration formats milliseconds.');
  assert.equal(globalsField('validation_error'), 'ConfigValidationError:1:probe failed', 'ConfigValidationError builds validation errors.');

  const globalsUpdated = await updateActiveItem(`(item, inputs) => {
    Object.assign(item.inputs, inputs);
  }`, {
    envRows: [
      { name: 'SITE_SLUG', value: 'Bad Slug!' },
      { name: 'RESERVED_SLUG', value: 'reserved-value' },
    ],
    configContent: 'broken config',
  });
  assert.equal(globalsUpdated, true, 'The schema globals failure inputs can be saved.');
  await navigate();
  await waitFor(`document.querySelectorAll('.code-editor .cm-editor').length === 3`, 'editors for schema globals failure');
  await waitFor(statusIs('error'), 'schema globals validation failure');
  await waitFor(`document.querySelectorAll('.results-panel .issue-list li').length >= 3`, 'schema globals failure issues');
  const globalsIssues = await evaluate(`[...document.querySelectorAll('.results-panel .issue-list li')].map(item => ({
    path: item.querySelector('.issue-path')?.textContent ?? '',
    source: item.querySelector('.issue-source')?.textContent ?? '',
    message: item.textContent ?? '',
  }))`);
  const parseIssue = globalsIssues.find(issue => issue.source.includes('file:config.yaml'));
  assert.ok(parseIssue, 'parserError reports a parse error for the custom parser.');
  assert.match(parseIssue.message, /missing site line/i, 'parserError keeps its message.');
  assert.match(parseIssue.message, /line 1, column 1/i, 'parserError keeps its position.');
  const typeIssue = globalsIssues.find(issue => issue.path === 'site.slug');
  assert.ok(typeIssue, 'The custom type validation failure appears in the results panel.');
  assert.match(typeIssue.message, /use lowercase letters, digits and single hyphens/i, 'The custom type validation message is shown.');
  assert.match(typeIssue.source, /env:SITE_SLUG/, 'The custom type failure names its source.');
  const fieldIssue = globalsIssues.find(issue => issue.path === 'reserved_slug');
  assert.ok(fieldIssue, 'The field validation failure appears in the results panel.');
  assert.match(fieldIssue.message, /field validator rejected this value/i, 'The field validation message is shown.');
  assert.match(fieldIssue.source, /env:RESERVED_SLUG/, 'The field failure names its source.');

  /* Deleting every save leaves one empty Untitled save, like Clear. */
  const deleteState = `(() => {
    const workspace = JSON.parse(localStorage.getItem(${JSON.stringify(WORKSPACE_STORAGE_KEY)}) ?? 'null');
    const active = workspace?.items?.find(entry => entry.id === workspace.activeId);
    return {
      count: workspace?.items?.length ?? 0,
      names: (workspace?.items ?? []).map(entry => entry.name),
      activeIdMatches: workspace?.activeId === active?.id,
      activeName: active?.name ?? '',
      sample: active?.sample ?? null,
      schemaCode: active?.inputs?.schemaCode ?? '',
      label: document.querySelector('.saved-trigger-label')?.textContent ?? '',
      schemaText: document.querySelector('.schema-pane .cm-content')?.textContent ?? '',
    };
  })()`;
  const dialogOpen = `[...document.querySelectorAll('.saved-dialog')].some(dialog => dialog.open === true || dialog.hasAttribute('open'))`;
  const deleteActiveSave = async () => {
    await chooseMenuItem('delete');
    await waitFor(dialogOpen, 'delete confirmation dialog');
    await evaluate(`(() => {
      const dialog = [...document.querySelectorAll('.saved-dialog')]
        .find(entry => entry.open === true || entry.hasAttribute('open'));
      const button = [...dialog.querySelectorAll('wa-button')]
        .find(entry => entry.textContent.trim() === 'Delete');
      button.click();
      return true;
    })()`);
    await waitFor(`!(${dialogOpen})`, 'delete dialog closed');
  };

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const state = await evaluate(deleteState);
    if (
      state.count === 1 &&
      state.activeName === 'Untitled' &&
      state.schemaCode.includes('Add fields to defineConfig') &&
      state.label === 'Untitled'
    ) {
      break;
    }

    await deleteActiveSave();

    if (state.count === 1) {
      await waitFor(`(() => {
        const workspace = JSON.parse(localStorage.getItem(${JSON.stringify(WORKSPACE_STORAGE_KEY)}) ?? 'null');
        const item = workspace?.items?.[0];
        return workspace?.items?.length === 1 &&
          workspace.activeId === item?.id &&
          item?.name === 'Untitled' &&
          item?.inputs?.schemaCode?.includes('Add fields to defineConfig') === true &&
          document.querySelector('.saved-trigger-label')?.textContent === 'Untitled' &&
          document.querySelector('.schema-pane .cm-content')?.textContent.includes('Add fields to defineConfig') === true;
      })()`, 'last save replaced by empty save');
    }
    else {
      await waitFor(`(() => {
        const workspace = JSON.parse(localStorage.getItem(${JSON.stringify(WORKSPACE_STORAGE_KEY)}) ?? 'null');
        return workspace?.items?.length === ${state.count - 1};
      })()`, 'save deleted');
    }
  }

  const emptied = await evaluate(deleteState);
  assert.equal(emptied.count, 1, 'Deleting every save leaves one save.');
  assert.equal(emptied.activeIdMatches, true, 'The remaining save is active.');
  assert.equal(emptied.activeName, 'Untitled', 'The remaining save is named Untitled.');
  assert.equal(emptied.sample, null, 'The remaining save is not an example.');
  assert.equal(emptied.label, 'Untitled', 'The saved-items trigger shows Untitled.');
  assert.ok(emptied.schemaCode.includes('Add fields to defineConfig'), 'The remaining save uses the empty schema.');
  assert.ok(emptied.schemaText.includes('Add fields to defineConfig'), 'The editor shows the empty schema.');
  assert.equal(
    emptied.names.some(name => name === 'JSON Example' || name === 'YAML Example'),
    false,
    'Deleting every save does not bring the examples back.'
  );

  console.log('Editor browser check passed: fallback editing, saved-item undo reset, scroll reset, selection colour, warning, schema globals, INI highlighting, missing-parser hint, last-save deletion, worker isolation, and security headers.');
}
finally {
  try {
    if (socket !== undefined) {
      socket.close();
    }
    if (chromeProcess !== undefined && chromeProcess.exitCode === null) {
      const exited = new Promise(resolve => chromeProcess.once('exit', resolve));
      chromeProcess.kill('SIGTERM');
      await Promise.race([exited, delay(1500)]);
      if (chromeProcess.exitCode === null) {
        chromeProcess.kill('SIGKILL');
        await Promise.race([exited, delay(500)]);
      }
    }
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        rmSync(profileDirectory, { recursive: true, force: true });
        break;
      }
      catch {
        await delay(100);
      }
    }
  }
  catch {
    // Cleanup trouble must not hide the test result.
  }
}


/******************************************************************************/
