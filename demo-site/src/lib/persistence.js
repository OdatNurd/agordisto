import { DEFAULT_LOAD_INPUTS, FORMATS } from './config-formats.js';
import {
  DEFAULT_CLI_TEXT,
  DEFAULT_CONFIG_TEXT,
  DEFAULT_DOTENV,
  DEFAULT_ENV_ROWS,
  DEFAULT_SCHEMA_CODE,
  EMPTY_SCHEMA_CODE,
  SAMPLES,
} from './examples.js';

// The storage key that is used to hold the workspace state.
export const WORKSPACE_STORAGE_KEY = 'agordisto.demo.v1';
export const MAX_ITEM_NAME = 80;

// The version of workspace info; so that we can tweak crap later without
// breaking stuff.
const WORKSPACE_VERSION = 1;
const STRICT_MODES = ['error', 'warn', 'ignore'];


/******************************************************************************/


/* Return a fresh copy of the starting JSON example inputs. */
export function defaultInputs() {
  return {
    schemaCode: DEFAULT_SCHEMA_CODE,
    envRows: DEFAULT_ENV_ROWS.map(row => ({ ...row })),
    dotenvEnabled: DEFAULT_LOAD_INPUTS.dotenvEnabled,
    dotenvContent: DEFAULT_DOTENV,
    configEnabled: DEFAULT_LOAD_INPUTS.configEnabled,
    configFormat: DEFAULT_LOAD_INPUTS.configFormat,
    configContent: DEFAULT_CONFIG_TEXT,
    cliText: DEFAULT_CLI_TEXT,
    parseCli: DEFAULT_LOAD_INPUTS.parseCli,
    strict: DEFAULT_LOAD_INPUTS.strict,
    expandEnv: DEFAULT_LOAD_INPUTS.expandEnv,
  };
}


/******************************************************************************/


/* Return the inputs for a baked-in sample of the given kind. The sample's own
 * input changes sit over the default inputs, and the result is restored so
 * every field is valid and copied. */
export function sampleInputs(kind = 'json') {
  const sample = SAMPLES[sampleKind(kind)];

  return restoreInputs({ ...defaultInputs(), ...sample.inputs });
}


/******************************************************************************/


/* Return inputs for a cleared workspace: empty files, no environment rows and
 * the empty schema. */
export function emptyInputs() {
  return {
    ...defaultInputs(),
    schemaCode: EMPTY_SCHEMA_CODE,
    envRows: [],
    dotenvEnabled: false,
    dotenvContent: '',
    configEnabled: false,
    configContent: '',
    cliText: '',
    expandEnv: false,
  };
}


/******************************************************************************/


/* Return the string value when it has the right type, and the fallback
 * otherwise. */
const stringOr = (value, fallback) => (typeof value === 'string' ? value : fallback);

/* Return the boolean value when it has the right type, and the fallback
 * otherwise. */
const booleanOr = (value, fallback) => (typeof value === 'boolean' ? value : fallback);


/******************************************************************************/


/* The starter schema used to open with this browser-only comment. Remove it
 * from saved items so they match the current example.
 *
 * Nobody actually saw this version besides me, but this reminds us how to work
 * this magic later, as needed. */
const LEGACY_SCHEMA_COMMENT = /^\/\/ This code runs in your browser\. Return a Config from defineConfig\(\)\.\r?\n(?=return defineConfig\()/;


/******************************************************************************/


/* Validate saved inputs field by field and fill in the defaults for anything
 * missing or invalid. */
export function restoreInputs(saved) {
  const defaults = defaultInputs();

  if (saved === null || typeof saved !== 'object' || Array.isArray(saved) === true) {
    return defaults;
  }

  const envRows = Array.isArray(saved.envRows) === true
    ? saved.envRows
      .filter(row => row !== null && typeof row === 'object' && Array.isArray(row) === false)
      .map(row => ({
        name: stringOr(row.name, ''),
        value: stringOr(row.value, ''),
      }))
    : defaults.envRows;

  return {
    schemaCode: stringOr(saved.schemaCode, defaults.schemaCode).replace(LEGACY_SCHEMA_COMMENT, ''),
    envRows,
    dotenvEnabled: booleanOr(saved.dotenvEnabled, defaults.dotenvEnabled),
    dotenvContent: stringOr(saved.dotenvContent, defaults.dotenvContent),
    configEnabled: booleanOr(saved.configEnabled, defaults.configEnabled),
    configFormat: typeof saved.configFormat === 'string' && Object.hasOwn(FORMATS, saved.configFormat) === true
      ? saved.configFormat
      : defaults.configFormat,
    configContent: stringOr(saved.configContent, defaults.configContent),
    cliText: stringOr(saved.cliText, defaults.cliText),
    parseCli: booleanOr(saved.parseCli, defaults.parseCli),
    strict: STRICT_MODES.includes(saved.strict) === true ? saved.strict : defaults.strict,
    expandEnv: booleanOr(saved.expandEnv, defaults.expandEnv),
  };
}


/******************************************************************************/


/* Trim a saved item name to the length limit, and use the fallback when it is
 * empty. */
function normalizeItemName(value, fallback = '') {
  if (typeof value !== 'string') {
    return fallback;
  }

  const trimmed = value.trim().slice(0, MAX_ITEM_NAME).trim();
  return trimmed === '' ? fallback : trimmed;
}


/******************************************************************************/


/* Create a unique item id from the current time and a random suffix. */
function newItemId(now) {
  return `s_${Math.max(0, Math.trunc(now)).toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}


/******************************************************************************/


/* Return the sample kind when it is a known sample name, and null otherwise. */
function sampleKindOr(value) {
  return typeof value === 'string' && Object.hasOwn(SAMPLES, value) === true ? value : null;
}


/******************************************************************************/


/* Return the sample kind, falling back to json. */
export function sampleKind(kind) {
  return sampleKindOr(kind) ?? 'json';
}


/******************************************************************************/


/* Infer the sample kind for old saves that stored only the built-in sample
 * name. */
function sampleKindFromName(name) {
  for (const [kind, sample] of Object.entries(SAMPLES)) {
    if (sample.name === name) {
      return kind;
    }
  }

  return null;
}


/******************************************************************************/


/* Create a saved item with a checked name, inputs and timestamps. */
export function createItem(name, inputs, sample = null) {
  const now = Date.now();

  return {
    id: newItemId(now),
    name: normalizeItemName(name, 'Untitled'),
    sample: sampleKindOr(sample),
    createdAt: now,
    updatedAt: now,
    inputs: restoreInputs(inputs),
  };
}


/******************************************************************************/


/* Create the starting workspace with the JSON and YAML examples. */
export function createWorkspace() {
  const json = createItem(SAMPLES.json.name, sampleInputs('json'), 'json');
  const yaml = createItem(SAMPLES.yaml.name, sampleInputs('yaml'), 'yaml');

  return {
    version: WORKSPACE_VERSION,
    activeId: json.id,
    items: [json, yaml],
  };
}


/******************************************************************************/


/* Create a cleared workspace with one empty save. */
export function emptyWorkspace() {
  const item = createItem(untitledName([]), emptyInputs());

  return {
    version: WORKSPACE_VERSION,
    activeId: item.id,
    items: [item],
  };
}


/******************************************************************************/


/* Validate one saved item and return it, or null when it cannot be used. */
function restoreItem(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw) === true) {
    return null;
  }

  if (typeof raw.id !== 'string' || raw.id === '') {
    return null;
  }

  const name = normalizeItemName(raw.name, 'Untitled');
  const sample = Object.hasOwn(raw, 'sample') === true
    ? sampleKindOr(raw.sample)
    : sampleKindFromName(name);
  const created = Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now();

  return {
    id: raw.id,
    name,
    sample,
    createdAt: created,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : created,
    inputs: restoreInputs(raw.inputs),
  };
}


/******************************************************************************/


/* Validate a saved workspace, drop bad items and keep only the first copy of a
 * duplicate id. */
export function restoreWorkspace(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw) === true ||
      raw.version !== WORKSPACE_VERSION || Array.isArray(raw.items) === false) {
    return createWorkspace();
  }

  const items = [];
  const seen = new Set();

  for (const candidate of raw.items) {
    const item = restoreItem(candidate);

    if (item !== null && seen.has(item.id) === false) {
      seen.add(item.id);
      items.push(item);
    }
  }

  if (items.length === 0) {
    return raw.items.length === 0 ? emptyWorkspace() : createWorkspace();
  }

  const activeId = typeof raw.activeId === 'string' && seen.has(raw.activeId) === true
    ? raw.activeId
    : items[0].id;

  return {
    version: WORKSPACE_VERSION,
    activeId,
    items,
  };
}


/******************************************************************************/


/* Return a name that is not used by another item, adding a numeric suffix when
 * needed. */
function uniqueName(base, items, ignoreId = null) {
  const names = new Set(
    items
      .filter(item => ignoreId === null || item.id !== ignoreId)
      .map(item => item.name)
  );
  const clean = normalizeItemName(base, 'Untitled');

  if (names.has(clean) === false) {
    return clean;
  }

  let index = 2;
  for (;;) {
    const suffix = ` ${index}`;
    const candidate = `${clean.slice(0, MAX_ITEM_NAME - suffix.length).trim()}${suffix}`;

    if (names.has(candidate) === false) {
      return candidate;
    }

    index += 1;
  }
}


/******************************************************************************/


/* Return a unique copy name for an item. */
export function copyName(baseName, items = []) {
  const base = normalizeItemName(baseName, 'Untitled');

  return uniqueName(`${base.slice(0, MAX_ITEM_NAME - 5).trim()} copy`, items);
}


/******************************************************************************/


/* Return a unique name for a new untitled item. */
export function untitledName(items = []) {
  return uniqueName('Untitled', items);
}


/******************************************************************************/


/* Make the built-in example save active and restore its sample inputs. This
 * will create the save when it is missing. Returns the save, its inputs, and
 * whether a new save was made. */
export function activateExample(workspace, kind) {
  const nextKind = sampleKind(kind);
  const inputs = sampleInputs(nextKind);
  const existing = workspace.items.find(item => item.sample === nextKind);

  if (existing !== undefined) {
    existing.inputs = inputs;
    existing.updatedAt = Date.now();
    workspace.activeId = existing.id;

    return { item: existing, inputs, created: false };
  }

  const item = createItem(uniqueName(SAMPLES[nextKind].name, workspace.items), inputs, nextKind);
  workspace.items.push(item);
  workspace.activeId = item.id;

  return { item, inputs, created: true };
}


/******************************************************************************/


/* Return a unique replacement name, or an empty string when the name is
 * empty. */
export function renameName(value, items = [], currentId = '') {
  const wanted = normalizeItemName(value, '');

  if (wanted === '') {
    return '';
  }

  return uniqueName(wanted, items, currentId === '' ? null : currentId);
}


/******************************************************************************/


/* Return the supplied storage object or the browser localStorage, and null when
 * storage is blocked. */
function getStorage(storage) {
  if (storage !== undefined) {
    return storage;
  }

  try {
    return globalThis.localStorage ?? null;
  }
  catch {
    return null;
  }
}


/******************************************************************************/


/* Read and validate the saved workspace, falling back to the examples when
 * storage is empty, blocked or broken. */
export function readWorkspace(storage) {
  const store = getStorage(storage);
  if (store === null) {
    return createWorkspace();
  }

  try {
    const text = store.getItem(WORKSPACE_STORAGE_KEY);
    return typeof text === 'string' ? restoreWorkspace(JSON.parse(text)) : createWorkspace();
  }
  catch {
    return createWorkspace();
  }
}


/******************************************************************************/


/* Save a clean copy of the workspace and report whether the write succeeded. */
export function writeWorkspace(workspace, storage) {
  const store = getStorage(storage);
  if (store === null) {
    return false;
  }

  try {
    const plain = restoreWorkspace(workspace);
    store.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(plain));
    return true;
  }
  catch {
    // Storage can be full or disabled; the session still works.
    return false;
  }
}


/******************************************************************************/
