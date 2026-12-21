<script>
  import { tick } from 'svelte';

  import { CONSOLE_HINT_USAGES } from '../lib/api-names.js';

  // `resetKey` changes when inputs change and `clearKey` changes after a worker
  // restart; both drive the effects below.
  let { ready = false, evaluate, resetKey = 0, clearKey = 0 } = $props();

  // `entries` is the visible log. `history` holds submitted commands for the
  // up/down keys; `historyIndex` is -1 when the field is not browsing, and
  // `draft` keeps unsent text until browsing ends.
  let expression = $state('');
  let entries = $state([]);
  let history = [];
  let historyIndex = -1;
  // `pendingExpression` shows the command while its reply is in flight.
  let pending = $state(false);
  let pendingExpression = $state('');
  let draft = '';
  let nextId = 1;
  // Element references for scrolling the log and clearing the field.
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
    // Start history browsing fresh; the history list itself stays.
    resetBrowsing();
  });

  // A worker restart replaces the Config, so earlier console output no longer
  // describes the loaded Config. Clear old entries, but keep a pending request
  // so its timeout or crash error still appears.
  $effect(() => {
    clearKey;
    entries = [];
  });

  /* Scroll the log to the bottom after Svelte renders the latest entry. */
  async function scrollLog() {
    await tick();
    // logElement can disappear if the panel is torn down mid-await.
    if (logElement !== null) {
      logElement.scrollTop = logElement.scrollHeight;
    }
  }

  /* Submit one console expression, show a pending row, and append the reply
   * unless a reset invalidated this request. */
  async function submit(override) {
    // Ignore submits until the panel is ready or while a request is running.
    if (ready !== true || pending === true) {
      return;
    }

    // Blank expressions have nothing to evaluate.
    const text = (typeof override === 'string' ? override : expression).trim();
    if (text === '') {
      return;
    }

    // Snapshot the reset key so replies from before a reset can be ignored.
    const keyAtStart = resetKey;

    // Show the pending row right away, and end any history browsing.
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
      // Turn thrown errors into the same shape as evaluator replies.
      outcome = {
        ok: false,
        display: '',
        error: {
          name: error?.name ?? 'Error',
          message: error?.message ?? String(error),
        },
      };
    }

    // A reset while waiting discards this reply and its pending row.
    if (keyAtStart !== resetKey) {
      return;
    }

    // Replace the pending row with the reply using the captured expression.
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

    // Skip adjacent duplicate commands when updating input history.
    if (history[history.length - 1] !== text) {
      history = [...history, text];
    }

    // Scroll to the new reply once Svelte renders it, then return focus to the
    // field if the disabled state dropped it to the page.
    await scrollLog();
    restoreInputFocus();
  }


  /****************************************************************************/


  /* Record field text on blur without leaving history browsing, so a draft
   * survives a click on another tab or control. */
  function handleCommit(value) {
    expression = value;
  }

  /* Step backward or forward through submitted history and restore the draft
   * after the newest entry. */
  function stepHistory(direction, currentValue) {
    // Nothing to browse until a command has been submitted.
    if (history.length === 0) {
      return false;
    }

    if (direction < 0) {
      // First Up press saves the current draft before browsing older entries.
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

    // Already back at the draft, so Down has nowhere to go.
    if (historyIndex === -1) {
      return false;
    }

    if (historyIndex < history.length - 1) {
      historyIndex += 1;
      expression = history[historyIndex];
    }
    else {
      // Moving past the newest entry restores and clears the saved draft.
      historyIndex = -1;
      expression = draft;
      draft = '';
    }

    return true;
  }

  /* Forget the current history position and saved draft. */
  function resetBrowsing() {
    historyIndex = -1;
    draft = '';
  }

  /* Replace the whole console field with a hint example and keep focus there
   * with the caret at the end, ready to edit or replace again. */
  async function replaceUsage(usage) {
    if (ready !== true || pending === true || inputElement === null) {
      return;
    }

    const field = inputElement;

    // Editing the field ends history browsing, as typed edits do.
    resetBrowsing();
    expression = usage;
    field.value = usage;

    // Wait for the field to show the new value before placing the caret.
    field.focus();
    await tick();
    await field.updateComplete;
    field.setSelectionRange(usage.length, usage.length);
  }

  /* Put focus in the console field so the next command can be typed. */
  function focusInput() {
    if (ready === true && inputElement !== null) {
      inputElement.focus();
    }
  }

  /* Take focus back after a submit re-enables the field, but only when the
   * field or the Evaluate button dropped focus to the page. */
  function restoreInputFocus() {
    if (ready !== true || inputElement === null) {
      return;
    }

    const active = document.activeElement;
    if (active === null || active === document.body || active === inputElement) {
      inputElement.focus();
    }
  }

  /* Handle keyboard shortcuts for submit and history navigation while leaving
   * text editing alone. */
  function handleKeydown(event) {
    // Do not intercept keys while an input method is composing text.
    if (event.isComposing === true) {
      return;
    }

    // Enter submits the field from any history position.
    if (event.key === 'Enter') {
      event.preventDefault();
      // A pending request ignores extra Enter presses.
      if (pending === false) {
        void submit(event.currentTarget.value);
      }
      return;
    }

    // Modifier shortcuts belong to the browser or operating system.
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    // Shifted characters edit the field and leave history browsing.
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

    // Any text edit or deletion ends history browsing.
    if (event.key.length === 1 || event.key === 'Backspace' || event.key === 'Delete') {
      resetBrowsing();
    }
  }


  /****************************************************************************/


  /* Clear the visible console log while leaving history and pending state
   * intact. */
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
        onclick={() => {
          void submit();
          focusInput();
        }}
      >
        Evaluate
      </wa-button>
    </div>
    <p class="inline-hint">
      Try these examples: {#each CONSOLE_HINT_USAGES as usage, index (usage)}{#if index > 0}{index === CONSOLE_HINT_USAGES.length - 1 ? ', or ' : ', '}{/if}<button
        type="button"
        class="hint-usage"
        title={`Replace field with ${usage}`}
        aria-label={`Replace field with ${usage}`}
        disabled={ready === false || pending === true}
        onclick={() => void replaceUsage(usage)}
      ><code>{usage}</code></button>{/each}.
    </p>
  </div>
</div>
