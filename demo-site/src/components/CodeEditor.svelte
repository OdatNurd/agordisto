<script module>
  let runtimePromise = null;

  function loadRuntime() {
    if (runtimePromise === null) {
      runtimePromise = import('../lib/code-editor-runtime.js').catch(error => {
        runtimePromise = null;
        throw error;
      });
    }
    return runtimePromise;
  }
</script>

<script>
  import { untrack } from 'svelte';

  let {
    value = '',
    language = 'json5',
    label = 'Code',
    hint = '',
    hintContent = null,
    rows = 10,
    onChange = () => {},
  } = $props();

  const uid = $props.id();
  const labelId = `${uid}-label`;
  const hintId = `${uid}-hint`;
  const hasHint = $derived(hint !== '' || hintContent !== null);

  let runtime = $state(null);
  let phase = $state('fallback');
  let failed = $state(false);
  let host = $state(null);
  let fallback = $state(null);
  let mounted = $state(false);
  let editor = null;
  let pendingFocus = null;

  function handleChange(nextValue) {
    onChange(nextValue);
  }

  function captureFallback() {
    const element = fallback;
    const inner = element?.shadowRoot?.querySelector('textarea') ?? null;

    if (inner === null) {
      return { focused: false, start: 0, end: 0, scrollTop: 0 };
    }

    const focused = element.shadowRoot?.activeElement === inner ||
      document.activeElement === element;

    return {
      focused,
      start: inner.selectionStart ?? 0,
      end: inner.selectionEnd ?? inner.selectionStart ?? 0,
      scrollTop: inner.scrollTop ?? 0,
    };
  }

  // The editor chunk loads in parallel with the app shell. The textarea already
  // on screen works during the wait and stays if the chunk cannot load.
  $effect(() => {
    let cancelled = false;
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

  $effect(() => {
    if (runtime === null || phase !== 'fallback' || failed === true) {
      return;
    }

    pendingFocus = captureFallback();
    phase = 'editor';
  });

  $effect(() => {
    const module = runtime;
    const parent = host;

    if (module === null || parent === null) {
      return;
    }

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
      failed = true;
      phase = 'fallback';
      pendingFocus = null;
      return;
    }

    editor = nextEditor;
    mounted = true;
    const focus = pendingFocus;
    pendingFocus = null;

    if (focus?.focused === true) {
      nextEditor.focus(focus.start, focus.end);
    }

    if (focus !== null && focus.scrollTop > 0) {
      nextEditor.scrollTo(focus.scrollTop);
    }

    return () => {
      nextEditor.destroy();
      if (editor === nextEditor) {
        editor = null;
      }
    };
  });

  $effect(() => {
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
