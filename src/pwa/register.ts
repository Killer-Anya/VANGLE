let waitingWorker: ServiceWorker | null = null;
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((registration) => {
      const notify = () => { waitingWorker = registration.waiting ?? waitingWorker; window.dispatchEvent(new Event('vangle:sw-update')); };
      if (registration.waiting) notify();
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing; if (!installing) return;
        installing.addEventListener('statechange', () => { if (installing.state === 'installed' && navigator.serviceWorker.controller) notify(); });
      });
      window.setInterval(() => { void registration.update().catch(() => undefined); }, 60 * 60 * 1000);
    }).catch(() => { /* PWA support is optional; the app still works as a normal site. */ });
  });
}
export function applyServiceWorkerUpdate(): void {
  if (!waitingWorker) { window.location.reload(); return; }
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; window.location.reload(); } });
  waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  window.setTimeout(() => { if (!reloaded) window.location.reload(); }, 1500);
}
