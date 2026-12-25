'use client';

import { useCallback, useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';

const DISMISSAL_KEY = 'verve-christmas-2026-banner';
const EXPIRES_AFTER_MS = Date.UTC(2027, 0, 1, 0, 0, 0);

export function ChristmasBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (Date.now() >= EXPIRES_AFTER_MS) return;

    const frame = window.requestAnimationFrame(() => {
      try {
        setVisible(window.localStorage.getItem(DISMISSAL_KEY) !== 'dismissed');
      } catch {
        setVisible(true);
      }
    });

    return () => window.cancelAnimationFrame(frame);
  }, []);

  const dismiss = useCallback(() => {
    try {
      window.localStorage.setItem(DISMISSAL_KEY, 'dismissed');
    } catch {
      // Ignore storage failures so the banner still closes for this view.
    }
    setVisible(false);
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-label="Christmas greeting from Verve"
      className="relative flex items-center justify-center gap-3 bg-primary px-10 py-2.5 text-center text-sm font-medium text-primary-foreground print:hidden"
    >
      <p className="leading-snug">
        <span aria-hidden="true">🎄 </span>
        Merry Christmas from Verve! Wishing you a peaceful holiday and a great semester ahead.
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss Christmas greeting"
        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-control p-1 text-primary-foreground/90 transition-colors hover:bg-primary-container hover:text-primary-foreground focus-ring"
      >
        <Icon name="close" className="text-[16px]" />
      </button>
    </div>
  );
}
