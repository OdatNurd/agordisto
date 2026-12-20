<script>
  import { docsHtml, docsToc } from 'virtual:readme-docs';

  // `open` mirrors the dialog state; `onClose` fires when the dialog hides.
  let { open = false, onClose = () => {} } = $props();

  // The rendered README article, the dialog host, and the TOC entry for the
  // heading the reader is looking at.
  let docsContent = $state(null);
  let dialogElement = $state(null);
  let activeId = $state('');
  // The scrolling link list inside the table of contents.
  let tocNav = $state(null);

  // Follow the README scroll while the dialog is open so the table of contents
  // marks the heading that the reader is looking at.
  $effect(() => {
    if (open !== true || docsContent === null || dialogElement === null) {
      return;
    }

    const body = getDialogBody();
    if (body === null) {
      return;
    }

    // Cache the headings in document order and the scroll margin that offsets a
    // heading when a TOC link jumps to it.
    const ids = new Set(docsToc.map(entry => entry.id));
    const headings = [...docsContent.querySelectorAll('h2, h3, h4, h5, h6')]
      .filter(heading => ids.has(heading.id));
    const scrollMargin = headings.length > 0
      ? parseFloat(getComputedStyle(headings[0]).scrollMarginBlockStart) || 0
      : 0;

    // Run the same update for scroll and resize events.
    const update = () => updateActiveHeading(body, headings, scrollMargin);

    // The dialog is still hidden when this runs, so measure after one frame.
    const frame = requestAnimationFrame(update);
    body.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      body.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  });

  // Keep the active entry visible when the table of contents scrolls on its
  // own, such as on a short window where not all links fit.
  $effect(() => {
    if (open !== true || tocNav === null) {
      return;
    }

    // With no active heading the README is at the introduction, so show the
    // top of the list.
    if (activeId === '') {
      tocNav.scrollTop = 0;
      return;
    }

    const link = [...tocNav.querySelectorAll('.docs-toc-link')]
      .find(entry => entry.getAttribute('href') === `#${activeId}`);
    if (link === undefined) {
      return;
    }

    // Adjust only the TOC list scroll so the README stays where it is.
    const navRect = tocNav.getBoundingClientRect();
    const linkRect = link.getBoundingClientRect();
    if (linkRect.top < navRect.top) {
      tocNav.scrollTop -= navRect.top - linkRect.top;
    }
    else if (linkRect.bottom > navRect.bottom) {
      tocNav.scrollTop += linkRect.bottom - navRect.bottom;
    }
  });

  /* Close only for the dialog's own hide event, not for a nested component's
   * event that bubbles up with the same name. */
  function handleHide(event) {
    if (event.target === event.currentTarget) {
      onClose();
    }
  }


  /****************************************************************************/


  /* Return the dialog body, which is the element that scrolls the README. */
  function getDialogBody() {
    return dialogElement?.shadowRoot?.querySelector('[part="body"]') ?? null;
  }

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

  /* Jump the dialog body back to the top, where the introduction starts. */
  function scrollToTop() {
    const body = getDialogBody();
    if (body !== null) {
      body.scrollTop = 0;
    }
    // Clear the highlight at once; at the top the H1 is the visible heading.
    activeId = '';
  }

  /* Mark the TOC entry for the heading now at the top of the visible README.
   * A heading wins once its top passes the activation line, and the last
   * heading wins at the bottom because a short final section never reaches
   * that line. */
  function updateActiveHeading(body, headings, scrollMargin) {
    // Mark the last heading above the line. One pixel of slack covers rounding
    // after a link jump lands the heading at its scroll margin.
    const line = body.getBoundingClientRect().top + scrollMargin + 1;
    let nextId = '';
    for (const heading of headings) {
      if (heading.getBoundingClientRect().top > line) {
        break;
      }
      nextId = heading.id;
    }

    // At the end of the article, mark the last heading if it is still short
    // of the activation line.
    const atBottom = body.scrollTop + body.clientHeight >=
      body.scrollHeight - 1;
    if (atBottom === true && body.scrollHeight > body.clientHeight) {
      nextId = headings.at(-1)?.id ?? nextId;
    }

    if (nextId !== activeId) {
      activeId = nextId;
    }
  }
</script>

{#snippet topButton()}
  <button
    type="button"
    class="docs-top-button"
    title="Back to top"
    aria-label="Back to top"
    onclick={scrollToTop}
  >
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  </button>
{/snippet}

<wa-dialog
  class="docs-dialog"
  label="Documentation"
  open={open}
  bind:this={dialogElement}
  onwa-hide={handleHide}
>
  <div slot="header-actions" class="docs-dialog-top">
    {@render topButton()}
  </div>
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
        <div class="docs-toc-head">
          <p class="docs-toc-title">On this page</p>
          {@render topButton()}
        </div>
        <nav bind:this={tocNav}>
          {#each docsToc as entry (entry.id)}
            <a
              class="docs-toc-link"
              href={`#${entry.id}`}
              aria-current={entry.id === activeId ? 'location' : undefined}
              style={`--docs-toc-depth: ${Math.max(0, entry.depth - 2)}`}
            >{entry.text}</a>
          {/each}
        </nav>
      </aside>
    {/if}
  </div>
</wa-dialog>
