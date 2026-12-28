export type BrowserCapabilities = {
  webassembly: boolean; webgpu: boolean; webgl2: boolean; indexedDB: boolean;
  rvfc: boolean; mediaRecorder: boolean; serviceWorker: boolean; secureContext: boolean;
  deviceMemoryGb: number | null; hardwareConcurrency: number | null; mobileUA: boolean;
};

export function detectCapabilities(): BrowserCapabilities {
  let webgl2 = false;
  try { const canvas = document.createElement('canvas'); webgl2 = Boolean(canvas.getContext('webgl2')); } catch { webgl2 = false; }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    webassembly: typeof WebAssembly !== 'undefined',
    webgpu: 'gpu' in navigator,
    webgl2,
    indexedDB: typeof indexedDB !== 'undefined',
    rvfc: 'requestVideoFrameCallback' in HTMLVideoElement.prototype,
    mediaRecorder: typeof MediaRecorder !== 'undefined',
    serviceWorker: 'serviceWorker' in navigator,
    secureContext: window.isSecureContext,
    deviceMemoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    hardwareConcurrency: typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : null,
    mobileUA: /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent),
  };
}
