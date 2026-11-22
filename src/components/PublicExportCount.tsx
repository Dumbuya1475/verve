'use client';

import { useEffect, useState } from 'react';

export function PublicExportCount() {
  const [totalExports, setTotalExports] = useState<number | null>(null);
  const [countStatus, setCountStatus] = useState<'loading' | 'loaded' | 'error'>('loading');

  useEffect(() => {
    let cancelled = false;

    async function loadTotalExports() {
      try {
        const response = await fetch('/api/exports/total');
        if (!response.ok) {
          throw new Error(`Export count request failed with HTTP ${response.status}.`);
        }

        const result: unknown = await response.json();
        if (
          !result ||
          typeof result !== 'object' ||
          !('totalExports' in result) ||
          typeof result.totalExports !== 'number' ||
          !Number.isSafeInteger(result.totalExports) ||
          result.totalExports < 0
        ) {
          throw new Error('The export count service returned an invalid response.');
        }

        if (!cancelled) {
          setTotalExports(result.totalExports);
          setCountStatus('loaded');
        }
      } catch (error) {
        console.error('Could not load the public export total', error);
        if (!cancelled) setCountStatus('error');
      }
    }

    void loadTotalExports();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div
      className="flex min-h-24 flex-col items-left justify-left gap-1 rounded-container px-4 py-5 text-left"
      aria-label="Verve export total"
    >
      <p
        className="text-3xl font-bold tracking-tight text-primary"
        role="status"
        aria-live="polite"
        aria-label={
          countStatus === 'loading'
            ? 'Loading total exports'
            : countStatus === 'error'
              ? 'Total exports unavailable'
              : `${totalExports?.toLocaleString()} total exports`
        }
      >
        {countStatus === 'loading'
          ? '…'
          : countStatus === 'error'
            ? 'Unavailable'
            : totalExports?.toLocaleString()}
      </p>
      <p className="text-xs font-semibold text-secondary sm:text-sm">
        exports created
      </p>
    </div>
  );
}
