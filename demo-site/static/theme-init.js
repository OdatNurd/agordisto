/******************************************************************************/


/* Apply the saved color scheme before the app mounts so the first paint
 * already has the right Web Awesome classes. Keep this script tiny and
 * standalone; it cannot wait for the module bundle. */
(() => {
  // Keep these values aligned with the app theme module in src/lib/theme.js.
  const STORAGE_KEY = 'agordisto.demo.scheme';
  const SCHEMES = ['auto', 'light', 'dark'];
  let scheme = 'auto';

  // Read the saved choice; blocked storage behaves like no saved choice.
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (SCHEMES.includes(saved)) {
      scheme = saved;
    }
  }
  catch {
    scheme = 'auto';
  }

  // Resolve auto against the system preference so the first paint matches it.
  const dark = scheme === 'dark' ||
    (scheme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  // Mark the document root before the app renders and updates the controls.
  const root = document.documentElement;
  root.classList.add(dark ? 'wa-dark' : 'wa-light');
  root.dataset.scheme = scheme;
})();


/******************************************************************************/
