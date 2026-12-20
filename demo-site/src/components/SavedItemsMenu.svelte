<script>
  // Callbacks report menu actions to App; the menu owns only its dialog state
  // and rename field reference.
  let {
    items = [],
    samples = [],
    activeId = '',
    activeName = 'Saved items',
    storageOk = true,
    onSelect = () => {},
    onSaveCopy = () => {},
    onRename = () => {},
    onLoadExample = () => {},
    onClear = () => {},
    onDelete = () => {},
  } = $props();

  // Dialog flags and the rename field are local to this menu.
  let renameOpen = $state(false);
  let deleteOpen = $state(false);
  let renameInput = null;

  /* Handle dropdown selections for saved items, examples, and menu commands. */
  function handleSelect(event) {
    // Ignore events that do not carry a selected menu item.
    const selected = event.detail?.item;
    if (selected === undefined || selected === null) {
      return;
    }

    // Menu values carry a prefix so ids, examples, and commands stay distinct.
    const value = typeof selected.value === 'string' ? selected.value : '';
    if (value.startsWith('item:')) {
      const id = value.slice(5);
      // Checkbox items reflect which saved item is currently active.
      if (selected.type === 'checkbox') {
        selected.checked = id === activeId;
      }

      onSelect(id);
      return;
    }

    // Examples carry the example kind after their prefix.
    if (value.startsWith('example:')) {
      onLoadExample(value.slice(8));
      return;
    }

    // Remaining values are menu commands rather than saved item ids.
    switch (value) {
      case 'new':
        onSaveCopy();
        break;

      case 'rename':
        // Seed the rename field with the current name before opening.
        if (renameInput !== null) {
          renameInput.value = activeName;
        }

        renameOpen = true;
        break;

      case 'clear':
        // Clear starts a fresh untitled item in the workspace.
        onClear();
        break;

      case 'delete':
        // Deletion asks for confirmation in the dialog below.
        deleteOpen = true;
        break;
    }
  }


  /****************************************************************************/


  /* Apply a trimmed rename value when not empty, then close the dialog. */
  function confirmRename() {
    // Trim the field and ignore an empty name, which leaves the old name.
    const name = typeof renameInput?.value === 'string' ? renameInput.value.trim() : '';
    if (name !== '') {
      onRename(name);
    }

    // Closing the dialog even when the name is empty leaves the old name.
    renameOpen = false;
  }

  /* Submit the rename dialog when Enter is pressed in the name field. */
  function handleRenameKey(event) {
    // Enter confirms here instead of refreshing or adding a character.
    if (event.key === 'Enter') {
      event.preventDefault();
      confirmRename();
    }
  }

  /* Focus and select the rename field when its dialog finishes opening. */
  function focusRename() {
    // Select the current name so typing replaces it.
    if (renameInput !== null) {
      renameInput.focus();
      renameInput.select();
    }
  }

  /* Close the delete dialog and remove the active saved item. */
  function confirmDelete() {
    // Close first so the menu returns to the page before the item disappears.
    deleteOpen = false;
    onDelete();
  }
</script>

<div class="saved-menu">
  <wa-dropdown
    class="saved-dropdown"
    size="s"
    placement="bottom-end"
    onwa-select={handleSelect}
  >
    <wa-button
      slot="trigger"
      class="saved-trigger"
      appearance="outlined"
      size="s"
      with-caret
      title={`Saved items. Current: ${activeName}`}
    >
      <svg class="saved-trigger-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M5 4h11l3 3v13H5Z" />
        <path d="M8 4v5h7V4" />
        <path d="M8 20v-6h8v6" />
      </svg>
      <span class="wa-visually-hidden">Saved items: </span>
      <span class="saved-trigger-label">{activeName}</span>
    </wa-button>

    {#each items as item (item.id)}
      <wa-dropdown-item
        type="checkbox"
        value={`item:${item.id}`}
        checked={item.id === activeId}
        title={item.name}
      >
        <span class="saved-item-label">{item.name}</span>
      </wa-dropdown-item>
    {/each}

    <wa-divider></wa-divider>

    <wa-dropdown-item value="new">Save as new</wa-dropdown-item>
    <wa-dropdown-item value="rename">Rename</wa-dropdown-item>
    <wa-dropdown-item value="clear">Clear (start fresh)</wa-dropdown-item>

    <wa-divider></wa-divider>

    <h6 class="saved-menu-heading">Examples</h6>
    {#each samples as sample (sample.kind)}
      <wa-dropdown-item class="saved-example" value={`example:${sample.kind}`}>
        <span class="saved-item-label">Load {sample.name}</span>
        <span class="saved-example-description">{sample.description}</span>
      </wa-dropdown-item>
    {/each}

    <wa-divider></wa-divider>

    <wa-dropdown-item value="delete" variant="danger">Delete save</wa-dropdown-item>
    {#if storageOk === false}
      <wa-dropdown-item disabled>Not saved: storage unavailable</wa-dropdown-item>
    {/if}
  </wa-dropdown>

  <wa-dialog
    class="saved-dialog"
    label="Rename save"
    open={renameOpen}
    onwa-after-show={focusRename}
    onwa-hide={() => (renameOpen = false)}
  >
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <wa-input
      class="full-width"
      label="Save name"
      appearance="outlined"
      size="s"
      maxlength={80}
      bind:this={renameInput}
      value={activeName}
      onkeydown={handleRenameKey}
    ></wa-input>
    <div slot="footer" class="dialog-actions">
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <wa-button appearance="outlined" size="s" onclick={() => (renameOpen = false)}>Cancel</wa-button>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <wa-button variant="brand" appearance="filled" size="s" onclick={confirmRename}>Save</wa-button>
    </div>
  </wa-dialog>

  <wa-dialog
    class="saved-dialog"
    label="Delete save"
    open={deleteOpen}
    onwa-hide={() => (deleteOpen = false)}
  >
    <p class="saved-dialog-message">
      Delete “{activeName}”?
      {items.length > 1 ? 'Other saved items stay.' : 'An empty save will replace it.'}
    </p>
    <div slot="footer" class="dialog-actions">
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <wa-button appearance="outlined" size="s" onclick={() => (deleteOpen = false)}>Cancel</wa-button>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <wa-button variant="danger" appearance="filled" size="s" onclick={confirmDelete}>Delete</wa-button>
    </div>
  </wa-dialog>
</div>
