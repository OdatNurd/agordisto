/******************************************************************************/


let enginePromise = null;
let config = null;
let warnings = [];
let requestQueue = Promise.resolve();


/******************************************************************************/


/* Import the engine bundle on first use and keep it for later requests. */
function loadEngine() {
  if (enginePromise === null) {
    // Cache the promise, but clear it after failure so a retry can work.
    enginePromise = import('./engine.js').catch(error => {
      enginePromise = null;
      throw error;
    });
  }

  return enginePromise;
}


/******************************************************************************/


/* Return the message of an error value, or its string form. */
function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}


/******************************************************************************/


/* Send one message to the page, replacing an unserializable result with a plain
 * error reply so the page does not wait for a reply that cannot arrive. */
function reply(message) {
  // Try the normal postMessage first; only bad payloads need a fallback.
  try {
    globalThis.postMessage(message);
    return;
  }
  catch {
    // Fall through to a plain error message below.
  }

  // Match the console result shape so the client can resolve its request.
  if (message.kind === 'console') {
    globalThis.postMessage({
      type: 'result',
      kind: 'console',
      id: message.id,
      revision: message.revision,
      ok: false,
      display: '',
      error: {
        name: 'WorkerError',
        message: 'The console result could not be sent back from the worker.',
      },
    });
    return;
  }

  // Evaluate requests use the schemaError/result shape.
  globalThis.postMessage({
    type: 'result',
    kind: 'evaluate',
    id: message.id,
    revision: message.revision,
    schemaError: {
      name: 'WorkerError',
      message: 'The load result could not be sent back from the worker.',
    },
    result: null,
  });
}


/******************************************************************************/


/* Evaluate the active schema and inputs in the worker, keeping the loaded
 * Config in the worker only. */
async function evaluateInputs(request) {
  // Load the engine bundle lazily; a failed import becomes a schema error.
  let engine;

  try {
    engine = await loadEngine();
  }
  catch (error) {
    // Clear the old Config so the console cannot use stale state.
    config = null;
    warnings = [];
    reply({
      type: 'result',
      kind: 'evaluate',
      id: request.id,
      revision: request.revision,
      schemaError: {
        name: 'LoadError',
        message: `Could not load the library bundle: ${errorText(error)}`,
      },
      result: null,
    });
    return;
  }

  // Normalize missing inputs so destructuring below is safe.
  const inputs = request.inputs !== null && typeof request.inputs === 'object'
    ? request.inputs
    : {};

  // Keep the schema source separate from the options loadInputs() takes.
  const { schemaCode: code, ...loadOptions } = inputs;

  // Build the virtual files and environment schema code will see. The page
  // resolves Auto before sending the request, so the platform is concrete.
  const { virtualFiles } = engine.virtualFilesFor(loadOptions);
  const env = engine.rowsToEnv(loadOptions.envRows);

  // Evaluate the schema before making its Config active.
  let nextConfig;
  try {
    nextConfig = engine.evaluateSchema(code, {
      files: virtualFiles,
      platform: loadOptions.platform,
      env,
    });
  }
  catch (error) {
    // A bad schema replaces the active Config with nothing.
    config = null;
    warnings = [];
    reply({
      type: 'result',
      kind: 'evaluate',
      id: request.id,
      revision: request.revision,
      schemaError: {
        name: error?.name ?? 'SchemaError',
        message: errorText(error),
      },
      result: null,
    });
    return;
  }

  // Keep the new Config even when load() reports validation errors.
  config = nextConfig;

  try {
    // Run the load and keep warnings for later console snapshots.
    const result = engine.loadInputs({ config, ...loadOptions });
    warnings = [...(result.warnings ?? [])];
    reply({
      type: 'result',
      kind: 'evaluate',
      id: request.id,
      revision: request.revision,
      schemaError: null,
      result,
    });
  }
  catch (error) {
    // A thrown load error becomes an empty failed result for the UI.
    warnings = [];
    reply({
      type: 'result',
      kind: 'evaluate',
      id: request.id,
      revision: request.revision,
      schemaError: null,
      result: {
        ok: false,
        error: {
          name: error?.name ?? 'Error',
          message: errorText(error),
          errors: [],
        },
        warnings: [],
        fields: [],
        dump: null,
        describe: [],
        defaults: [],
        sampleConfig: null,
        parsers: engine.schemaParsers(nextConfig),
      },
    });
  }
}


/******************************************************************************/


/* Evaluate one console expression against the active Config and return the
 * display value and an updated snapshot when it changed the Config. */
async function evaluateConsole(request) {
  // The console needs an active Config before evaluating anything.
  if (config === null) {
    reply({
      type: 'result',
      kind: 'console',
      id: request.id,
      revision: request.revision,
      ok: false,
      display: '',
      error: {
        name: 'SchemaError',
        message: 'No Config is loaded. Fix the schema first.',
      },
    });

    return;
  }

  // Load the engine bundle on demand and report import failures.
  let engine;
  try {
    engine = await loadEngine();
  }
  catch (error) {
    reply({
      type: 'result',
      kind: 'console',
      id: request.id,
      revision: request.revision,
      ok: false,
      display: '',
      error: {
        name: 'LoadError',
        message: `Could not load the library bundle: ${errorText(error)}`,
      },
    });

    return;
  }

  try {
    // Evaluate against the active Config and send a snapshot on success.
    const expression = typeof request.expression === 'string' ? request.expression : '';
    const evaluated = engine.evaluateExpression(expression, config);

    if (evaluated.ok === true) {
      const snapshot = engine.snapshotConfig(config, warnings);
      reply({
        type: 'result',
        kind: 'console',
        id: request.id,
        revision: request.revision,
        ok: true,
        display: evaluated.display,
        error: null,
        result: snapshot,
      });

      return;
    }

    reply({
      type: 'result',
      kind: 'console',
      id: request.id,
      revision: request.revision,
      ok: false,
      display: '',
      error: evaluated.error,
    });
  }
  catch (error) {
    // Report unexpected failures instead of leaving the request pending.
    reply({
      type: 'result',
      kind: 'console',
      id: request.id,
      revision: request.revision,
      ok: false,
      display: '',
      error: {
        name: error?.name ?? 'Error',
        message: errorText(error),
      },
    });
  }
}


/******************************************************************************/


/* Handle one request in arrival order. */
async function handleRequest(request) {
  // Ignore malformed messages, then handle only known request types.
  if (request === null || typeof request !== 'object') {
    return;
  }

  if (request.type === 'evaluate') {
    await evaluateInputs(request);
    return;
  }

  if (request.type === 'console') {
    await evaluateConsole(request);
  }
}


/******************************************************************************/


globalThis.addEventListener('message', event => {
  // Chain requests onto the queue so async handlers finish in arrival order.
  requestQueue = requestQueue.then(() => handleRequest(event.data));
});


/******************************************************************************/


// Tell the page that the worker is loaded, before the lazy engine bundle loads.
globalThis.postMessage({ type: 'ready' });


/******************************************************************************/
