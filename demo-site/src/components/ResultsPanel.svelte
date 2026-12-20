<script>
  import { formatJson } from '../lib/format.js';
  import ConsolePanel from './ConsolePanel.svelte';
  import FieldRow from './FieldRow.svelte';

  // The panel renders one engine outcome; the console props are passed through
  // to the console tab unchanged.
  let {
    result = null,
    schemaError = null,
    busy = false,
    consoleReady = false,
    evaluate = () => ({
      ok: false,
      display: '',
      error: { name: 'ConsoleError', message: 'No Config is loaded.' },
    }),
    consoleResetKey = 0,
    consoleClearKey = 0,
  } = $props();

  // Local view state for the selected result tab.
  let activeTab = $state('fields');

  // Alerts cover a schema error, a failed result, or warnings from a good run.
  let hasAlerts = $derived(
    schemaError !== null ||
    (result !== null && (result.ok === false || result.warnings.length > 0))
  );

  // A failed result with no detailed list still counts as one error.
  let errorCount = $derived(
    result !== null && result.ok === false
      ? Math.max(1, result.error?.errors?.length ?? 0)
      : 0
  );

  // Pick status in precedence order: busy, schema error, waiting, result.
  let status = $derived.by(() => {
    if (busy === true) {
      return result === null && schemaError === null ? 'loading' : 'running';
    }

    if (schemaError !== null) {
      return 'schema-error';
    }

    if (result === null) {
      return 'waiting';
    }

    return result.ok === true ? 'loaded' : 'error';
  });
</script>

<section class="panel workbench-panel results-panel" aria-label="Output" data-status={status}>

  {#if hasAlerts}
    <div class="results-alerts">
      {#if schemaError !== null}
        <wa-callout variant="danger" appearance="outlined" size="s" class="error-callout">
          <div class="callout-body">
            <strong>Schema error</strong>
            <pre class="callout-message">{schemaError.message}</pre>
            <p class="callout-hint">
              Schema code runs as a function body. Define a schema and end with
              <code>return defineConfig(schema);</code>.
            </p>
          </div>
        </wa-callout>
      {:else if result !== null}
        {#if result.ok === false}
          {#if result.error.errors.length > 0}
            <wa-callout variant="danger" appearance="outlined" size="s" class="error-callout">
              <div class="callout-body">
                <strong>{result.error.message.split('\n')[0]}</strong>
                <ul class="issue-list">
                  {#each result.error.errors as issue (issue)}
                    <li>
                      <code class="issue-path">{issue.path || '(root)'}</code>
                      <span class="issue-source">[{issue.source || 'unknown'}]</span>
                      <span>{issue.message}</span>
                    </li>
                  {/each}
                </ul>
              </div>
            </wa-callout>
          {:else}
            <wa-callout variant="danger" appearance="outlined" size="s" class="error-callout">
              <div class="callout-body">
                <strong>{result.error.name}</strong>
                <pre class="callout-message">{result.error.message}</pre>
              </div>
            </wa-callout>
          {/if}
        {/if}

        {#if result.warnings.length > 0}
          <wa-callout variant="warning" appearance="outlined" size="s" class="warning-callout">
            <div class="callout-body">
              <strong>{result.warnings.length === 1 ? 'Warning' : 'Warnings'}</strong>
              <ul class="warning-list">
                {#each result.warnings as warning, index (index)}
                  <li>{warning}</li>
                {/each}
              </ul>
            </div>
          </wa-callout>
        {/if}
      {/if}
    </div>
  {/if}

  <div class="results-tabs-wrap">
    {#if status === 'loading' || status === 'running'}
      <wa-badge class="status-pill" variant="neutral" appearance="filled-outlined" pill>
        <wa-spinner class="status-spinner" aria-hidden="true"></wa-spinner>
        {status === 'loading' ? 'Loading…' : 'Running…'}
      </wa-badge>
    {:else if status === 'schema-error'}
      <wa-badge class="status-pill" variant="danger" appearance="filled-outlined" pill>Schema error</wa-badge>
    {:else if status === 'waiting'}
      <wa-badge class="status-pill" variant="neutral" appearance="filled-outlined" pill>Waiting</wa-badge>
    {:else if status === 'loaded'}
      <wa-badge class="status-pill" variant="success" appearance="filled-outlined" pill>Loaded</wa-badge>
    {:else}
      <wa-badge class="status-pill" variant="danger" appearance="filled-outlined" pill>
        {errorCount} {errorCount === 1 ? 'error' : 'errors'}
      </wa-badge>
    {/if}

    <wa-tab-group
      class="workbench-tabs"
      active={activeTab}
      onwa-tab-show={event => (activeTab = event.detail.name)}
    >
    <wa-tab slot="nav" panel="fields">
      Fields
      <wa-badge class="tab-count" variant="neutral" appearance="outlined" pill>{result?.ok === true ? result.fields.length : 0}</wa-badge>
    </wa-tab>
    <wa-tab slot="nav" panel="sampleConfig">sampleConfig()</wa-tab>
    <wa-tab slot="nav" panel="dump">dump()</wa-tab>
    <wa-tab slot="nav" panel="describe">describe()</wa-tab>
    <wa-tab slot="nav" panel="console">Console</wa-tab>

    <wa-tab-panel name="fields">
      <div class="tab-pane tab-scroll">
        {#if schemaError !== null}
          <div class="empty-state">Fix the schema, then the resolved fields appear here.</div>
        {:else if result === null}
          <div class="empty-state">Loading the library and running the initial load…</div>
        {:else if result.ok === false}
          <div class="empty-state">
            Fix the errors above, then the resolved fields appear here.
          </div>
        {:else if result.fields.length === 0}
          <div class="empty-state">This schema has no fields.</div>
        {:else}
          <div class="field-list">
            {#each result.fields as field (field.path)}
              <FieldRow {field} />
            {/each}
          </div>
        {/if}
      </div>
    </wa-tab-panel>

    <wa-tab-panel name="sampleConfig">
      <div class="tab-pane tab-scroll">
        {#if result !== null && result.sampleConfig !== null && result.sampleConfig !== undefined}
          <wa-code-highlighter
            class="json-output"
            language="json"
            label="sampleConfig() output"
            wrap
            code={formatJson(result.sampleConfig)}
          ></wa-code-highlighter>
        {:else if schemaError !== null}
          <div class="empty-state">Fix the schema to see its sample configuration.</div>
        {:else if result === null}
          <div class="empty-state">Loading the library and reading the schema defaults…</div>
        {:else}
          <div class="empty-state">No sample configuration is available.</div>
        {/if}
      </div>
    </wa-tab-panel>

    <wa-tab-panel name="dump">
      <div class="tab-pane tab-scroll">
        {#if result?.ok === true}
          <wa-code-highlighter
            class="json-output"
            language="json"
            label="dump() output"
            wrap
            code={formatJson(result.dump)}
          ></wa-code-highlighter>
        {:else}
          <div class="empty-state">
            <code>dump()</code> is available after a successful load.
          </div>
        {/if}
      </div>
    </wa-tab-panel>

    <wa-tab-panel name="describe">
      <div class="tab-pane tab-scroll">
        {#if result !== null}
          <wa-code-highlighter
            class="json-output"
            language="json"
            label="describe() output"
            wrap
            code={formatJson(result.describe)}
          ></wa-code-highlighter>
        {:else}
          <div class="empty-state">
            <code>describe()</code> is available after a load.
          </div>
        {/if}
      </div>
    </wa-tab-panel>

    <wa-tab-panel name="console">
      <div class="tab-pane console-tab">
        <ConsolePanel
          ready={consoleReady}
          {evaluate}
          resetKey={consoleResetKey}
          clearKey={consoleClearKey}
        />
      </div>
    </wa-tab-panel>
    </wa-tab-group>
  </div>
</section>
