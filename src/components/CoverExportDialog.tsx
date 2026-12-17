'use client';

import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';

export type CoverExportAction =
  | 'cover-pdf'
  | 'cover-word'
  | 'combined-pdf'
  | 'combined-word';

type ExportFormat = 'pdf' | 'word';

type CoverExportDialogProps = {
  hasImportedDocument: boolean;
  canExportCombinedPdf: boolean;
  exporting: ExportFormat | null;
  exportStage: 'creating' | 'recording' | null;
  error: string | null;
  notice: string | null;
  filename: string;
  shareFileReady: boolean;
  onFilenameChange: (filename: string) => void;
  onShareOptionsChange: () => void;
  onClose: () => void;
  onExport: (action: CoverExportAction, shareFile?: boolean) => Promise<boolean>;
  onShareFile: () => Promise<void>;
};

const optionClass =
  'flex min-h-14 items-center justify-between gap-3 rounded-control border border-outline-variant/40 bg-surface px-4 py-3 text-left text-sm font-semibold text-foreground hover:bg-secondary-container focus-ring disabled:cursor-not-allowed disabled:opacity-60';

export function CoverExportDialog({
  hasImportedDocument,
  canExportCombinedPdf,
  exporting,
  exportStage,
  error,
  notice,
  filename,
  shareFileReady,
  onFilenameChange,
  onShareOptionsChange,
  onClose,
  onExport,
  onShareFile,
}: CoverExportDialogProps) {
  const [shareFormat, setShareFormat] = useState<ExportFormat>('pdf');
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !exporting) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exporting, onClose]);

  async function handleExport(action: CoverExportAction, shareFile = false) {
    setStatus(null);
    if (await onExport(action, shareFile)) {
      setStatus('Your file is ready.');
    }
  }

  const effectiveShareFormat =
    hasImportedDocument && !canExportCombinedPdf ? 'word' : shareFormat;
  const shareAction: CoverExportAction = hasImportedDocument
    ? effectiveShareFormat === 'pdf'
      ? 'combined-pdf'
      : 'combined-word'
    : shareFormat === 'pdf'
      ? 'cover-pdf'
      : 'cover-word';

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-foreground/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !exporting) onClose();
      }}
    >
      <section
        aria-labelledby="cover-export-dialog-title"
        aria-modal="true"
        aria-busy={Boolean(exporting)}
        className="my-auto max-h-[min(90vh,900px)] w-full max-w-xl overflow-y-auto rounded-container bg-surface-strong p-5 shadow-soft sm:p-7"
        role="dialog"
      >
        <header className="flex items-start justify-between gap-4">
          <div>
            {/* <p className="text-sm font-semibold text-primary">Export &amp; Share</p> */}
            <h2
              id="cover-export-dialog-title"
              className="mt-1 text-2xl font-semibold text-foreground"
            >
              Choose Export Option
            </h2>
            {/* <p className="mt-2 text-sm text-secondary">
              Choose the file you want to create or share.
            </p> */}
          </div>
          <button
            aria-label="Close export options"
            className="rounded-control p-2 text-secondary hover:bg-surface focus-ring disabled:opacity-60"
            disabled={Boolean(exporting)}
            onClick={onClose}
            type="button"
          >
            <Icon name="close" />
          </button>
        </header>

  <label className="mt-5 block text-sm font-medium text-foreground" htmlFor="cover-export-filename">
          File name <span className="font-normal text-secondary">(optional)</span>
          <input
            id="cover-export-filename"
            className="mt-1.5 w-full rounded-control border border-outline-variant/50 bg-surface px-3 py-2 text-foreground focus-ring"
            disabled={Boolean(exporting)}
            onChange={(event) => onFilenameChange(event.target.value)}
            placeholder="Use the assignment title"
            type="text"
            value={filename}
          />
        </label>
        
        <section className="mt-5">
          <h3 className="text-sm font-semibold text-foreground">Cover Page Only</h3>
          {/* <p className="mt-1 text-xs text-secondary">
            Export the cover page by itself.
          </p> */}
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <button
              className={optionClass}
              disabled={Boolean(exporting)}
              onClick={() => void handleExport('cover-pdf')}
              type="button"
            >
              <span><Icon name="picture_as_pdf" /> PDF</span>
              <span className="text-xs font-normal text-secondary">Cover page only</span>
            </button>
            <button
              className={optionClass}
              disabled={Boolean(exporting)}
              onClick={() => void handleExport('cover-word')}
              type="button"
            >
              <span><Icon name="description" /> Word (.docx)</span>
              <span className="text-xs font-normal text-secondary">Editable cover</span>
            </button>
          </div>
        </section>

        <section className="mt-5 border-t border-outline-variant/30 pt-5">
          <h3 className="text-sm font-semibold text-foreground">
            Cover Page + Assignment
          </h3>
          {hasImportedDocument ? (
            <>
              {/* <p className="mt-1 text-xs text-secondary">
                The cover page is added as an image. Assignment content remains editable in Word.
              </p> */}
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <button
                  className={optionClass}
                  disabled={Boolean(exporting) || !canExportCombinedPdf}
                  onClick={() => void handleExport('combined-pdf')}
                  type="button"
                >
                  <span><Icon name="picture_as_pdf" /> PDF</span>
                  <span className="text-xs font-normal text-secondary">Combined document</span>
                </button>
                <button
                  className={optionClass}
                  disabled={Boolean(exporting)}
                  onClick={() => void handleExport('combined-word')}
                  type="button"
                >
                  <span><Icon name="description" /> Word (.docx)</span>
                  <span className="text-xs font-normal text-secondary">Editable assignment</span>
                </button>
              </div>
              {!canExportCombinedPdf ? (
                <p className="mt-2 text-xs text-secondary">
                  Combined PDF conversion is being tested by the administrator. Combined Word export is available.
                </p>
              ) : null}
            </>
          ) : (
            <p className="mt-1 text-xs text-secondary">
              Import a Word assignment to enable combined exports.
            </p>
          )}
        </section>

        <section className="mt-5 border-t border-outline-variant/30 pt-5">
          <h3 className="text-sm font-semibold text-foreground">Share your document</h3>
          <p className="mt-1 text-xs text-secondary">
            Prepare the file first, then tap Share with another app to open your device&apos;s share sheet.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="min-w-36 flex-1 text-sm font-medium text-foreground">
              File type
              <select
                className="mt-1.5 w-full rounded-control border border-outline-variant/50 bg-surface px-3 py-2 text-foreground focus-ring"
                disabled={Boolean(exporting)}
                onChange={(event) => {
                  setShareFormat(event.target.value as ExportFormat);
                  setStatus(null);
                  onShareOptionsChange();
                }}
                value={effectiveShareFormat}
              >
                <option
                  disabled={hasImportedDocument && !canExportCombinedPdf}
                  value="pdf"
                >
                  PDF
                </option>
                <option value="word">Word (.docx)</option>
              </select>
            </label>
            <button
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-soft hover:opacity-90 focus-ring disabled:opacity-60"
              disabled={Boolean(exporting)}
              onClick={() => {
                if (shareFileReady) {
                  void onShareFile();
                } else {
                  void handleExport(shareAction, true);
                }
              }}
              type="button"
            >
              <Icon name="share" />
              {shareFileReady ? 'Share with another app' : 'Prepare to share'}
            </button>
          </div>
        </section>

        {exporting ? (
          <p className="mt-4 flex items-center gap-2 text-sm font-medium text-primary" role="status">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-r-transparent" />
            {exportStage === 'recording'
              ? 'Your file is ready. Finishing export…'
              : `Creating your ${exporting === 'pdf' ? 'PDF' : 'Word'} file…`}
          </p>
        ) : null}
        {status ? <p className="mt-4 text-sm text-secondary" role="status">{status}</p> : null}
        {notice ? <p className="mt-2 text-sm text-secondary" role="status">{notice}</p> : null}
        {error ? <p className="mt-3 text-sm text-error" role="alert">{error}</p> : null}

        <button
          className="mt-5 w-full rounded-control px-4 py-2 text-sm font-medium text-secondary hover:bg-surface focus-ring disabled:opacity-60"
          disabled={Boolean(exporting)}
          onClick={onClose}
          type="button"
        >
          Close
        </button>
      </section>
    </div>
  );
}
