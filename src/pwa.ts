// pwa.ts — registers the offline service worker (production builds only)

export function registerServiceWorker(): void {
  try {
    if (!import.meta.env.PROD) return;
    if (!('serviceWorker' in navigator)) return;

    const register = (): void => {
      try {
        // Relative path: the app is served from a sub-path such as /split-tally/
        navigator.serviceWorker.register('./sw.js').catch(() => { /* app works without it */ });
      } catch {
        /* app works without it */
      }
    };

    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  } catch {
    /* registration must never break the app */
  }
}
