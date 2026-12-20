<script>
  import { formatFieldValue, formatValue } from '../lib/format.js';

  // `mode` chooses between loaded values and the read-only schema defaults.
  let { field, mode = 'result' } = $props();

  /* Classify a field source label into the badge category shown in the UI. */
  function sourceKind(source) {
    // Non-string sources cannot be classified, so they stay neutral.
    if (typeof source !== 'string') {
      return 'other';
    }
    // Recognize the layer prefixes, then the plain built-in labels.
    if (source.startsWith('cli:')) {
      return 'cli';
    }
    if (source.startsWith('env:')) {
      return 'env';
    }
    if (source.startsWith('file:')) {
      return 'file';
    }
    if (source === 'default' || source === 'none' || source === 'dynamic') {
      return source;
    }
    // Keep unknown labels neutral rather than inventing a source type.
    return 'other';
  }

  /* Pick the badge variant that matches the field's source category. */
  function sourceVariant(source) {
    const kind = sourceKind(source);
    // CLI and dynamic sources stand out; environment and file get their own
    // semantic colors.
    if (kind === 'cli' || kind === 'dynamic') {
      return 'brand';
    }
    if (kind === 'env') {
      return 'warning';
    }
    if (kind === 'file') {
      return 'success';
    }
    return 'neutral';
  }
</script>

<article class="field-row" class:is-sensitive={field.sensitive === true}>
  <div class="field-main">
    <div class="field-title-line">
      <code class="field-path">{field.path}</code>
      <wa-badge class="type-badge" variant="brand" appearance="outlined" pill>{field.type}</wa-badge>
      {#if field.required === true}
        <wa-badge class="meta-badge" variant="warning" appearance="outlined" pill>required</wa-badge>
      {/if}
      {#if field.sensitive === true}
        <wa-badge class="meta-badge" variant="danger" appearance="outlined" pill>sensitive</wa-badge>
      {/if}
      {#if mode === 'result' && field.dynamic === true}
        <wa-badge class="meta-badge" variant="success" appearance="outlined" pill>dynamic</wa-badge>
      {/if}
    </div>
    {#if typeof field.doc === 'string' && field.doc !== ''}
      <p class="field-doc">{field.doc}</p>
    {/if}
  </div>

  <div class="field-value-side">
    {#if mode === 'default'}
      {#if field.runtime === true}
        <span class="field-missing">runtime</span>
        <p class="inline-hint">Supplied by the loader when it runs.</p>
      {:else if field.dynamic === true}
        <span class="field-missing">dynamic default</span>
        <p class="inline-hint">Computed from other fields when loaded.</p>
      {:else if field.hasDefault === true}
        <pre class="field-value">{formatValue(field.defaultValue)}</pre>
        <wa-badge class="source-pill" variant="neutral" appearance="outlined" pill>schema default</wa-badge>
      {:else}
        <span class="field-missing">No default</span>
      {/if}
    {:else}
      {#if field.hasValue === true}
        <pre class="field-value">{formatFieldValue(field.value, field)}</pre>
      {:else}
        <span class="field-missing">undefined</span>
      {/if}
      <wa-badge
        class="source-pill"
        variant={sourceVariant(field.source)}
        appearance={sourceKind(field.source) === 'dynamic' ? 'filled-outlined' : 'outlined'}
        pill
        title="Source of this value"
      >
        {field.hasValue === true ? field.source : 'not set'}
      </wa-badge>
    {/if}
  </div>
</article>
