<script>
  import { docsHtml, docsToc } from 'virtual:readme-docs';

  // `open` mirrors the dialog state; `onClose` fires when the dialog hides.
  let { open = false, onClose = () => {} } = $props();

  // The rendered README article, used as the scroll target container.
  let docsContent = null;

  /* Close only for the dialog's own hide event, not for a nested component's
   * event that bubbles up with the same name. */
  function handleHide(event) {
    if (event.target === event.currentTarget) {
      onClose();
    }
  }


  /****************************************************************************/


  /* Scroll to a README heading when an internal section link is clicked. */
  function handleContentClick(event) {
    // Handle only in-page links; other links keep their normal behavior.
    const link = event.target.closest('a[href^="#"]');
    if (link === null) {
      return;
    }

    // Decode the fragment so ids with spaces or Unicode still match.
    const id = decodeURIComponent(link.getAttribute('href').slice(1));
    if (id === '') {
      return;
    }

    // Find the heading; CSS.escape keeps unusual ids valid as selectors.
    const target = docsContent?.querySelector(`#${CSS.escape(id)}`);
    if (target === null || target === undefined) {
      return;
    }

    // Stop the browser jump and scroll the article straight to the heading.
    event.preventDefault();
    target.scrollIntoView({ block: 'start' });
  }
</script>

<wa-dialog
  class="docs-dialog"
  label="Documentation"
  open={open}
  onwa-hide={handleHide}
>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    class="docs-layout"
    class:docs-layout-single={docsToc.length === 0}
    onclick={handleContentClick}
  >
    <article class="docs-content" bind:this={docsContent}>
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      {@html docsHtml}
    </article>

    {#if docsToc.length > 0}
      <aside class="docs-toc" aria-label="Table of contents">
        <p class="docs-toc-title">On this page</p>
        <nav>
          {#each docsToc as entry (entry.id)}
            <a
              class="docs-toc-link"
              href={`#${entry.id}`}
              style={`--docs-toc-depth: ${Math.max(0, entry.depth - 2)}`}
            >{entry.text}</a>
          {/each}
        </nav>
      </aside>
    {/if}
  </div>
</wa-dialog>
