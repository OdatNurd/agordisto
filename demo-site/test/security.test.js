import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { aegis, $ } from '@axel669/aegis';

import './aegis_setup.js';
import {
  createEngineClient,
  tokenizeArguments,
  WORKER_TIMEOUT_MS,
} from '../output/test/agordisto.js';


/******************************************************************************/


export const name = 'Security and engine worker client';


/******************************************************************************/


const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const appSource = read('src/App.svelte');
const consoleSource = read('src/components/ConsolePanel.svelte');
const engineSource = read('src/lib/engine.js');
const clientSource = read('src/lib/engine-client.js');
const workerSource = read('src/lib/engine-worker.js');
const headersSource = read('static/_headers');

const WARNING_KEY_PHRASES = [
  'Demo only',
  'local storage',
  'Do not paste real secrets or passwords',
];
const warningMatch = appSource.match(/<p class="saved-input-warning" role="note">([\s\S]*?)<\/p>/);
const warningText = (warningMatch?.[1] ?? '').replace(/\s+/g, ' ').trim();


/******************************************************************************/


/* Wait a short time. */
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));


/******************************************************************************/


/* Poll until a condition is true or the timeout expires. */
async function waitFor(predicate, label, timeout = 1000) {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    if (predicate() === true) {
      return;
    }

    await delay(2);
  }

  throw new Error(`Timed out waiting for ${label}.`);
}


/******************************************************************************/


/* Create a fake Worker that records messages and lets the test deliver
 * ready, result, and error events by hand. */
function createFakeWorkerClass() {
  const instances = [];

  class FakeWorker {
    constructor() {
      this.listeners = { message: [], error: [], messageerror: [] };
      this.posted = [];
      this.terminated = false;
      instances.push(this);
    }

    addEventListener(type, listener) {
      this.listeners[type] ??= [];
      this.listeners[type].push(listener);
    }

    postMessage(message) {
      this.posted.push(structuredClone(message));
    }

    terminate() {
      this.terminated = true;
    }

    emit(type, event) {
      for (const listener of this.listeners[type] ?? []) {
        listener(event);
      }
    }

    sendReady() {
      this.emit('message', { data: { type: 'ready' } });
    }

    sendResult(message) {
      this.emit('message', { data: message });
    }

    crash(message = 'worker stopped') {
      this.emit('error', { message });
    }
  }

  return { FakeWorker, instances };
}


/******************************************************************************/


/* Create a client with fake workers and record its callbacks. */
function setupClient(options = {}) {
  const { FakeWorker, instances } = createFakeWorkerClass();
  const events = { ready: [], error: [], restart: [], reload: [] };
  const client = createEngineClient({
    createWorker: typeof options.createWorker === 'function'
      ? options.createWorker
      : () => new FakeWorker(),
    timeoutMs: options.timeoutMs ?? 500,
    onWorkerReady: value => {
      events.ready.push(value);
    },
    onWorkerError: error => {
      events.error.push(error);
    },
    onRestart: event => {
      events.restart.push(event);
    },
    onReload: outcome => {
      events.reload.push(outcome);
    },
  });

  client.setRevision(options.revision ?? 1);

  return { client, instances, events };
}


/******************************************************************************/


/* Build one plain input snapshot for a request. */
const makeInputs = (cliText = '--name demo') => ({
  schemaCode: 'return defineConfig({});',
  envRows: [],
  dotenvEnabled: false,
  dotenvContent: '',
  configEnabled: false,
  configFormat: 'json5',
  configContent: '',
  cliText,
  parseCli: true,
  strict: 'error',
  expandEnv: false,
});


/******************************************************************************/


/* Build one plain snapshot result with a marker value in dump. */
const makeSnapshot = marker => ({
  ok: true,
  error: null,
  warnings: [],
  fields: [],
  dump: { marker },
  describe: [],
  defaults: [],
});


/******************************************************************************/


/* Build a successful evaluate reply for one worker request. */
const evaluateReply = (request, marker) => ({
  type: 'result',
  kind: 'evaluate',
  id: request.id,
  revision: request.revision,
  schemaError: null,
  result: makeSnapshot(marker),
});


/******************************************************************************/


/* Build a successful console reply for one worker request. */
const consoleReply = (request, marker) => ({
  type: 'result',
  kind: 'console',
  id: request.id,
  revision: request.revision,
  ok: true,
  display: marker,
  error: null,
  result: makeSnapshot(marker),
});


/******************************************************************************/


aegis.test`Saved-input warning, headers, and module boundaries are in place`(() => {
  const mainCsp = "Content-Security-Policy: default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";
  const workerCsp = "Content-Security-Policy: default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'none'; worker-src 'none'";

  $.check`the saved-input warning is always visible in the intro`(
    $.eq(warningMatch !== null, true),
    $.eq(
      WARNING_KEY_PHRASES.every(phrase => warningText.toLowerCase().includes(phrase.toLowerCase())),
      true
    ),
    $.eq(appSource.includes('dismiss'), false)
  );

  $.check`the response headers match the security plan`(
    $.eq(headersSource.includes('/*\n'), true),
    $.eq(headersSource.includes(mainCsp), true),
    $.eq(headersSource.includes('/engine-worker.js\n  ! Content-Security-Policy\n  ' + workerCsp), true),
    $.eq(headersSource.includes('X-Content-Type-Options: nosniff'), true),
    $.eq(headersSource.includes('Referrer-Policy: no-referrer'), true),
    $.eq(headersSource.includes('X-Frame-Options: DENY'), true),
    $.eq(headersSource.includes('Cross-Origin-Opener-Policy: same-origin'), true),
    $.eq(headersSource.includes('Strict-Transport-Security: max-age=31536000'), true),
    $.eq(headersSource.includes('includeSubDomains'), false),
    $.eq(headersSource.includes('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()'), true)
  );

  $.check`the app uses the worker client and tokenizer, not the main-thread engine`(
    $.eq(appSource.includes("import { tokenizeArguments } from './lib/arguments.js';"), true),
    $.eq(appSource.includes("import { createEngineClient } from './lib/engine-client.js';"), true),
    $.eq(appSource.includes("import('./lib/engine.js')"), false),
    $.eq(appSource.includes('loadedConfig'), false),
    $.eq(appSource.includes('evaluateSchema'), false),
    $.eq(appSource.includes('async function handleEvaluate'), true),
    $.eq(appSource.includes('await getEngineClient().evaluateConsole('), true),
    $.eq(appSource.includes('duringConsole'), false),
    $.eq(appSource.includes('function clearConsoleEntries()'), true),
    $.eq(engineSource.includes('export function tokenizeArguments'), false),
    $.eq(engineSource.includes("import { tokenizeArguments } from './arguments.js';"), true)
  );

  $.check`the worker client uses the fixed module URL and the 5 second timeout`(
    $.eq(WORKER_TIMEOUT_MS, 5000),
    $.eq(clientSource.includes("new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' })"), true),
    $.eq(clientSource.includes('const entry = pending.get(message.id);'), true),
    $.eq(workerSource.includes("import('./engine.js')"), true)
  );

  $.check`the console awaits replies, blocks double submits, and ignores stale replies`(
    $.eq(consoleSource.includes('let pending = $state(false);'), true),
    $.eq(consoleSource.includes('if (ready !== true || pending === true)'), true),
    $.eq(consoleSource.includes('outcome = await evaluate(text);'), true),
    $.eq(consoleSource.includes('if (keyAtStart !== resetKey)'), true),
    $.eq(consoleSource.includes('disabled={ready === false || pending === true}'), true),
    $.eq(consoleSource.includes('clearKey = 0'), true)
  );

  $.check`the tokenizer is shared and dependency free`(
    $.deepEquals(tokenizeArguments('--name "Hello world" plain').tokens, ['--name', 'Hello world', 'plain'])
  );
});


/******************************************************************************/


aegis.test`No request is sent before the worker ready handshake`(async () => {
  const { client, instances } = setupClient({ timeoutMs: 500 });
  const pending = client.evaluate(makeInputs());

  await waitFor(() => instances.length === 1, 'worker creation');
  await delay(10);

  $.check`the first request waits while the worker is not ready`(
    $.eq(instances[0].posted.length, 0)
  );

  const worker = instances[0];
  worker.sendReady();
  await waitFor(() => worker.posted.length === 1, 'first request after ready');

  const request = worker.posted[0];
  $.check`the request is sent after ready with its request ID and revision`(
    $.eq(request.type, 'evaluate'),
    $.eq(request.revision, 1),
    $.eq(typeof request.id, 'number'),
    $.deepEquals(request.inputs, makeInputs())
  );

  worker.sendResult(evaluateReply(request, 'loaded'));
  const outcome = await pending;

  $.check`the evaluate reply is returned`(
    $.eq(outcome.schemaError, null),
    $.eq(outcome.result.dump.marker, 'loaded')
  );

  client.dispose();
});


/******************************************************************************/


aegis.test`Stale schema replies and wrong revisions are dropped`(async () => {
  const { client, instances } = setupClient({ timeoutMs: 500 });
  const first = client.evaluate(makeInputs('--name one'));

  await waitFor(() => instances.length === 1, 'worker creation');
  const firstWorker = instances[0];
  firstWorker.sendReady();
  await waitFor(() => firstWorker.posted.length === 1, 'first request');
  const firstRequest = firstWorker.posted[0];

  client.setRevision(2);
  const firstOutcome = await first;
  $.check`changing inputs resolves the old evaluate as stale`(
    $.eq(firstOutcome.stale, true),
    $.eq(firstOutcome.revision, 1)
  );

  await waitFor(() => instances.length === 2, 'replacement worker after stale evaluate');
  const secondWorker = instances[1];

  $.check`the stale request stops the old worker`(
    $.eq(firstWorker.terminated, true)
  );

  const second = client.evaluate(makeInputs('--name two'));
  await delay(10);
  $.check`the next schema load waits for the fresh worker`(
    $.eq(secondWorker.posted.length, 0)
  );

  secondWorker.sendReady();
  await waitFor(() => secondWorker.posted.length === 1, 'second request');
  const secondRequest = secondWorker.posted[0];

  let secondSettled = false;
  second.then(() => {
    secondSettled = true;
  });

  firstWorker.sendResult({
    type: 'result',
    kind: 'evaluate',
    id: firstRequest.id,
    revision: 1,
    schemaError: null,
    result: makeSnapshot('old'),
  });
  await delay(20);

  $.check`a reply from the stopped worker is dropped`(
    $.eq(secondSettled, false)
  );

  secondWorker.sendResult({
    type: 'result',
    kind: 'evaluate',
    id: secondRequest.id,
    revision: 1,
    schemaError: null,
    result: makeSnapshot('wrong revision'),
  });
  const staleOutcome = await second;

  $.check`a reply with the wrong revision is dropped as stale`(
    $.eq(staleOutcome.stale, true),
    $.eq(staleOutcome.result, undefined)
  );

  const third = client.evaluate(makeInputs('--name three'));
  await waitFor(() => secondWorker.posted.length === 2, 'third request');
  const thirdRequest = secondWorker.posted[1];
  secondWorker.sendResult(evaluateReply(thirdRequest, 'accepted'));
  const thirdOutcome = await third;

  $.check`the matching reply is accepted`(
    $.eq(thirdOutcome.schemaError, null),
    $.eq(thirdOutcome.result.dump.marker, 'accepted')
  );

  client.dispose();
});


/******************************************************************************/


aegis.test`A stale console expression is stopped and does not block the next load`(async () => {
  const { client, instances, events } = setupClient({ timeoutMs: 500 });
  const inputs = makeInputs();
  const load = client.evaluate(inputs);

  await waitFor(() => instances.length === 1, 'worker creation');
  const firstWorker = instances[0];
  firstWorker.sendReady();
  await waitFor(() => firstWorker.posted.length === 1, 'initial load request');
  firstWorker.sendResult(evaluateReply(firstWorker.posted[0], 'loaded'));
  await load;

  const consolePending = client.evaluateConsole('while (true) {}');
  await waitFor(() => firstWorker.posted.length === 2, 'console request');
  const consoleRequest = firstWorker.posted[1];

  client.setRevision(2);
  const consoleOutcome = await consolePending;
  $.check`the console request becomes stale when inputs change`(
    $.eq(consoleOutcome.stale, true),
    $.eq(consoleOutcome.revision, 1)
  );

  await waitFor(() => instances.length === 2, 'replacement worker after stale console');
  const secondWorker = instances[1];

  $.check`the stale console stops its worker without reloading old inputs`(
    $.eq(firstWorker.terminated, true),
    $.eq(events.restart.at(-1).reason, 'revision-change'),
    $.eq(events.restart.at(-1).reload, false)
  );

  const nextInputs = makeInputs('--name two');
  const nextLoad = client.evaluate(nextInputs);
  await delay(10);
  $.check`the next schema load waits for the fresh worker`(
    $.eq(secondWorker.posted.length, 0)
  );

  secondWorker.sendReady();
  await waitFor(() => secondWorker.posted.length === 1, 'next schema load request');
  const nextRequest = secondWorker.posted[0];

  $.check`the next schema load goes to the fresh worker, not behind the console`(
    $.eq(nextRequest.type, 'evaluate'),
    $.eq(nextRequest.revision, 2),
    $.deepEquals(nextRequest.inputs, nextInputs),
    $.eq(events.reload.length, 0)
  );

  firstWorker.sendResult(consoleReply(consoleRequest, 'stale'));
  secondWorker.sendResult(evaluateReply(nextRequest, 'fresh load'));
  const nextOutcome = await nextLoad;

  $.check`the next schema load completes without a schema timeout`(
    $.eq(nextOutcome.schemaError, null),
    $.eq(nextOutcome.result.dump.marker, 'fresh load')
  );

  const nextConsole = client.evaluateConsole("get('name')");
  await waitFor(() => secondWorker.posted.length === 2, 'next console request');
  secondWorker.sendResult(consoleReply(secondWorker.posted[1], 'fresh console'));
  const nextConsoleOutcome = await nextConsole;

  $.check`the console works on the fresh worker`(
    $.eq(nextConsoleOutcome.ok, true),
    $.eq(nextConsoleOutcome.display, 'fresh console')
  );

  client.dispose();
});


/******************************************************************************/


aegis.test`Schema timeout shows an error, restarts the worker, and waits for an edit`(async () => {
  const { client, instances, events } = setupClient({ timeoutMs: 40 });
  const pending = client.evaluate(makeInputs('--name slow'));

  await waitFor(() => instances.length === 1, 'worker creation');
  const firstWorker = instances[0];
  firstWorker.sendReady();
  await waitFor(() => firstWorker.posted.length === 1, 'schema request');

  const outcome = await pending;

  $.check`the timeout is reported as a schema error`(
    $.eq(outcome.schemaError.name, 'WorkerTimeout'),
    $.eq(outcome.schemaError.message.includes('too long'), true),
    $.eq(outcome.timedOut, true),
    $.eq(outcome.result, null)
  );

  await waitFor(() => instances.length === 2, 'replacement worker');
  const secondWorker = instances[1];

  $.check`the old worker is terminated and restarted`(
    $.eq(firstWorker.terminated, true),
    $.eq(events.restart.some(event => event.reason === 'schema-timeout'), true)
  );

  secondWorker.sendReady();
  await waitFor(() => events.ready.at(-1) === true, 'replacement worker ready');
  await delay(30);

  $.check`the timed-out input is not retried automatically`(
    $.eq(secondWorker.posted.length, 0)
  );

  client.setRevision(2);
  const next = client.evaluate(makeInputs('--name next'));
  await waitFor(() => secondWorker.posted.length === 1, 'next edit request');

  $.check`the next edit is evaluated by the fresh worker`(
    $.eq(secondWorker.posted[0].revision, 2),
    $.eq(secondWorker.posted[0].inputs.cliText, '--name next')
  );

  secondWorker.sendResult(evaluateReply(secondWorker.posted[0], 'next'));
  const nextOutcome = await next;

  $.check`the next edit loads normally`(
    $.eq(nextOutcome.schemaError, null),
    $.eq(nextOutcome.result.dump.marker, 'next')
  );

  client.dispose();
});


/******************************************************************************/


aegis.test`Console timeout restarts the worker and reloads active inputs`(async () => {
  const { client, instances, events } = setupClient({ timeoutMs: 80 });
  const inputs = makeInputs();
  const load = client.evaluate(inputs);

  await waitFor(() => instances.length === 1, 'worker creation');
  const firstWorker = instances[0];
  firstWorker.sendReady();
  await waitFor(() => firstWorker.posted.length === 1, 'initial load request');
  firstWorker.sendResult(evaluateReply(firstWorker.posted[0], 'initial'));
  await load;

  const consolePending = client.evaluateConsole('while (true) {}');
  await waitFor(() => firstWorker.posted.length === 2, 'console request');

  const outcome = await consolePending;

  $.check`the console timeout is returned as a failure`(
    $.eq(outcome.ok, false),
    $.eq(outcome.error.name, 'WorkerTimeout'),
    $.eq(outcome.timedOut, true)
  );

  await waitFor(() => instances.length === 2, 'replacement worker');
  const secondWorker = instances[1];

  $.check`the timed-out worker is terminated and the worker is marked not ready`(
    $.eq(firstWorker.terminated, true),
    $.eq(events.ready.at(-1), false),
    $.eq(events.restart.some(event => event.reason === 'console-timeout' && event.reload === true), true)
  );

  secondWorker.sendReady();
  await waitFor(() => secondWorker.posted.length === 1, 'reload request');

  const reloadRequest = secondWorker.posted[0];
  $.check`only the active inputs are reloaded, not the failed expression`(
    $.eq(reloadRequest.type, 'evaluate'),
    $.eq(reloadRequest.revision, 1),
    $.deepEquals(reloadRequest.inputs, inputs),
    $.eq(secondWorker.posted.some(message => message.type === 'console'), false),
    $.eq(events.ready.at(-1), false)
  );

  secondWorker.sendResult(evaluateReply(reloadRequest, 'reloaded'));
  await waitFor(() => events.reload.length === 1, 'reload reply');

  $.check`the reload result is reported and the worker becomes ready again`(
    $.eq(events.reload[0].schemaError, null),
    $.eq(events.reload[0].result.dump.marker, 'reloaded'),
    $.eq(events.ready.at(-1), true)
  );

  const nextConsole = client.evaluateConsole("get('port')");
  await waitFor(() => secondWorker.posted.length === 2, 'next console request');
  secondWorker.sendResult(consoleReply(secondWorker.posted[1], 'ok'));

  $.check`the console works after the reload`(
    $.eq((await nextConsole).ok, true)
  );

  client.dispose();
});


/******************************************************************************/


aegis.test`Reload timeout reports one failure and does not retry`(async () => {
  const { client, instances, events } = setupClient({ timeoutMs: 40 });
  const inputs = makeInputs();
  const load = client.evaluate(inputs);

  await waitFor(() => instances.length === 1, 'worker creation');
  const firstWorker = instances[0];
  firstWorker.sendReady();
  await waitFor(() => firstWorker.posted.length === 1, 'initial load request');
  firstWorker.sendResult(evaluateReply(firstWorker.posted[0], 'initial'));
  await load;

  const consolePending = client.evaluateConsole('while (true) {}');
  await waitFor(() => firstWorker.posted.length === 2, 'console request');
  const consoleOutcome = await consolePending;
  $.check`the console request timed out first`(
    $.eq(consoleOutcome.error.name, 'WorkerTimeout')
  );

  await waitFor(() => instances.length === 2, 'first replacement worker');
  const secondWorker = instances[1];
  secondWorker.sendReady();
  await waitFor(() => secondWorker.posted.length === 1, 'reload request');

  await waitFor(() => events.reload.length === 1, 'reload failure result');
  const reloadOutcome = events.reload[0];

  $.check`the failed reload is reported once with a timeout error`(
    $.eq(reloadOutcome.schemaError.name, 'WorkerTimeout'),
    $.eq(reloadOutcome.schemaError.message.includes('Reloading the active inputs'), true),
    $.eq(reloadOutcome.timedOut, true),
    $.eq(events.error.length, 0)
  );

  await waitFor(() => instances.length === 3, 'replacement worker after reload timeout');
  const thirdWorker = instances[2];

  $.check`the timed-out reload worker is stopped`(
    $.eq(secondWorker.terminated, true),
    $.eq(events.restart.at(-1).reason, 'reload-timeout'),
    $.eq(events.restart.at(-1).reload, false)
  );

  thirdWorker.sendReady();
  await waitFor(() => events.ready.at(-1) === true, 'fresh worker ready after reload timeout');
  await delay(30);

  $.check`the failed reload is not retried automatically`(
    $.eq(thirdWorker.posted.length, 0)
  );

  client.setRevision(2);
  const next = client.evaluate(makeInputs('--name next'));
  await waitFor(() => thirdWorker.posted.length === 1, 'next edit request');
  thirdWorker.sendResult(evaluateReply(thirdWorker.posted[0], 'next'));
  const nextOutcome = await next;

  $.check`the next edit still loads in the fresh worker`(
    $.eq(nextOutcome.schemaError, null),
    $.eq(nextOutcome.result.dump.marker, 'next')
  );

  client.dispose();
});


/******************************************************************************/


aegis.test`Worker crash restarts, reloads active inputs, and clears the pending console`(async () => {
  const { client, instances, events } = setupClient({ timeoutMs: 500 });
  const inputs = makeInputs();
  const load = client.evaluate(inputs);

  await waitFor(() => instances.length === 1, 'worker creation');
  const firstWorker = instances[0];
  firstWorker.sendReady();
  await waitFor(() => firstWorker.posted.length === 1, 'initial load request');
  firstWorker.sendResult(evaluateReply(firstWorker.posted[0], 'initial'));
  await load;

  const consolePending = client.evaluateConsole("get('name')");
  await waitFor(() => firstWorker.posted.length === 2, 'console request');

  firstWorker.crash('worker crashed');
  const outcome = await consolePending;

  $.check`the crash clears the console request and returns an error`(
    $.eq(outcome.ok, false),
    $.eq(outcome.error.name, 'WorkerError'),
    $.eq(outcome.crashed, true),
    $.eq(firstWorker.terminated, true)
  );

  await waitFor(() => instances.length === 2, 'replacement worker');
  const secondWorker = instances[1];

  $.check`the crash reports a restart with a reload`(
    $.eq(events.restart.at(-1).reason, 'crash'),
    $.eq(events.restart.at(-1).reload, true)
  );

  secondWorker.sendReady();
  await waitFor(() => secondWorker.posted.length === 1, 'reload request');

  $.check`the active inputs are reloaded and the failed expression is not retried`(
    $.deepEquals(secondWorker.posted[0].inputs, inputs),
    $.eq(secondWorker.posted[0].type, 'evaluate'),
    $.eq(secondWorker.posted.some(message => message.type === 'console'), false)
  );

  secondWorker.sendResult(evaluateReply(secondWorker.posted[0], 'crash reload'));
  await waitFor(() => events.reload.length === 1, 'reload reply');
  await waitFor(() => events.ready.at(-1) === true, 'worker ready after crash');

  const nextConsole = client.evaluateConsole("get('name')");
  await waitFor(() => secondWorker.posted.length === 2, 'next console request');
  secondWorker.sendResult(consoleReply(secondWorker.posted[1], 'after crash'));
  const afterCrash = await nextConsole;

  $.check`console works again after the crash restart`(
    $.eq(afterCrash.ok, true),
    $.eq(afterCrash.display, 'after crash')
  );

  client.dispose();
});


/******************************************************************************/


aegis.test`Dispose during startup settles the waiting request`(async () => {
  const { client, instances } = setupClient({ timeoutMs: 500 });
  const pending = client.evaluate(makeInputs());

  await waitFor(() => instances.length === 1, 'worker creation');
  client.dispose();

  const outcome = await pending;

  $.check`the waiting request is settled with a start error`(
    $.eq(outcome.startFailed, true),
    $.eq(outcome.schemaError.name, 'WorkerError'),
    $.eq(outcome.schemaError.message.includes('closed'), true),
    $.eq(instances[0].terminated, true)
  );
});


/******************************************************************************/


aegis.test`Failed worker start shows an error and retries only on the next edit`(async () => {
  const thrown = setupClient({
    timeoutMs: 500,
    createWorker: () => {
      throw new Error('blocked by policy');
    },
  });

  const thrownOutcome = await thrown.client.evaluate(makeInputs());

  $.check`a worker constructor error becomes a start error`(
    $.eq(thrownOutcome.startFailed, true),
    $.eq(thrownOutcome.schemaError.name, 'WorkerError'),
    $.eq(thrownOutcome.schemaError.message.includes('Could not start the engine worker'), true),
    $.eq(thrownOutcome.schemaError.message.includes('blocked by policy'), true),
    $.eq(thrown.events.error.length, 1)
  );

  thrown.client.dispose();

  const crashedStart = setupClient({ timeoutMs: 500 });
  const first = crashedStart.client.evaluate(makeInputs());

  await waitFor(() => crashedStart.instances.length === 1, 'worker creation');
  crashedStart.instances[0].crash('blocked by policy');

  const firstOutcome = await first;

  $.check`a worker error before ready is reported without an automatic retry`(
    $.eq(firstOutcome.startFailed, true),
    $.eq(firstOutcome.schemaError.message.includes('Could not start the engine worker'), true),
    $.eq(crashedStart.instances.length, 1),
    $.eq(crashedStart.instances[0].terminated, true)
  );

  crashedStart.client.setRevision(2);
  const next = crashedStart.client.evaluate(makeInputs('--name retry'));

  await waitFor(() => crashedStart.instances.length === 2, 'worker retry on next edit');
  const secondWorker = crashedStart.instances[1];
  secondWorker.sendReady();
  await waitFor(() => secondWorker.posted.length === 1, 'retry request');
  secondWorker.sendResult(evaluateReply(secondWorker.posted[0], 'retried'));

  const nextOutcome = await next;

  $.check`a later edit can start the worker and load again`(
    $.eq(nextOutcome.schemaError, null),
    $.eq(nextOutcome.result.dump.marker, 'retried')
  );

  crashedStart.client.dispose();

  const timedOutStart = setupClient({ timeoutMs: 30 });
  const timedOut = await timedOutStart.client.evaluate(makeInputs());

  $.check`a missing ready handshake is a start error`(
    $.eq(timedOut.startFailed, true),
    $.eq(timedOut.schemaError.message.includes('ready handshake'), true),
    $.eq(timedOutStart.instances.length, 1),
    $.eq(timedOutStart.instances[0].terminated, true)
  );

  timedOutStart.client.dispose();
});


/******************************************************************************/
