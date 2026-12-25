'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/Icon';

const DISMISSAL_KEY = 'verve-whats-new-christmas-2026';

const updates = [
  {
    title: 'Custom filenames',
    description: 'Name exported cover pages your way.',
  },
  {
    title: 'Direct printing',
    description: 'Print directly, including at supported campus cafés.',
  },
  {
    title: 'Smart dropdowns',
    description: 'Pick modules, lecturers, dates, semesters, and academic years.',
  },
  {
    title: 'Cross-device continuity',
    description: 'Continue on another device without re-entering your details.',
  },
  {
    title: 'Improved group cover pages',
    description: 'Fixed large group covers spilling onto a second page.',
  },
];

export function WhatsNewModal({ autoOpen = true }: { autoOpen?: boolean }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!autoOpen) return;

    const frame = window.requestAnimationFrame(() => {
      try {
        setOpen(window.localStorage.getItem(DISMISSAL_KEY) !== 'dismissed');
      } catch (error) {
        console.error('Could not read the What’s New dismissal state', error);
        setOpen(true);
      }
    });

    return () => window.cancelAnimationFrame(frame);
  }, [autoOpen]);

  const dismiss = useCallback(() => {
    try {
      window.localStorage.setItem(DISMISSAL_KEY, 'dismissed');
    } catch (error) {
      console.error('Could not save the What’s New dismissal state', error);
    }
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return;

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };

    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [open, dismiss]);

  return (
    <>
      <button
        className="shrink-0 rounded-full border border-outline-variant/60 px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-surface focus-ring"
        onClick={() => setOpen(true)}
        type="button"
      >
        What&apos;s new
      </button>
      {open ? (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center overflow-hidden bg-foreground/60 p-3 sm:p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) dismiss();
          }}
        >
          <section
            aria-labelledby="whats-new-title"
            aria-modal="true"
            className="w-full max-w-3xl rounded-container bg-surface-strong p-5 shadow-soft sm:p-7"
            role="dialog"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-primary">What&apos;s new</p>
                <h2 id="whats-new-title" className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                  <span aria-hidden="true">🚀 </span>Verve just got better!
                </h2>
              </div>
              <button
                aria-label="Close updates"
                className="shrink-0 rounded-control p-2 text-secondary hover:bg-surface focus-ring"
                onClick={dismiss}
                type="button"
              >
                <Icon name="close" />
              </button>
            </div>

            <div className="mt-3 rounded-control border border-outline-variant/50 bg-surface px-4 py-3">
              <p className="text-sm font-semibold text-foreground">
                <span aria-hidden="true">🎄 </span>Merry Christmas from Verve!
              </p>
              <p className="mt-1 text-xs leading-relaxed text-secondary">
                Wishing all students a joyful holiday break and a smooth, successful semester ahead.
              </p>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-secondary">
              A new semester brings new assignments, projects, and deadlines. Verve makes creating
              your cover pages simpler and more convenient.
            </p>

            <h3 className="mt-4 text-sm font-bold text-foreground">Here&apos;s what&apos;s new:</h3>
            <ul className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {updates.map((update) => (
                <li className="flex gap-2 text-sm leading-snug text-secondary" key={update.title}>
                  <span aria-hidden="true" className="shrink-0 text-primary">✓</span>
                  <span>
                    <strong className="font-semibold text-foreground">{update.title}:</strong>{' '}
                    {update.description}
                  </span>
                </li>
              ))}
            </ul>

            <p className="mt-4 text-sm leading-relaxed text-secondary">
              Whether you&apos;re returning or joining Limkokwing for the first time, Verve is here
              to make preparing cover pages easier.
            </p>
            <p className="mt-3 text-base font-bold text-foreground">
              Create once. Save your way. Print with ease.
            </p>
            <p className="mt-2 text-sm text-secondary">
              Try Verve:{' '}
              <a
                href="https://getverve.vercel.app"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-primary underline underline-offset-2 focus-ring"
              >
                getverve.vercel.app
              </a>
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Link
                href="/cover"
                onClick={dismiss}
                className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-soft transition-colors hover:bg-primary-container focus-ring"
              >
                Create a cover
              </Link>
              <button
                className="rounded-full border border-outline-variant/60 px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-surface focus-ring"
                onClick={dismiss}
                type="button"
              >
                Maybe later
              </button>
            </div>
            <p className="mt-3 text-xs text-secondary">
              Verve — simpler assignment cover pages for students.
            </p>
          </section>
        </div>
      ) : null}
    </>
  );
}
