<script>
  import { tick } from 'svelte';

  import { CONSOLE_HINT_USAGES } from '../lib/api-names.js';

  let { ready = false, evaluate, resetKey = 0, clearKey = 0 } = $props();

  let expression = $state('');
  let entries = $state([]);
  let history = [];
  let historyIndex = -1;
  let pending = $state(false);
  let pendingExpression = $state('');
  let draft = '';
  let nextId = 1;
  let logElement = $state(null);
  let inputElement = $state(null);

  // A fresh load means new inputs or a new Config, so previous console output
  // no longer belongs to the current context. The input history stays
  // available, and a reply from before the reset is ignored.
  $effect(() => {
    resetKey;
    pending = false;
    pendingExpression = '';
    entries = [];
    expression = '';
    if (inputElement !== null) {
      inputElement.value = '';
    }
    resetBrowsing();
  });

  // A worker restart replaces the Config, so earlier console output no longer
  // describes the loaded Config. Clear old entries, but keep a pending request
  // so its timeout or crash error still appears.
  $effect(() => {
    clearKey;
    entries = [];
  });

  async function scrollLog() {
    await tick();
    if (logElement !== null) {
      logElement.scrollTop = logElement.scrollHeight;
    }
  }

  async function submit(override) {
    if (ready !== true || pending === true) {
      return;
    }

    const text = (typeof override === 'string' ? override : expression).trim();
    if (text === '') {
      return;
    }

    const keyAtStart = resetKey;

    pending = true;
    pendingExpression = text;
    resetBrowsing();
    await scrollLog();

    // Clear after the Enter key finishes so a late change event cannot restore
    // the submitted text.
    expression = '';
    if (inputElement !== null) {
      inputElement.value = '';
    }

    let outcome;
    try {
      outcome = await evaluate(text);
    }
    catch (error) {
      outcome = {
        ok: false,
        display: '',
        error: {
          name: error?.name ?? 'Error',
          message: error?.message ?? String(error),
        },
      };
    }

    if (keyAtStart !== resetKey) {
      return;
    }

    pending = false;
    pendingExpression = '';
    entries = [
      ...entries,
      {
        id: nextId++,
        expression: text,
        ok: outcome?.ok === true,
        display: outcome?.display ?? '',
        error: outcome?.error ?? null,
      },
    ];

    if (history[history.length - 1] !== text) {
      history = [...history, text];
    }

    await scrollLog();
  }

  // Blur commits the field text without leaving history browsing, so a draft
  // survives a click on another tab or control.
  function handleCommit(value) {
    expression = value;
  }

  // Up goes to older entries; Down goes forward and then back to the draft that
  // was in the field before browsing started.
  function stepHistory(direction, currentValue) {
    if (history.length === 0) {
      return false;
    }

    if (direction < 0) {
      if (historyIndex === -1) {
        draft = currentValue;
        historyIndex = history.length - 1;
      }
      else if (historyIndex > 0) {
        historyIndex -= 1;
      }

      expression = history[historyIndex];
      return true;
    }

    if (historyIndex === -1) {
      return false;
    }

    if (historyIndex < history.length - 1) {
      historyIndex += 1;
      expression = history[historyIndex];
    }
    else {
      historyIndex = -1;
      expression = draft;
      draft = '';
    }

    return true;
  }

  function resetBrowsing() {
    historyIndex = -1;
    draft = '';
  }

  function handleKeydown(event) {
    if (event.isComposing === true) {
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      if (pending === false) {
        void submit(event.currentTarget.value);
      }
      return;
    }

    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    if (event.shiftKey) {
      if (event.key.length === 1) {
        resetBrowsing();
      }

      return;
    }

    if (event.key === 'ArrowUp') {
      if (stepHistory(-1, event.currentTarget.value) === true) {
        event.preventDefault();
      }

      return;
    }

    if (event.key === 'ArrowDown') {
      if (stepHistory(1, event.currentTarget.value) === true) {
        event.preventDefault();
      }

      return;
    }

    if (event.key.length === 1 || event.key === 'Backspace' || event.key === 'Delete') {
      resetBrowsing();
    }
  }

  function clearEntries() {
    entries = [];
  }
</script>

<div class="console-pane">
  <div class="console-log" bind:this={logElement} aria-live="polite">
    {#if entries.length === 0 && pending === false}
      <p class="console-empty">
        {ready === true
          ? 'Results appear here. Run commands in the field below.'
          : 'Fix the schema or load errors to enable the console.'}
      </p>
    {:else}
      {#each entries as entry (entry.id)}
        <div class="console-entry">
          <div class="console-input-line">
            <span class="prompt" aria-hidden="true">&gt;</span>
            <code>{entry.expression}</code>
          </div>
          {#if entry.ok === true}
            <pre class="console-output">{entry.display}</pre>
          {:else}
            <pre class="console-output console-error-text">{entry.error.name}: {entry.error.message}</pre>
          {/if}
        </div>
      {/each}
      {#if pending === true}
        <div class="console-entry console-pending" aria-live="polite">
          <div class="console-input-line">
            <span class="prompt" aria-hidden="true">&gt;</span>
            <code>{pendingExpression}</code>
          </div>
          <div class="console-pending-status">
            <wa-spinner class="status-spinner" aria-hidden="true"></wa-spinner>
            <span>Running…</span>
          </div>
        </div>
      {/if}
    {/if}
  </div>

  <div class="console-footer">
    <div class="console-form">
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <wa-input
        bind:this={inputElement}
        class="mono-field sr-label"
        label="Console expression"
        appearance="outlined"
        size="s"
        placeholder="get('server.port')"
        value={expression}
        disabled={ready === false || pending === true}
        onchange={event => handleCommit(event.currentTarget.value)}
        onkeydown={handleKeydown}
      ></wa-input>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <wa-button
        appearance="plain"
        size="s"
        disabled={entries.length === 0}
        onclick={clearEntries}
      >
        Clear
      </wa-button>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <wa-button
        variant="brand"
        appearance="filled"
        size="s"
        disabled={ready === false || pending === true}
        onclick={() => void submit()}
      >
        Evaluate
      </wa-button>
    </div>
    <p class="inline-hint">
      Use {#each CONSOLE_HINT_USAGES as usage, index (usage)}{#if index > 0}{index === CONSOLE_HINT_USAGES.length - 1 ? ', or ' : ', '}{/if}<code>{usage}</code>{/each}.
    </p>
  </div>
</div>
