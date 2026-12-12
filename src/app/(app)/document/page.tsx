'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { DocumentPreview } from '@/components/DocumentPreview';
import { ExportShareDialog } from '@/components/ExportShareDialog';
import { Icon } from '@/components/Icon';
import { trackExportCompleted } from '@/lib/firebase/analytics';
import { readCoverDraft } from '@/lib/document/coverDraft';
import { exportAssignmentPdf, exportAssignmentWord } from '@/lib/document/export';
import { readLocalAssignment, writeLocalAssignment } from '@/lib/document/storage';
import { warmExportModules } from '@/lib/cover/warmExports';
import {
  cancelGuestExport,
  completeGuestExport,
  reserveGuestExport,
} from '@/lib/exports/guestClient';
import { pullRemoteAssignment, pushRemoteAssignment } from '@/lib/document/sync';
import {
  ASSIGNMENT_SECTIONS,
  emptyAssignment,
  type AssignmentDraft,
  type AssignmentSectionKey,
} from '@/lib/document/types';

const inputClass =
  'w-full min-w-0 bg-surface border border-outline-variant/30 rounded-control px-4 py-2.5 focus-ring focus:bg-surface-strong transition-all text-base';

const textareaClass = `${inputClass} min-h-36 resize-y`;

type SaveState = 'local' | 'synced' | 'syncing' | 'offline';

export default function DocumentPage() {
  const { user, loading: authLoading } = useAuth();
  const [isClient, setIsClient] = useState(false);
  const [draft, setDraft] = useState<AssignmentDraft>(emptyAssignment);
  const [mobileTab, setMobileTab] = useState<'editor' | 'preview'>('editor');
  const [exporting, setExporting] = useState<'pdf' | 'word' | null>(null);
  const [filename, setFilename] = useState('');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<'pdf' | 'word'>('pdf');
  const [exportError, setExportError] = useState<string | null>(null);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [exportedFile, setExportedFile] = useState<File | null>(null);
  const [showSurvey, setShowSurvey] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('local');
  const [hasCover, setHasCover] = useState(false);
  const skipNextPush = useRef(true);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const userId = user?.uid ?? null;

  useEffect(() => {
    setIsClient(true);
    warmExportModules();
    const local = readLocalAssignment();
    setDraft(local);
    setHasCover(Boolean(readCoverDraft()));
  }, []);

  useEffect(() => {
    if (authLoading || !userId) return;
    let cancelled = false;

    void fetch('/api/exports/survey', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) return;
        const result = (await response.json()) as { eligible?: boolean };
        if (!cancelled && result.eligible) {
          setShowSurvey(true);
          setShareDialogOpen(true);
        }
      })
      .catch((error: unknown) => {
        console.error('Could not check export survey eligibility', error);
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, userId]);

  useEffect(() => {
    if (!isClient || authLoading) return;
    if (!userId) {
      skipNextPush.current = true;
      return;
    }

    let cancelled = false;
    skipNextPush.current = true;

    (async () => {
      try {
        const remote = await pullRemoteAssignment(userId);
        if (cancelled) return;
        const local = readLocalAssignment();
        if (remote && remote.updatedAt > local.updatedAt) {
          setDraft(remote);
          writeLocalAssignment(remote);
        } else if (local.updatedAt >= (remote?.updatedAt ?? 0)) {
          await pushRemoteAssignment(userId, local);
        }
        if (!cancelled) setSaveState('synced');
      } catch {
        if (!cancelled) setSaveState('offline');
      } finally {
        skipNextPush.current = false;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, isClient, userId]);

  useEffect(() => {
    if (!isClient) return;
    writeLocalAssignment(draft);
    if (!userId) {
      setSaveState('local');
      return;
    }
    if (skipNextPush.current) return;

    setSaveState('syncing');
    const handle = window.setTimeout(() => {
      pushRemoteAssignment(userId, draft)
        .then(() => setSaveState('synced'))
        .catch(() => setSaveState('offline'));
    }, 800);

    return () => window.clearTimeout(handle);
  }, [draft, isClient, userId]);

  useEffect(() => {
    if (!exportMenuOpen) return;

    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!exportMenuRef.current?.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExportMenuOpen(false);
    };

    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [exportMenuOpen]);

  const updateDraft = (patch: Partial<AssignmentDraft>) => {
    setDraft((current) => ({ ...current, ...patch, updatedAt: Date.now() }));
  };

  const runExport = async (kind: 'pdf' | 'word') => {
    if (exporting) return;
    setExportError(null);

    if (authLoading) {
      setExportError('Checking your sign-in status. Please try again in a moment.');
      return;
    }

    if (draft.includeCover && !readCoverDraft()) {
      setExportError('Turn off “Add cover as page 1”, or fill in a cover first.');
      return;
    }

    setExporting(kind);
    setExportedFile(null);
    let guestReservationId: string | null = null;
    if (!user) {
      try {
        guestReservationId = await reserveGuestExport('document', kind);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Could not verify your free export.';
        setExportError(message);
        setExporting(null);
        return;
      }
    }

    let file: File;
    try {
      if (kind === 'pdf') {
        file = await exportAssignmentPdf(draft, filename);
      } else {
        file = await exportAssignmentWord(draft, filename);
      }
      if (file.size === 0) throw new Error('The exported file is empty. Check the assignment content and try again.');
    } catch (error) {
      console.error(error);
      if (guestReservationId) {
        try {
          await cancelGuestExport(guestReservationId);
        } catch (cancelError) {
          console.error('Could not release failed guest export reservation', cancelError);
        }
      }
      const offline = typeof navigator !== 'undefined' && !navigator.onLine;
      setExportError(
        error instanceof Error && (error.message.includes('cover') || error.message.includes('Add cover'))
          ? error.message
          : offline
            ? kind === 'pdf'
              ? 'Could not create the PDF offline. Open this page once while online, then try again.'
              : 'Could not create the Word file offline. Open this page once while online, then try again.'
            : error instanceof Error
              ? error.message
              : kind === 'pdf'
                ? 'Could not create the PDF. Check the preview and try again.'
                : 'Could not create the Word file. Check the preview and try again.',
      );
      setExporting(null);
      return;
    }

    setExportedFile(file);
    void trackExportCompleted('document', kind, Boolean(user));

    let shouldShowSurvey = false;
    if (guestReservationId) {
      try {
        await completeGuestExport(guestReservationId);
      } catch (error) {
        console.error('Guest export tracking failed', error);
        setExportError(
          'Your file was created, but its guest export could not be recorded. Keep this browser open and try again shortly.',
        );
      }
    } else {
      try {
        const response = await fetch('/api/exports/record', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'document', format: kind }),
        });
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as
            | { error?: string }
            | null;
          console.error('Export tracking failed', response.status);
          setExportError(
            payload?.error ?? 'Your file was created, but its usage could not be recorded.',
          );
        } else {
          const result = (await response.json()) as { showSurvey?: boolean };
          shouldShowSurvey = result.showSurvey === true;
        }
      } catch (error) {
        console.error('Export tracking failed', error);
        setExportError(
          'Your file was created, but the app server could not be reached to record usage. Check your connection and try again when the app is available.',
        );
      }
    }
    setExporting(null);
    setExportMenuOpen(false);
    setShowSurvey(shouldShowSurvey);
    setShareDialogOpen(true);
  };

  const saveLabel =
    saveState === 'synced'
      ? 'Saved to your account'
      : saveState === 'syncing'
        ? 'Saving to your account…'
        : saveState === 'offline'
          ? 'Saved on this device. Could not reach the cloud.'
          : 'Saved on this device';

  const exportButtons = (
    <div ref={exportMenuRef} className="relative flex flex-wrap items-center justify-end gap-2">
      <button
        type="button"
        onClick={() => {
          setShowSurvey(false);
          setExportedFile(null);
          setShareDialogOpen(true);
        }}
        className="bg-surface-strong text-foreground border border-outline-variant/30 px-3 sm:px-4 py-2 rounded-control text-sm font-bold flex items-center gap-2 hover:bg-surface transition-colors shadow-soft focus-ring"
      >
        <Icon name="share" className="text-[18px]" />
        Share
      </button>
      <button
        type="button"
        onClick={() => setExportMenuOpen((open) => !open)}
        disabled={exporting !== null}
        className="bg-primary text-primary-foreground px-3 sm:px-4 py-2 rounded-control text-sm font-bold flex items-center gap-2 hover:opacity-90 transition-all shadow-soft disabled:opacity-60 focus-ring"
      >
        <Icon name="download" className="text-[18px]" />
        Export as
      </button>
      {exportMenuOpen ? (
        <div className="absolute right-0 top-full z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-container bg-surface-strong p-4 shadow-soft">
          <label className="block text-xs font-semibold uppercase tracking-wide text-secondary" htmlFor="assignment-export-format">
            Export as
          </label>
          <select
            id="assignment-export-format"
            className={`${inputClass} mt-2`}
            value={exportFormat}
            onChange={(event) => setExportFormat(event.target.value as 'pdf' | 'word')}
          >
            <option value="pdf">PDF</option>
            <option value="word">Word</option>
          </select>
          <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-secondary" htmlFor="assignment-export-filename">
            File name
          </label>
          <input
            id="assignment-export-filename"
            className={`${inputClass} mt-2`}
            type="text"
            placeholder="Optional custom name"
            value={filename}
            onChange={(event) => setFilename(event.target.value)}
          />
          <button
            type="button"
            onClick={() => runExport(exportFormat)}
            disabled={exporting !== null}
            className="mt-3 w-full rounded-control bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground shadow-soft hover:opacity-90 disabled:opacity-60 focus-ring"
          >
            {exporting ? 'Exporting…' : 'Export file'}
          </button>
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-col">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-foreground sm:text-3xl">Assignment</h1>
          <p className="mt-1 text-secondary text-sm sm:text-base">
            Write the paper here. Cover is optional — add it as page 1 only if you want it.
          </p>
          {isClient ? (
            <p className="mt-2 text-sm text-secondary">
              {saveLabel}
              {!user ? (
                <>
                  {' '}
                  <Link href="/signup?next=/document" className="font-medium text-primary focus-ring rounded-control">
                    Sign in to sync across devices
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
          {!user && isClient ? (
            <p className="mt-1 text-sm text-secondary">
              Try one free export without an account. Create an account for more.
            </p>
          ) : null}
        </div>
        <div className="hidden lg:block">{exportButtons}</div>
      </div>

      {exportError ? (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-control bg-error-container px-4 py-3 text-sm text-error">
          <div>
            <p>{exportError}</p>
            {exportError.includes('free export has been used') ||
            exportError.includes('guest export session expired') ? (
              <Link
                href="/signup?next=/document"
                className="mt-1 inline-block font-semibold text-primary underline focus-ring"
              >
                Create an account to continue
              </Link>
            ) : null}
          </div>
          <button type="button" className="shrink-0 font-medium focus-ring rounded-control" onClick={() => setExportError(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="lg:hidden mb-4 flex bg-surface p-1 rounded-xl shadow-sm border border-outline-variant/30 shrink-0">
        <button
          type="button"
          onClick={() => setMobileTab('editor')}
          className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors focus-ring ${
            mobileTab === 'editor' ? 'bg-surface-strong text-foreground shadow-sm' : 'text-secondary hover:text-foreground'
          }`}
        >
          Editor
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('preview')}
          className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors focus-ring ${
            mobileTab === 'preview' ? 'bg-surface-strong text-foreground shadow-sm' : 'text-secondary hover:text-foreground'
          }`}
        >
          Preview
        </button>
      </div>

      <div className="lg:hidden mb-4">{exportButtons}</div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:min-h-0">
        <section className={`w-full min-w-0 lg:w-5/12 flex-col gap-4 ${mobileTab === 'editor' ? 'flex' : 'hidden lg:flex'}`}>
          <form className="flex flex-col gap-4" onSubmit={(event) => event.preventDefault()}>
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-secondary" htmlFor="assignment-title">
                Title
              </label>
              <input
                id="assignment-title"
                className={inputClass}
                type="text"
                value={draft.title}
                onChange={(event) => updateDraft({ title: event.target.value })}
                placeholder="e.g. Individual Assignment 1"
              />
            </div>

            {ASSIGNMENT_SECTIONS.map((section) => (
              <div key={section.key} className="flex flex-col gap-1">
                <label className="text-sm font-medium text-secondary" htmlFor={`assignment-${section.key}`}>
                  {section.label}
                </label>
                <textarea
                  id={`assignment-${section.key}`}
                  className={textareaClass}
                  value={draft[section.key]}
                  onChange={(event) =>
                    updateDraft({ [section.key]: event.target.value } as Pick<AssignmentDraft, AssignmentSectionKey>)
                  }
                  placeholder={`Write the ${section.label.toLowerCase()}…`}
                />
              </div>
            ))}

            <label className="flex items-start gap-3 rounded-container border border-outline-variant/30 bg-surface p-4">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-primary focus-ring"
                checked={draft.includeCover}
                onChange={(event) => updateDraft({ includeCover: event.target.checked })}
              />
              <span>
                <span className="block text-sm font-medium text-foreground">Add cover as page 1</span>
                <span className="mt-1 block text-sm text-secondary">
                  Optional. Uses the cover you last edited.{' '}
                  {hasCover ? (
                    <Link href="/cover" className="font-medium text-primary focus-ring rounded-control">
                      Edit cover
                    </Link>
                  ) : (
                    <Link href="/cover" className="font-medium text-primary focus-ring rounded-control">
                      Make a cover first
                    </Link>
                  )}
                </span>
              </span>
            </label>
          </form>
        </section>

        <section className={`w-full min-w-0 lg:w-7/12 flex-col gap-4 ${mobileTab === 'preview' ? 'flex' : 'hidden lg:flex'}`}>
          <div className="hidden lg:flex justify-between items-center">
            <h2 className="text-sm font-semibold text-secondary uppercase tracking-wider">Preview</h2>
          </div>
          <div className="bg-surface rounded-container p-3 sm:p-6 flex justify-center overflow-x-hidden">
            <DocumentPreview draft={draft} />
          </div>
        </section>
      </div>
      {shareDialogOpen ? (
        <ExportShareDialog
          onClose={() => setShareDialogOpen(false)}
          exportedFile={exportedFile}
          showSurvey={showSurvey}
        />
      ) : null}
    </div>
  );
}
