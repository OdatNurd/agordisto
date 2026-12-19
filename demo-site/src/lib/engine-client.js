/******************************************************************************/


export const WORKER_TIMEOUT_MS = 5000;


/******************************************************************************/


/* Create the module worker from the fixed relative script name. */
function defaultCreateWorker() {
  return new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' });
}


/******************************************************************************/


/* Return an Error for a caught value. */
function toError(value, fallback) {
  if (value instanceof Error) {
    return value;
  }

  // An empty caught value uses the caller's fallback message.
  const text = value === null || value === undefined ? '' : String(value);
  return new Error(text === '' ? fallback : text);
}


/******************************************************************************/


/* Build the result shape for a failed request. */
function requestFailure(kind, name, message, revision, extra = {}) {
  // Console and schema requests use different failure shapes in the UI.
  if (kind === 'console') {
    return {
      ok: false,
      display: '',
      error: { name, message },
      revision,
      ...extra,
    };
  }

  return {
    schemaError: { name, message },
    result: null,
    revision,
    ...extra,
  };
}


/******************************************************************************/


/* Create the engine worker client. Options exist so tests can inject a fake
 * worker and short timeouts. */
export function createEngineClient(options = {}) {
  const {
    createWorker = defaultCreateWorker,
    timeoutMs = WORKER_TIMEOUT_MS,
    onWorkerReady = () => {},
    onWorkerError = () => {},
    onRestart = () => {},
    onReload = () => {},
  } = options;

  let worker = null;
  let state = 'idle';
  let generation = 0;
  let readyPromise = null;
  let resolveReady = null;
  let rejectReady = null;
  let readyTimer = null;
  let nextId = 1;
  let currentRevision = 0;
  const pending = new Map();
  let activeLoad = null;
  let queuedReload = null;
  let disposed = false;

  // Stop the current worker and clear any handshake timer.
  function terminateWorker() {
    if (readyTimer !== null) {
      clearTimeout(readyTimer);
      readyTimer = null;
    }

    if (worker !== null) {
      try {
        worker.terminate();
      }
      catch {
        // A worker that already stopped cannot be terminated again.
      }

      worker = null;
    }
  }

  // Fail the worker start handshake and report the error.
  function failStart(error, gen) {
    if (gen !== generation || disposed === true) {
      return;
    }

    // Stop any starting worker and report the failure before rejecting.
    const failure = toError(error, 'The engine worker could not start.');
    terminateWorker();
    state = 'failed';
    queuedReload = null;
    onWorkerReady(false);
    onWorkerError(failure);

    // Capture and clear the handshake callbacks before rejecting.
    const reject = rejectReady;
    resolveReady = null;
    rejectReady = null;
    reject?.(failure);
  }

  // Build the failure message for one pending request after a crash.
  function crashMessage(entry, detail) {
    // Console and background reload requests have their own wording.
    if (entry.kind === 'console') {
      return `The engine worker stopped (${detail}). The worker was restarted.`;
    }

    if (entry.background === true) {
      return `The engine worker stopped while reloading the active inputs (${detail}).`;
    }

    return `The engine worker stopped while evaluating the schema (${detail}).`;
  }

  // Stop the worker, fail pending requests, and spawn a fresh worker. Only a
  // restart with reload set reloads the last loaded inputs, and only when no
  // schema request was pending.
  function restartWorker({
    reason,
    reload = false,
    message = '',
    detail = null,
    crashed = false,
    timedOut = false,
  }) {
    if (disposed === true) {
      return;
    }

    terminateWorker();
    state = 'crashed';

    // Snapshot pending requests before clearing the map.
    const entries = [...pending.values()];
    pending.clear();

    let hasEvaluate = false;
    for (const entry of entries) {
      clearTimeout(entry.timer);
      if (entry.kind === 'evaluate') {
        hasEvaluate = true;
      }
    }

    // Reload only if inputs are current and no evaluate request is pending.
    queuedReload = reload === true &&
      hasEvaluate === false &&
      activeLoad !== null &&
      activeLoad.revision === currentRevision
      ? { inputs: activeLoad.inputs, revision: activeLoad.revision }
      : null;

    onWorkerReady(false);
    onRestart({ reason, reload: queuedReload !== null });

    // Resolve each pending request with crash or timeout details.
    for (const entry of entries) {
      const text = crashed === true ? crashMessage(entry, detail) : message;
      const extra = crashed === true
        ? { crashed: true }
        : timedOut === true ? { timedOut: true } : {};

      entry.resolve(requestFailure(entry.kind, 'WorkerError', text, entry.revision, extra));
    }

    // Start a fresh worker after settling the old pending requests.
    spawnWorker();
  }

  // Reload the last loaded inputs in a fresh worker. A failed reload is
  // reported once and is not retried.
  async function runReload(job, gen) {
    // Replay the last loaded inputs as a background evaluate request.
    const outcome = await sendRequest(
      'evaluate',
      { inputs: job.inputs },
      job.revision,
      { background: true }
    );

    // Report the result only if it still belongs to the active revision.
    if (disposed === false && job.revision === currentRevision && outcome?.stale !== true) {
      onReload(outcome);
    }

    // Signal readiness again after the reload request settles.
    if (disposed === false && gen === generation && state === 'ready') {
      onWorkerReady(true);
    }
  }

  // Start a new worker and wait for its ready message before sending work.
  function spawnWorker() {
    if (disposed === true || state === 'starting' || state === 'ready') {
      return;
    }

    // Replace any old worker and create a fresh handshake for this generation.
    terminateWorker();
    generation += 1;
    const gen = generation;
    state = 'starting';
    readyPromise = new Promise((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });

    readyPromise.catch(() => {
      // The failure is reported through callbacks and ensureWorker().
    });

    let created;
    try {
      created = createWorker();
    }
    catch (error) {
      failStart(error, gen);
      return;
    }

    worker = created;

    readyTimer = setTimeout(() => {
      if (gen === generation && state === 'starting' && disposed === false) {
        failStart(new Error('The engine worker did not finish its ready handshake in time.'), gen);
      }
    }, timeoutMs);

    worker.addEventListener('message', event => {
      // Ignore messages from old generations and after disposal.
      if (gen !== generation || disposed === true) {
        return;
      }

      const message = event?.data;

      if (message?.type === 'ready') {
        // A ready message completes the handshake before the timeout fires.
        if (state !== 'starting') {
          return;
        }

        if (readyTimer !== null) {
          clearTimeout(readyTimer);
          readyTimer = null;
        }

        state = 'ready';
        const resolve = resolveReady;
        resolveReady = null;
        rejectReady = null;
        resolve?.(true);

        // Run a queued reload before reporting readiness to the app.
        if (queuedReload === null) {
          onWorkerReady(true);
        }
        else {
          const job = queuedReload;
          queuedReload = null;
          void runReload(job, gen);
        }

        return;
      }

      if (message?.type === 'result') {
        completeRequest(message);
      }
    });

    worker.addEventListener('error', event => {
      if (gen !== generation || disposed === true) {
        return;
      }

      // Turn worker errors into a restart for the current generation.
      const failure = toError(event?.message, 'The engine worker stopped.');
      handleWorkerFailure(failure, gen);
    });

    worker.addEventListener('messageerror', () => {
      if (gen !== generation || disposed === true) {
        return;
      }

      handleWorkerFailure(new Error('The engine worker sent a message that could not be read.'), gen);
    });
  }

  // Resolve one worker reply, dropping replies with an old revision or an
  // unknown request ID.
  function completeRequest(message) {
    // Ignore replies for requests that timed out or were dropped.
    const entry = pending.get(message.id);
    if (entry === undefined) {
      return;
    }

    // Replies for an older revision are stale and must not update the UI.
    if (message.revision !== entry.revision) {
      pending.delete(message.id);
      clearTimeout(entry.timer);
      entry.resolve({ stale: true, kind: entry.kind, revision: entry.revision });

      return;
    }

    pending.delete(message.id);
    clearTimeout(entry.timer);
    entry.resolve(message);
  }

  // Handle a worker error or a crash after the ready handshake.
  function handleWorkerFailure(error, gen) {
    if (gen !== generation || disposed === true) {
      return;
    }

    // A startup failure ends the handshake instead of restarting.
    if (state === 'starting') {
      failStart(error, gen);
      return;
    }

    if (state !== 'ready') {
      return;
    }

    // A ready worker crash restarts it and queues a reload of active inputs.
    restartWorker({
      reason: 'crash',
      reload: true,
      detail: toError(error, 'The engine worker stopped.').message,
      crashed: true,
    });
  }

  // Handle a request timeout by stopping the worker and starting a fresh one.
  function handleTimeout(id) {
    const entry = pending.get(id);
    if (entry === undefined) {
      return;
    }

    pending.delete(id);

    // Pick timeout wording and reload behavior by request kind.
    const isConsole = entry.kind === 'console';
    const isBackground = entry.background === true;
    const reason = isConsole ? 'console-timeout' : isBackground ? 'reload-timeout' : 'schema-timeout';
    const restartMessage = `The engine worker restarted after a ${isConsole ? 'console' : isBackground ? 'reload' : 'schema'} timeout.`;
    const failureMessage = isConsole
      ? 'The console expression took too long and was stopped. The engine worker was restarted.'
      : isBackground
        ? 'Reloading the active inputs took too long. The engine worker was restarted.'
        : 'The schema took too long to run and was stopped. Edit the schema to try again.';

    restartWorker({
      reason,
      reload: isConsole,
      message: restartMessage,
      timedOut: true,
    });

    entry.resolve(requestFailure(
      isConsole ? 'console' : 'evaluate',
      'WorkerTimeout',
      failureMessage,
      entry.revision,
      { timedOut: true }
    ));
  }

  // Wait for the current worker to finish its ready handshake, starting one if
  // needed.
  async function ensureWorker() {
    if (disposed === true) {
      throw new Error('The engine client is closed.');
    }

    // Start a worker if none is starting or ready.
    if (state !== 'starting' && state !== 'ready') {
      spawnWorker();
    }

    // Wait for an in-flight handshake before sending work.
    if (state !== 'ready' && readyPromise !== null) {
      await readyPromise;
    }

    // Fail if startup failed, the worker disposed, or it is not ready.
    if (state !== 'ready' || disposed === true) {
      throw new Error('The engine worker is not ready.');
    }
  }

  // Send one request after the ready handshake and resolve with its reply.
  async function sendRequest(kind, payload, revision, { background = false } = {}) {
    // Start or wait for a worker and turn startup failures into errors.
    try {
      await ensureWorker();
    }
    catch (error) {
      const failure = toError(error, 'The engine worker could not start.');
      return requestFailure(
        kind,
        'WorkerError',
        `Could not start the engine worker: ${failure.message}`,
        revision,
        { startFailed: true }
      );
    }

    // Disposal can happen while waiting for the handshake.
    if (disposed === true) {
      return requestFailure(
        kind,
        'WorkerError',
        'Could not start the engine worker: the client is closed.',
        revision,
        { startFailed: true }
      );
    }

    // Requests for replaced inputs are stale before they are sent.
    if (revision !== currentRevision) {
      return { stale: true, kind, revision };
    }

    const id = nextId;
    nextId += 1;

    // Assign an id and register the request before posting it.
    return new Promise(resolve => {
      const entry = {
        id,
        kind,
        revision,
        background,
        resolve,
        timer: null,
      };

      // Register the entry and timer before posting to the worker.
      entry.timer = setTimeout(() => handleTimeout(id), timeoutMs);
      pending.set(id, entry);

      try {
        worker.postMessage({ type: kind, id, revision, ...payload });
      }
      catch (error) {
        // Posting failed, so clear the pending entry and resolve with an error.
        clearTimeout(entry.timer);
        pending.delete(id);

        const failure = toError(error, 'The request could not be sent to the worker.');
        resolve(requestFailure(kind, 'WorkerError', failure.message, revision));
      }
    });
  }

  // Update the active input revision, drop pending requests from older
  // revisions, and replace the worker if it may still be running one.
  function setRevision(revision) {
    currentRevision = revision;

    // Drop a queued reload that belongs to an older revision.
    if (queuedReload !== null && queuedReload.revision !== currentRevision) {
      queuedReload = null;
    }

    // Resolve pending requests from older revisions as stale.
    let dropped = false;
    for (const [id, entry] of [...pending]) {
      if (entry.revision !== currentRevision) {
        pending.delete(id);
        clearTimeout(entry.timer);
        entry.resolve({ stale: true, kind: entry.kind, revision: entry.revision });
        dropped = true;
      }
    }

    // Restart when stale work was dropped so it cannot keep running.
    if (dropped === true) {
      restartWorker({
        reason: 'revision-change',
        message: 'The engine worker restarted because the inputs changed.',
      });
    }
  }

  // Evaluate active schema and inputs in the worker.
  async function evaluate(inputs) {
    const revision = currentRevision;
    const outcome = await sendRequest('evaluate', { inputs }, revision);

    if (outcome?.stale === true) {
      return outcome;
    }

    // Remember only a fully loaded result so a restart can reload it.
    if (outcome?.schemaError === null || outcome?.schemaError === undefined) {
      if (outcome?.result !== null && outcome?.result !== undefined) {
        activeLoad = { inputs, revision };
      }
    }

    return outcome;
  }

  // Evaluate one console expression in the worker against the active Config.
  function evaluateConsole(expression) {
    return sendRequest('console', { expression }, currentRevision);
  }

  // Stop the worker and fail any future work.
  function dispose() {
    if (disposed === true) {
      return;
    }

    disposed = true;
    generation += 1;
    terminateWorker();
    state = 'disposed';
    queuedReload = null;

    // Fail every pending request before rejecting the ready promise.
    for (const [id, entry] of [...pending]) {
      pending.delete(id);
      clearTimeout(entry.timer);
      entry.resolve(requestFailure(entry.kind, 'WorkerError', 'The engine client was closed.', entry.revision));
    }

    onWorkerReady(false);

    const reject = rejectReady;
    resolveReady = null;
    rejectReady = null;
    readyPromise = null;
    reject?.(new Error('The engine client was closed.'));
  }

  return {
    dispose,
    evaluate,
    evaluateConsole,
    setRevision,
  };
}


/******************************************************************************/
