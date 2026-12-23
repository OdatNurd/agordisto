<script>
  import { configFormatFor, FORMATS } from '../lib/config-formats.js';
  import { platformPath } from '../lib/platform.js';
  import CodeEditor from './CodeEditor.svelte';
  import FieldRow from './FieldRow.svelte';

  // Bound props flow back to App; the rest are read-only inputs from the
  // current result.
  let {
    activeTab = $bindable('cli'),
    envRows = $bindable(),
    dotenvEnabled = $bindable(),
    dotenvContent = $bindable(),
    configEnabled = $bindable(),
    configFormat = $bindable(),
    configContent = $bindable(),
    cliText = $bindable(),
    parseCli = $bindable(),
    cliPreview = null,
    defaults = [],
    registeredParsers = [],
    schemaReady = false,
    platform = 'linux',
  } = $props();

  // The selected format supplies the editor language, file label, and parser
  // extension that must be registered.
  const currentFormat = $derived(FORMATS[configFormatFor(configFormat)]);

  const configLanguage = $derived(currentFormat.editorLanguage);
  const parserExtension = $derived(currentFormat.parserExtension ?? '');

  // Show the virtual file paths for the selected simulated platform.
  const virtualEnvPath = $derived(platformPath(platform, '.env'));
  const virtualConfigPath = $derived(platformPath(platform, currentFormat.filename));

  // Warn when the config editor needs a parser the schema has not registered.
  const missingParser = $derived(
    schemaReady === true &&
    configEnabled === true &&
    parserExtension !== '' &&
    registeredParsers.includes(parserExtension) === false
  );

  // Count preview tokens only when the preview has loaded.
  const cliCountText = $derived(
    cliPreview === null
      ? ''
      : `${cliPreview.tokens.length} ${cliPreview.tokens.length === 1 ? 'arg' : 'args'}`
  );

  /* Web Awesome updates wa-input while typing but does not pass its inner input
   * event out of the shadow root.
   *
   * Listen to the inner input directly so the CLI preview and environment rows
   * refresh while the user types. */
  function liveInput(node, onValue) {
    // Keep the callback current without rebinding the listener.
    let current = onValue;
    let inner = null;
    const handleInput = () => current(inner?.value ?? node.value);
    const attach = () => {
      // Web Awesome can replace the shadow input, so rebind only when it moves.
      const next = node.shadowRoot?.querySelector('input') ?? null;
      if (next === inner) {
        return;
      }
      inner?.removeEventListener('input', handleInput);
      inner = next;
      inner?.addEventListener('input', handleInput);
    };

    attach();
    // Attach again once the custom element finishes its first render.
    node.updateComplete?.then(attach);

    // Svelte calls update when the callback changes and destroy on unmount.
    return {
      update(next) {
        current = next;
      },
      destroy() {
        inner?.removeEventListener('input', handleInput);
      },
    };
  }


  /****************************************************************************/


  /* Replace one field of one environment row and keep other rows unchanged. */
  function updateEnvRow(index, key, value) {
    // Build a new array so Svelte sees the bound list change.
    envRows = envRows.map((row, rowIndex) => (
      rowIndex === index ? { ...row, [key]: value } : row
    ));
  }

  /* Append an empty environment row to the bound list. */
  function addEnvRow() {
    envRows = [...envRows, { name: '', value: '' }];
  }

  /* Remove the environment row at the requested index. */
  function removeEnvRow(index) {
    // Filter by index because multiple rows can have the same empty name.
    envRows = envRows.filter((_, rowIndex) => rowIndex !== index);
  }
</script>

<div class="input-layers">
  <p class="panel-sub">
    Input layers by precedence. Each layer overrides the layers to its right.
    Schema defaults are last, and are read-only.
  </p>

  <wa-tab-group
    class="input-tabs"
    active={activeTab}
    onwa-tab-show={event => (activeTab = event.detail.name)}
  >
    <wa-tab slot="nav" panel="cli">
      Command line
      {#if parseCli === false}
        <wa-badge class="tab-status" variant="neutral" appearance="outlined" pill>off</wa-badge>
      {:else if cliPreview?.error}
        <wa-badge class="tab-status" variant="danger" appearance="outlined" pill>error</wa-badge>
      {:else if cliPreview !== null}
        <wa-badge class="tab-status" variant="neutral" appearance="outlined" pill>{cliCountText}</wa-badge>
      {/if}
    </wa-tab>
    <wa-tab slot="nav" panel="environment">
      Environment
      <wa-badge class="tab-count" variant="neutral" appearance="outlined" pill>{envRows.length}</wa-badge>
    </wa-tab>
    <wa-tab slot="nav" panel="dotenv">
      .env file
      <wa-badge class="tab-status" variant="neutral" appearance="outlined" pill>{dotenvEnabled ? 'on' : 'off'}</wa-badge>
    </wa-tab>
    <wa-tab slot="nav" panel="config">
      Config file
      <wa-badge class="tab-status" variant="neutral" appearance="outlined" pill>{configEnabled ? 'on' : 'off'}</wa-badge>
    </wa-tab>
    <wa-tab slot="nav" panel="defaults">Defaults</wa-tab>

    <wa-tab-panel name="cli">
      <div class="pane-body">
        <div class="pane-head">
          <p class="panel-sub">
            Simulated command line. Quoted values and short option groups are supported.
          </p>
          <div class="switch-wrap">
            <wa-switch
              size="s"
              checked={parseCli}
              onchange={event => (parseCli = event.currentTarget.checked)}
            >
              Parse CLI
            </wa-switch>
          </div>
        </div>

        <wa-input
          class="full-width mono-field sr-label"
          label="Command line arguments"
          appearance="outlined"
          size="s"
          placeholder='--name "From the command line" --debug'
          value={cliText}
          use:liveInput={value => (cliText = value)}
          onchange={event => (cliText = event.currentTarget.value)}
        ></wa-input>

        <div class="cli-preview" aria-live="polite">
          {#if parseCli === false}
            <p class="inline-hint">Argument parsing is off, so these words are ignored.</p>
          {:else if cliPreview === null}
            <p class="inline-hint">Loading the library…</p>
          {:else if cliPreview.error}
            <p class="inline-error">{cliPreview.error}</p>
          {:else if cliPreview.tokens.length === 0}
            <p class="inline-hint">No arguments. <code>argv</code> is empty.</p>
          {:else}
            <span class="cli-preview-label">argv</span>
            {#each cliPreview.tokens as token, index (index)}
              <wa-badge class="token-chip" variant="neutral" appearance="outlined" pill>{token === '' ? '""' : token}</wa-badge>
            {/each}
          {/if}
        </div>
      </div>
    </wa-tab-panel>

    <wa-tab-panel name="environment">
      <div class="pane-body">
        <div class="pane-head">
          <p class="panel-sub">
            Simulated <code>process.env</code>; these values win over <code>.env</code> and the
            config file contents.
          </p>
          <div class="panel-actions">
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
            <wa-button appearance="outlined" size="s" onclick={addEnvRow}>
              Add variable
            </wa-button>
          </div>
        </div>

        {#if envRows.length === 0}
          <div class="empty-inline">
            No variables. Add one, or rely on <code>.env</code> and defaults.
          </div>
        {:else}
          <div class="env-list">
            {#each envRows as row, index (index)}
              <div class="env-row">
                <wa-input
                  class="sr-label mono-field"
                  label={`Variable ${index + 1} name`}
                  appearance="outlined"
                  size="s"
                  placeholder="NAME"
                  value={row.name}
                  use:liveInput={value => updateEnvRow(index, 'name', value)}
                  onchange={event => updateEnvRow(index, 'name', event.currentTarget.value)}
                ></wa-input>
                <wa-input
                  class="sr-label mono-field"
                  label={`Variable ${index + 1} value`}
                  appearance="outlined"
                  size="s"
                  placeholder="value"
                  value={row.value}
                  use:liveInput={value => updateEnvRow(index, 'value', value)}
                  onchange={event => updateEnvRow(index, 'value', event.currentTarget.value)}
                ></wa-input>
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                <wa-button
                  variant="danger"
                  appearance="plain"
                  size="s"
                  aria-label={`Remove ${row.name || 'variable'}`}
                  title="Remove variable"
                  onclick={() => removeEnvRow(index)}
                >
                  <svg slot="start" class="env-remove-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M4 7h16" />
                    <path d="M9 7V4h6v3" />
                    <path d="M6 7l1 13h10l1-13" />
                    <path d="M10 11v5M14 11v5" />
                  </svg>
                </wa-button>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    </wa-tab-panel>

    <wa-tab-panel name="dotenv">
      <div class="pane-body editor-pane">
        <div class="pane-head">
          <p class="panel-sub">
            Virtual <code>{virtualEnvPath}</code> file.
          </p>
          <div class="switch-wrap">
            <wa-switch
              size="s"
              checked={dotenvEnabled}
              onchange={event => (dotenvEnabled = event.currentTarget.checked)}
            >
              Read .env
            </wa-switch>
          </div>
        </div>
        <CodeEditor
          value={dotenvContent}
          language="dotenv"
          label=".env contents"
          rows={8}
          onChange={nextContent => (dotenvContent = nextContent)}
        />
      </div>
    </wa-tab-panel>

    <wa-tab-panel name="config">
      <div class="pane-body editor-pane">
        <div class="pane-head">
          <p class="panel-sub">
            Virtual <code>{virtualConfigPath}</code> file.
          </p>
          <div class="switch-wrap">
            <wa-switch
              size="s"
              checked={configEnabled}
              onchange={event => (configEnabled = event.currentTarget.checked)}
            >
              Read file
            </wa-switch>
          </div>
        </div>
        <wa-select
          class="full-width"
          label="File format"
          appearance="outlined"
          size="s"
          value={configFormat}
          onchange={event => (configFormat = event.currentTarget.value)}
        >
          {#each Object.entries(FORMATS) as [value, format] (value)}
            <wa-option value={value}>{format.label}</wa-option>
          {/each}
        </wa-select>
        {#if missingParser}
          <p class="inline-hint format-hint" role="status">
            No <code>{parserExtension}</code> parser is registered. Add
            <code>registerParser('{parserExtension.slice(1)}', parse)</code> to the schema.
          </p>
        {/if}
        <CodeEditor
          value={configContent}
          language={configLanguage}
          label={`${currentFormat.label} contents`}
          rows={10}
          onChange={nextContent => (configContent = nextContent)}
        />
      </div>
    </wa-tab-panel>

    <wa-tab-panel name="defaults">
      <div class="pane-body">
        <div class="pane-head">
          <p class="panel-sub">
            Static defaults from the current schema. This tab is read-only; edit
            the schema to change defaults.
          </p>
        </div>

        {#if schemaReady === false}
          <div class="empty-state">Fix the schema to see its defaults.</div>
        {:else if defaults.length === 0}
          <div class="empty-state">This schema has no fields.</div>
        {:else}
          <div class="field-list">
            {#each defaults as field (field.path)}
              <FieldRow {field} mode="default" />
            {/each}
          </div>
        {/if}
      </div>
    </wa-tab-panel>
  </wa-tab-group>
</div>
