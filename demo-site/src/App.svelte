<script>
  import { SCHEMA_GLOBAL_NAMES } from './lib/api-names.js';
  import { tokenizeArguments } from './lib/arguments.js';
  import { createEngineClient } from './lib/engine-client.js';
  import { SAMPLES } from './lib/examples.js';
  import { libraryVersion } from './lib/version.js';
  import {
    detectPlatform,
    PLATFORM_LABELS,
    readPlatformChoice,
    resolvePlatform,
    writePlatformChoice,
  } from './lib/platform.js';
  import {
    activateExample,
    copyName,
    createItem,
    defaultInputs,
    emptyInputs,
    emptyWorkspace,
    readWorkspace,
    renameName,
    restoreInputs,
    untitledName,
    writeWorkspace,
  } from './lib/persistence.js';
  import {
    applyScheme,
    nextScheme,
    readScheme,
    schemeLabel,
    watchScheme,
    writeScheme,
  } from './lib/theme.js';
  import ResultsPanel from './components/ResultsPanel.svelte';
  import CodeEditor from './components/CodeEditor.svelte';
  import DocsDialog from './components/DocsDialog.svelte';
  import InputLayers from './components/InputLayers.svelte';
  import SavedItemsMenu from './components/SavedItemsMenu.svelte';

  // The saved menu needs only the sample kind and labels, not the full sample
  // contents.
  const sampleMenu = Object.entries(SAMPLES)
    .map(([kind, sample]) => ({ kind, name: sample.name, description: sample.description }));

  // Restore the saved workspace, falling back to its first item when the
  // remembered active id is gone.
  let workspace = readWorkspace();
  const initialItem = workspace.items.find(item => item.id === workspace.activeId)
    ?? workspace.items[0];
  const initial = initialItem.inputs;

  // Mirror the stored items in the saved menu and track whether the last write
  // reached local storage.
  let activeId = $state(initialItem.id);
  let savedItems = $state(workspace.items.map(item => ({ id: item.id, name: item.name })));
  let storageOk = $state(true);

  // Inputs live in one reactive object so bindings and effects see each change.
  let inputs = $state(restoreInputs(initial));

  // The selected platform is an app setting, like the color scheme. Auto
  // resolves from the browser and drives the shims and virtual file paths.
  let platformChoice = $state(readPlatformChoice());
  const detectedPlatform = detectPlatform();
  const activePlatform = $derived(resolvePlatform(platformChoice));

  // The latest engine outcome, or the schema or worker error that replaced it.
  let result = $state(null);
  let schemaError = $state(null);

  // The console keys are bumped to reset or clear the console panel. Their
  // counters stay plain so effects that bump them do not track their own
  // writes.
  let consoleRevision = $state(0);
  let consoleClear = $state(0);
  let consoleRevisionCounter = 0;
  let consoleClearCounter = 0;

  // Status and console readiness: the worker must announce itself before the
  // console turns on.
  let busy = $state(true);
  let workerReady = $state(false);

  // Tabs and the docs dialog are plain view state. A `?docs` query flag opens
  // the dialog on page load without touching in-dialog anchor navigation.
  let leftTab = $state('schema');
  let inputTab = $state('cli');
  let docsOpen = $state(new URLSearchParams(window.location.search).has('docs'));

  // Only plain snapshot objects go into state. The engine work runs in a module
  // worker so schema and console code never share this page's DOM, navigation,
  // or localStorage.
  let pendingTimer = null;
  let initialized = false;
  let inputRevision = 0;
  let runSequence = 0;
  let engineClient = null;

  let scheme = $state(readScheme());
  const schemeText = $derived(schemeLabel(scheme));
  const nextSchemeLabel = $derived(schemeLabel(nextScheme(scheme)));
  const cliPreview = $derived(
    inputs.parseCli === true ? tokenizeArguments(inputs.cliText) : null
  );
  const consoleReady = $derived(
    result?.ok === true && busy === false && workerReady === true
  );
  const activeName = $derived(
    savedItems.find(item => item.id === activeId)?.name ?? 'Saved items'
  );

  // Apply the chosen color scheme and follow system changes while it is auto.
  $effect(() => {
    // Read the scheme up front so this effect reruns when the choice changes.
    const current = scheme;

    // Apply it now and remember the choice for the next visit.
    applyScheme(current);
    writeScheme(current);

    // Follow system changes while the scheme is automatic, and stop when this
    // effect reruns or unmounts.
    return watchScheme(current);
  });

  // Remember the platform choice for the next visit.
  $effect(() => {
    writePlatformChoice(platformChoice);
  });

  // Stop the worker when the app unmounts.
  $effect(() => () => {
    engineClient?.dispose();
    engineClient = null;
  });

  // Every change saves the active item and rewrites the workspace entry.
  $effect(() => {
    // Capture the active id before saving so a switch saves the right item.
    const id = activeId;
    // Read every saved item name so this effect reruns on renames or reorders.
    void savedItems.map(item => item.name);

    // Copy the current editor inputs into the stored item.
    storeActive();

    // Remember the active id and persist the workspace after the save.
    workspace.activeId = id;
    storageOk = writeWorkspace(workspace);
  });

  /* Advance the console reset key so the panel clears old output. */
  function resetConsole() {
    consoleRevisionCounter += 1;
    consoleRevision = consoleRevisionCounter;
  }

  /* Ask the console panel to drop its entries after a worker restart. */
  function clearConsoleEntries() {
    consoleClearCounter += 1;
    consoleClear = consoleClearCounter;
  }

  /* Show a schema or worker error, clear the result, and reset the console. */
  function showSchemaError(error, prefix = '') {
    // Keep one error shape even when a non-Error value is thrown.
    schemaError = {
      name: error?.name ?? 'WorkerError',
      message: `${prefix}${error?.message ?? String(error)}`,
    };
    // Drop the old result so the error callout is what the page shows.
    result = null;
    // Bump the console key so old output does not sit beside the new error.
    resetConsole();
  }


  /****************************************************************************/


  /* Create the worker client on first use, then reuse it for later calls. */
  function getEngineClient() {
    if (engineClient === null) {
      engineClient = createEngineClient({
        // Console input stays disabled until the worker is ready.
        onWorkerReady: ready => {
          workerReady = ready;
        },
        // A worker that cannot start shows up like a schema error.
        onWorkerError: error => {
          showSchemaError(error, 'Could not start the engine worker: ');
        },
        // A restarted worker has fresh inputs, so old console rows are stale.
        onRestart: () => {
          clearConsoleEntries();
        },
        // A reload replaces the result, or reports the schema error that
        // stopped it.
        onReload: outcome => {
          // A failed reload replaces the result with schema error details.
          if (outcome?.schemaError) {
            showSchemaError(outcome.schemaError);
            return;
          }
          // A successful reload refreshes both the error and result state.
          if (outcome?.result !== undefined && outcome?.result !== null) {
            schemaError = null;
            result = outcome.result;
          }
        },
      });
    }
    return engineClient;
  }

  /* Mark the run idle only when no newer run or debounce timer is pending. */
  function finishRun(sequence) {
    // A newer run owns the busy state; only the latest idle run clears it.
    if (sequence === runSequence && pendingTimer === null) {
      busy = false;
    }
  }

  /* Evaluate current inputs, ignore stale replies, and publish the result or
   * schema error. */
  async function runNow() {
    // Give this run a fresh number so older replies can be ignored.
    const sequence = ++runSequence;

    // Show work in progress before taking the input snapshot.
    busy = true;

    // Snapshot inputs with the concrete platform so the worker never needs to
    // detect the browser platform itself.
    const currentInputs = { ...collectInputs(), platform: activePlatform };

    try {
      const outcome = await getEngineClient().evaluate(currentInputs);

      // Ignore replies from runs that were superseded or invalidated.
      if (sequence !== runSequence || outcome?.stale === true) {
        return;
      }

      // Schema failures clear the result and reset the console.
      if (outcome?.schemaError !== null && outcome?.schemaError !== undefined) {
        showSchemaError(outcome.schemaError);
        return;
      }

      // A good run clears old errors, installs the result, and resets the
      // console for the new context.
      schemaError = null;
      result = outcome?.result ?? null;
      resetConsole();
    }
    catch (error) {
      // Only report failures from the run that is still current.
      if (sequence === runSequence) {
        showSchemaError(error);
      }
    }
    finally {
      finishRun(sequence);
    }
  }

  // Re-run after any input changes. The first pass runs at once so the page
  // opens with resolved values; later passes wait briefly so typing does not
  // load once per key.
  $effect(() => {
    JSON.stringify(inputs);

    // Read the platform choice so changing it reloads the inputs too.
    void platformChoice;

    const revision = ++inputRevision;
    getEngineClient().setRevision(revision);
    resetConsole();

    if (initialized === false) {
      initialized = true;
      busy = true;
      // Run immediately once; later edits wait for the debounce timer.
      void runNow();
      return;
    }

    busy = true;
    // Restart the wait on each edit so only the last pause evaluates.
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
    }

    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      void runNow();
    }, 180);

    return () => {
      if (pendingTimer !== null) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
    };
  });

  /* Store schema editor edits in the reactive inputs object. */
  function handleSchemaChange(nextCode) {
    inputs.schemaCode = nextCode;
  }

  /* Build a plain snapshot of the inputs for saving or evaluation. */
  function collectInputs() {
    return restoreInputs(inputs);
  }

  /* Replace the active inputs in place so bound fields update. */
  function applyInputs(next) {
    Object.assign(inputs, restoreInputs(next));
  }

  /* Write current inputs into the active workspace item and return the
   * snapshot so callers can reuse it. */
  function storeActive() {
    const current = collectInputs();
    const active = workspace.items.find(item => item.id === activeId);
    // Update only the matching stored item; a stale id leaves it untouched.
    if (active !== undefined) {
      active.inputs = current;
      active.updatedAt = Date.now();
    }
    return current;
  }


  /****************************************************************************/


  /* Create a saved item from the given inputs, select it, and optionally
   * apply its inputs to the editor. */
  function addItem(name, inputs, { reload = true } = {}) {
    // Add the new item to the stored workspace and select it.
    const item = createItem(name, inputs);
    workspace.items.push(item);
    // Keep the menu list in sync with the stored workspace item.
    savedItems = [...savedItems, { id: item.id, name: item.name }];
    activeId = item.id;
    // A copy save keeps the current editor state instead of reloading it.
    if (reload === true) {
      applyInputs(item.inputs);
    }
  }

  /* Switch to another saved item after saving edits to the current one. */
  function selectItem(id) {
    const next = workspace.items.find(item => item.id === id);
    // Ignore clicks on the current item or on an id no longer stored.
    if (id === activeId || next === undefined) {
      return;
    }

    storeActive();
    activeId = id;
    applyInputs(next.inputs);
  }

  /* Save a snapshot of the active inputs under a fresh copy name. */
  function saveAsNew() {
    // Save current edits first so the copy captures what is on screen.
    const inputs = storeActive();

    // Keep the current editor state instead of reloading the copy.
    addItem(copyName(activeName, savedItems), inputs, { reload: false });
  }

  /* Rename the active saved item when the proposed name is not empty. */
  function renameActive(name) {
    const next = renameName(name, savedItems, activeId);
    // An empty result means the name was invalid or unchanged.
    if (next === '') {
      return;
    }

    // Update the stored record and the menu label together.
    const active = workspace.items.find(item => item.id === activeId);
    if (active !== undefined) {
      active.name = next;
    }

    savedItems = savedItems.map(item => (
      item.id === activeId ? { ...item, name: next } : item
    ));
  }

  /* Save current edits, activate the example, and open its config file tab. */
  function loadExample(kind) {
    // Save current edits before switching to the example.
    storeActive();
    const { item, inputs, created } = activateExample(workspace, kind);

    // Only newly created examples need a new entry in the saved menu.
    if (created === true) {
      savedItems = [...savedItems, { id: item.id, name: item.name }];
    }

    activeId = item.id;
    applyInputs(inputs);
    inputTab = 'config';
  }

  /* Save current edits and add a fresh empty item with an untitled name. */
  function clearToEmpty() {
    // Save current edits, then start a fresh untitled item.
    storeActive();
    addItem(untitledName(savedItems), emptyInputs());
  }

  /* Remove the active item, then select a neighbour or start a fresh empty
   * workspace when none remain. */
  function deleteActive() {
    // Find the current position, then remove the item from both lists.
    const index = savedItems.findIndex(item => item.id === activeId);
    const remaining = savedItems.filter(item => item.id !== activeId);
    workspace.items = workspace.items.filter(item => item.id !== activeId);

    // With nothing left, build a fresh workspace with one empty item.
    if (remaining.length === 0) {
      workspace = emptyWorkspace();
      savedItems = workspace.items.map(item => ({ id: item.id, name: item.name }));
      activeId = workspace.activeId;
      applyInputs(workspace.items[0].inputs);

      return;
    }

    // Choose the item at the same position or the new last item.
    const next = remaining[Math.min(Math.max(index, 0), remaining.length - 1)];
    savedItems = remaining;
    activeId = next.id;

    // Fall back to fresh defaults if the stored item is missing.
    applyInputs(workspace.items.find(item => item.id === next.id)?.inputs ?? defaultInputs());
  }


  /****************************************************************************/


  /* Evaluate one console expression and return a plain display/error result. */
  async function handleEvaluate(expression) {
    // Console evaluation requires a loaded Config and a ready worker.
    if (result?.ok !== true || workerReady !== true) {
      return {
        ok: false,
        display: '',
        error: { name: 'SchemaError', message: 'No Config is loaded. Fix the schema first.' },
      };
    }

    try {
      const outcome = await getEngineClient().evaluateConsole(expression);

      // Discard the reply when the inputs changed while it was running.
      if (outcome?.stale === true) {
        return {
          ok: false,
          display: '',
          error: {
            name: 'ResetError',
            message: 'The inputs changed before the expression finished.',
          },
        };
      }

      if (outcome?.ok === true) {
        // Keep the updated config when the expression returns one.
        if (outcome.result !== undefined && outcome.result !== null) {
          result = outcome.result;
        }

        return { ok: true, display: outcome.display, error: null };
      }

      // Pass the evaluator error through, with a fallback for odd replies.
      return {
        ok: false,
        display: '',
        error: outcome?.error ?? {
          name: 'WorkerError',
          message: 'The console expression failed.',
        },
      };
    }
    catch (error) {
      // Normalize thrown errors into the plain reply shape used by the panel.
      return {
        ok: false,
        display: '',
        error: {
          name: error?.name ?? 'WorkerError',
          message: error?.message ?? String(error),
        },
      };
    }
  }


  /****************************************************************************/


  /* Advance to the next color scheme. */
  function cycleScheme() {
    scheme = nextScheme(scheme);
  }
</script>

<div class="app-shell">
  <header class="site-header">
    <div class="header-inner">
      <a
        class="brand"
        href="https://www.npmjs.com/package/@odatnurd/agordisto"
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Agordisto ${libraryVersion} on npm`}
      >
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5v-9Z" />
            <path d="m4 7.5 8 4.5 8-4.5" />
            <path d="M12 12v9" />
            <path d="m8 5.25 8 4.5" />
          </svg>
        </span>
        <span class="brand-text">
          <span class="brand-name">Agordisto</span>
          <wa-badge class="brand-version" variant="neutral" appearance="outlined" pill>v{libraryVersion}</wa-badge>
        </span>
      </a>

      <div class="header-actions">
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <wa-button
          appearance="outlined"
          size="s"
          onclick={() => (docsOpen = true)}
          aria-label="Read the documentation"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 6c-2-1.5-4.5-2-8-2v14c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4c-3.5 0-6 .5-8 2Z" />
            <path d="M12 6v14" />
          </svg>
          <span class="header-link-label">Docs</span>
        </wa-button>

        <wa-button
          appearance="outlined"
          size="s"
          href="https://github.com/OdatNurd/agordisto"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Agordisto on GitHub"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1.1-.8 0-.8 0-.8 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.7.2 2.9.1 3.2.7.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3Z"
            />
          </svg>
          <span class="header-link-label">GitHub</span>
        </wa-button>

        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <wa-button
          appearance="outlined"
          size="s"
          onclick={cycleScheme}
          title={`Color scheme: ${schemeText}. Click for ${nextSchemeLabel}.`}
          aria-label={`Color scheme: ${schemeText}. Switch to ${nextSchemeLabel}.`}
        >
          {#if scheme === 'auto'}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="12" rx="2" />
              <path d="M8 20h8M12 16v4" />
            </svg>
          {:else if scheme === 'light'}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
            </svg>
          {:else}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a7 7 0 1 0 11 11Z" />
            </svg>
          {/if}
          <span class="scheme-label">{schemeText}</span>
        </wa-button>
      </div>
    </div>
  </header>

  <main class="page">
    <section class="intro" aria-labelledby="intro-title">
      <div class="intro-copy">
        <h1 id="intro-title">Configuration playground, in your browser.</h1>
        <p class="intro-lede">
          Write a schema with <code>defineConfig()</code>, feed it input, and
          inspect what <strong>agordisto</strong> resolves. This demo runs the
          real library source in the browser.
        </p>
      </div>
      <p class="saved-input-warning" role="note">Saved items and inputs stay in this browser's local storage. Do not paste real secrets or passwords!</p>
    </section>

    <div class="workbench">
      <div class="input-column">
        <section class="panel workbench-panel input-panel" aria-label="Saved items, schema, load options, and input layers">
          <div class="workbench-tabs-wrap">
            <SavedItemsMenu
              items={savedItems}
              samples={sampleMenu}
              {activeId}
              {activeName}
              {storageOk}
              onSelect={selectItem}
              onSaveCopy={saveAsNew}
              onRename={renameActive}
              onLoadExample={loadExample}
              onClear={clearToEmpty}
              onDelete={deleteActive}
            />
            <wa-tab-group
              class="workbench-tabs"
              active={leftTab}
              onwa-tab-show={event => (leftTab = event.detail.name)}
            >
            <wa-tab slot="nav" panel="schema">Schema</wa-tab>
            <wa-tab slot="nav" panel="options">Load options</wa-tab>
            <wa-tab slot="nav" panel="inputs">Input layers</wa-tab>

            <wa-tab-panel name="schema">
              <div class="tab-pane schema-pane">
                <div class="schema-editor">
                  <CodeEditor
                    value={inputs.schemaCode}
                    language="javascript"
                    label="Schema code"
                    rows={12}
                    onChange={handleSchemaChange}
                  >
                    {#snippet hintContent()}
                      Globals: {#each SCHEMA_GLOBAL_NAMES as name, index (name)}{index > 0 ? ', ' : ''}<code>{name}</code>{/each}.
                    {/snippet}
                  </CodeEditor>
                </div>
              </div>
            </wa-tab-panel>

            <wa-tab-panel name="options">
              <div class="tab-pane options-pane">
                <wa-select
                  class="full-width"
                  label="Platform"
                  appearance="outlined"
                  size="s"
                  value={platformChoice}
                  onchange={event => (platformChoice = event.currentTarget.value)}
                >
                  <wa-option value="auto">Auto ({PLATFORM_LABELS[detectedPlatform]})</wa-option>
                  <wa-option value="win32">{PLATFORM_LABELS.win32}</wa-option>
                  <wa-option value="linux">{PLATFORM_LABELS.linux}</wa-option>
                  <wa-option value="darwin">{PLATFORM_LABELS.darwin}</wa-option>
                </wa-select>
                <p class="inline-hint">
                  Simulated OS for virtual file paths, <code>resolve()</code> and
                  <code>getOsConfigDir()</code>. Auto guesses from the browser.
                </p>
                <wa-select
                  class="full-width"
                  label="Unknown keys"
                  appearance="outlined"
                  size="s"
                  value={inputs.strict}
                  onchange={event => (inputs.strict = event.currentTarget.value)}
                >
                  <wa-option value="error">Report as errors</wa-option>
                  <wa-option value="warn">Report as warnings</wa-option>
                  <wa-option value="ignore">Ignore silently</wa-option>
                </wa-select>
                <div class="option-switch">
                  <wa-switch
                    size="s"
                    checked={inputs.expandEnv}
                    onchange={event => (inputs.expandEnv = event.currentTarget.checked)}
                  >
                    Expand .env references
                  </wa-switch>
                  <p class="inline-hint">
                    Resolve <code>{'${NAME}'}</code> and <code>{'${NAME:-default}'}</code> inside <code>.env</code> from the environment panel.
                  </p>
                </div>
                <p class="inline-hint">
                  <code>populateProcessEnv</code> is disabled in this browser demo.
                </p>
              </div>
            </wa-tab-panel>

            <wa-tab-panel name="inputs">
              <InputLayers
                bind:activeTab={inputTab}
                bind:envRows={inputs.envRows}
                bind:dotenvEnabled={inputs.dotenvEnabled}
                bind:dotenvContent={inputs.dotenvContent}
                bind:configEnabled={inputs.configEnabled}
                bind:configFormat={inputs.configFormat}
                bind:configContent={inputs.configContent}
                bind:cliText={inputs.cliText}
                bind:parseCli={inputs.parseCli}
                {cliPreview}
                defaults={result?.defaults ?? []}
                registeredParsers={result?.parsers ?? []}
                schemaReady={result !== null}
                platform={activePlatform}
              />
            </wa-tab-panel>
            </wa-tab-group>
          </div>
        </section>
      </div>

      <div class="output-column">
        <ResultsPanel
          {result}
          {schemaError}
          {busy}
          consoleReady={consoleReady}
          evaluate={handleEvaluate}
          consoleResetKey={consoleRevision}
          consoleClearKey={consoleClear}
        />
      </div>
    </div>
  </main>

  <DocsDialog open={docsOpen} onClose={() => (docsOpen = false)} />
</div>
