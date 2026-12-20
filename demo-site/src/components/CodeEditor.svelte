<script module>
  let runtimePromise = null;

  /* Load the editor runtime chunk once and cache the promise for later
   * mounts. A failed load clears the cache so a later mount can retry. */
  function loadRuntime() {
    if (runtimePromise === null) {
      runtimePromise = import('../lib/code-editor-runtime.js').catch(error => {
        // Let the next mount retry after a failed chunk load.
        runtimePromise = null;
        throw error;
      });
    }
    return runtimePromise;
  }
</script>

<script>
  import { untrack } from 'svelte';

  // Props keep the editor controlled by the parent; defaults cover simple uses.
  let {
    value = '',
    language = 'json5',
    label = 'Code',
    hint = '',
    hintContent = null,
    rows = 10,
    onChange = () => {},
  } = $props();

  // Give each editor unique label and hint ids so aria references stay
  // distinct when several editors share a page.
  const uid = $props.id();
  const labelId = `${uid}-label`;
  const hintId = `${uid}-hint`;
  // A snippet hint counts as a hint even when the plain text is empty.
  const hasHint = $derived(hint !== '' || hintContent !== null);

  // `phase` swaps from the simple textarea to the full editor once the runtime
  // loads. `failed` keeps the textarea in place if loading or creation fails.
  let runtime = $state(null);
  let phase = $state('fallback');
  let failed = $state(false);
  let host = $state(null);
  let fallback = $state(null);
  let mounted = $state(false);
  let editor = null;
  // `pendingFocus` carries the textarea selection across the swap to the full
  // editor.
  let pendingFocus = null;

  /* Forward editor text changes to the bound change callback. */
  function handleChange(nextValue) {
    onChange(nextValue);
  }


  /****************************************************************************/


  /* Capture focus, selection, and scroll state from the fallback textarea
   * before swapping in the full editor. */
  function captureFallback() {
    const element = fallback;
    const inner = element?.shadowRoot?.querySelector('textarea') ?? null;

    // Nothing meaningful to restore while the fallback field is absent.
    if (inner === null) {
      return { focused: false, start: 0, end: 0, scrollTop: 0 };
    }

    return {
      focused: element.shadowRoot?.activeElement === inner ||
        document.activeElement === element,
      start: inner.selectionStart ?? 0,
      end: inner.selectionEnd ?? inner.selectionStart ?? 0,
      scrollTop: inner.scrollTop ?? 0,
    };
  }

  // The editor chunk loads in parallel with the app shell. The textarea already
  // on screen works during the wait and stays if the chunk cannot load.
  $effect(() => {
    let cancelled = false;
    // Ignore the loaded module or error if this mount has already cleaned up.
    loadRuntime().then(module => {
      if (cancelled === false) {
        runtime = module;
      }
    }).catch(() => {
      if (cancelled === false) {
        failed = true;
      }
    });
    return () => {
      cancelled = true;
    };
  });

  // Wait for the runtime chunk, then swap in the full editor unless loading or
  // creation failed.
  $effect(() => {
    if (runtime === null || phase !== 'fallback' || failed === true) {
      return;
    }

    // Save fallback caret state before switching to the full editor.
    pendingFocus = captureFallback();
    phase = 'editor';
  });

  // Create the full editor when both the runtime chunk and the host element
  // exist, then destroy it when the effect reruns or unmounts.
  $effect(() => {
    const module = runtime;
    const parent = host;

    if (module === null || parent === null) {
      return;
    }

    // Read props once without tracking so the editor is created on mount.
    const initial = untrack(() => ({ value, language, hasHint }));

    let nextEditor;
    try {
      nextEditor = module.createCodeEditor({
        parent,
        doc: initial.value,
        language: initial.language,
        labelledBy: labelId,
        describedBy: initial.hasHint === true ? hintId : '',
        onChange: handleChange,
      });
    }
    catch {
      // Fall back to the textarea if the editor cannot be created.
      failed = true;
      phase = 'fallback';
      pendingFocus = null;
      return;
    }

    // Keep the handle so later effects can sync props and destroy the editor.
    editor = nextEditor;
    mounted = true;
    const focus = pendingFocus;
    pendingFocus = null;

    // Restore focus and scroll from the fallback textarea when present.
    if (focus?.focused === true) {
      nextEditor.focus(focus.start, focus.end);
    }

    if (focus !== null && focus.scrollTop > 0) {
      nextEditor.scrollTo(focus.scrollTop);
    }

    // Tear the editor down when this effect reruns or the component unmounts.
    return () => {
      nextEditor.destroy();
      if (editor === nextEditor) {
        editor = null;
      }
    };
  });

  // Push prop changes into the mounted editor without rebuilding it.
  $effect(() => {
    // Read both props before the guard so this effect tracks them even while
    // the editor is not mounted yet.
    const nextValue = value;
    const nextLanguage = language;
    if (mounted === false || editor === null) {
      return;
    }
    editor.sync(nextValue, nextLanguage);
  });
</script>

{#snippet hintBody()}{#if hintContent !== null}{@render hintContent()}{:else}{hint}{/if}{/snippet}

{#if phase === 'fallback'}
  <wa-textarea
    bind:this={fallback}
    class="editor"
    {label}
    appearance="outlined"
    {rows}
    resize="vertical"
    spellcheck={false}
    {value}
    oninput={event => handleChange(event.currentTarget.value)}
    {hint}
  >
    {#if hasHint}
      <span slot="hint" id={hintId} class="code-editor-hint">{@render hintBody()}</span>
    {/if}
  </wa-textarea>
{:else}
  <div class="code-editor-field">
    <span id={labelId} class="code-editor-label">{label}</span>
    <div class="code-editor-frame" style={`--code-editor-rows: ${rows};`}>
      <div class="code-editor" bind:this={host}></div>
    </div>
    {#if hasHint}
      <p id={hintId} class="code-editor-hint">{@render hintBody()}</p>
    {/if}
  </div>
{/if}
