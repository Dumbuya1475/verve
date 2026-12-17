// Pre-download export/import libraries while online so they are available
// offline. Dynamic imports keep these packages in separate chunks, which the
// service worker caches only after their first fetch.

let warming: Promise<void> | null = null;

async function waitForOfflineController(): Promise<void> {
  if (!('serviceWorker' in navigator)) {
    throw new Error('This browser does not support offline storage.');
  }

  const registration = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => {
      window.setTimeout(() => resolve(null), 5000);
    }),
  ]);
  if (!registration) throw new Error('The offline cache did not become ready.');

  if (!navigator.serviceWorker.controller) {
    await new Promise<void>((resolve) => {
      const timeout = window.setTimeout(resolve, 3000);
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        () => {
          window.clearTimeout(timeout);
          resolve();
        },
        { once: true },
      );
    });
  }
  if (!navigator.serviceWorker.controller) {
    throw new Error('Reload this page once while online to activate offline storage.');
  }
}

export function warmExportModules(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (warming) return warming;

  warming = new Promise<void>((resolve, reject) => {
    const warm = async () => {
      try {
        await waitForOfflineController();
        await Promise.all([
          import('docx'),
          import('jspdf'),
          import('html2pdf.js'),
          import('html2canvas'),
          import('file-saver'),
          import('mammoth'),
          import('@turbodocx/html-to-docx'),
          import('docx-preview'),
          import('jszip'),
        ]);
        resolve();
      } catch (error) {
        warming = null;
        reject(error);
      }
    };

    const idleCallback = (
      window as unknown as { requestIdleCallback?: (cb: () => void) => void }
    ).requestIdleCallback;

    if (typeof idleCallback === 'function' && navigator.onLine) {
      idleCallback(() => void warm());
    } else {
      window.setTimeout(() => void warm(), navigator.onLine ? 2000 : 0);
    }
  });
  return warming;
}
