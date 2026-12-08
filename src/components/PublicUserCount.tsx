'use client';

import { useEffect, useState } from 'react';

export function PublicUserCount() {
  const [totalUsers, setTotalUsers] = useState<number | null>(null);
  const [countStatus, setCountStatus] = useState<'loading' | 'loaded' | 'error'>('loading');

  useEffect(() => {
    let cancelled = false;

    async function loadTotalUsers() {
      try {
        const response = await fetch('/api/users/total', { cache: 'no-store' });
        if (!response.ok) {
          throw new Error(`Registered user count request failed with HTTP ${response.status}.`);
        }

        const result: unknown = await response.json();
        if (
          !result ||
          typeof result !== 'object' ||
          !('totalUsers' in result) ||
          typeof result.totalUsers !== 'number' ||
          !Number.isSafeInteger(result.totalUsers) ||
          result.totalUsers < 0
        ) {
          throw new Error('The registered user count service returned an invalid response.');
        }

        if (!cancelled) {
          setTotalUsers(result.totalUsers);
          setCountStatus('loaded');
        }
      } catch (error) {
        console.error('Could not load the public registered-user total', error);
        if (!cancelled) setCountStatus('error');
      }
    }

    void loadTotalUsers();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div
      className="flex min-h-24 flex-col items-left justify-left gap-1 rounded-container px-4 py-5 text-left"
      aria-label="Verve registered user total"
    >
      <p
        className="text-3xl font-bold tracking-tight text-primary"
        role="status"
        aria-live="polite"
        aria-label={
          countStatus === 'loading'
            ? 'Loading registered users'
            : countStatus === 'error'
              ? 'Registered users unavailable'
              : `${totalUsers?.toLocaleString()} registered users`
        }
      >
        {countStatus === 'loading'
          ? '…'
          : countStatus === 'error'
            ? 'Unavailable'
            : totalUsers?.toLocaleString()}
      </p>
      <p className="text-xs font-semibold text-secondary sm:text-sm">
        registered users
      </p>
    </div>
  );
}
