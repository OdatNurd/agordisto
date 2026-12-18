(() => {
  const STORAGE_KEY = 'agordisto.demo.scheme';
  const SCHEMES = ['auto', 'light', 'dark'];
  let scheme = 'auto';

  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (SCHEMES.includes(saved)) {
      scheme = saved;
    }
  }
  catch {
    scheme = 'auto';
  }

  const dark = scheme === 'dark' ||
    (scheme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  const root = document.documentElement;
  root.classList.add(dark ? 'wa-dark' : 'wa-light');
  root.dataset.scheme = scheme;
})();
