import {
  AlignmentType,
  BorderStyle,
  Document,
  HeightRule,
  ImageRun,
  LineRuleType,
  Packer,
  Paragraph,
  Table,
  TableBorders,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
  type FileChild,
  type IBorderOptions,
  type ITableCellBorders,
} from 'docx';
import {
  ATTESTATION_GROUP,
  ATTESTATION_INDIVIDUAL,
  buildCoverDocumentHtml,
  formatCoverDate,
  splitName,
} from './html';
import { A4_HEIGHT_PX, A4_WIDTH_PX, COVER_LOGO_PATH } from './types';
import type { CoverFormData, CoverType, GroupMember } from './types';
import { exportFilename } from '@/lib/exports/filename';
import {
  combineCoverWithImportedDocx,
  createEditableDocumentDocx,
  createDocumentHtmlWithContents,
  type ImportedDocumentPageSettings,
} from './importedDocument';

function coverFilename(formData: CoverFormData, ext: 'pdf' | 'docx', filename?: string): string {
  const raw = formData.assignmentTitle || 'Cover_Page';
  const fallback = `Verve_${raw.replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '_') || 'Cover_Page'}`;
  return exportFilename(filename, fallback, ext);
}

function unwrapDefault<T>(mod: { default?: T } | T): T {
  if (mod && typeof mod === 'object' && 'default' in mod && mod.default) {
    return mod.default;
  }
  return mod as T;
}

async function downloadBlob(blob: Blob, filename: string) {
  const fileSaver = unwrapDefault(await import('file-saver')) as
    | ((data: Blob, name: string) => void)
    | { saveAs?: (data: Blob, name: string) => void };

  const saveAs =
    typeof fileSaver === 'function'
      ? fileSaver
      : fileSaver?.saveAs;

  if (typeof saveAs === 'function') {
    saveAs(blob, filename);
    return;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadExportFile(file: File): Promise<void> {
  await downloadBlob(file, file.name);
}

async function waitForImages(doc: globalThis.Document): Promise<void> {
  const images = Array.from(doc.images);
  await Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete && img.naturalWidth > 0) {
            resolve();
            return;
          }
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
          window.setTimeout(done, 2500);
        }),
    ),
  );
}

async function mountCoverIframe(html: string): Promise<HTMLIFrameElement> {
  const iframe = document.createElement('iframe');
  iframe.setAttribute(
    'style',
    'position:fixed;left:-12000px;top:0;width:210mm;height:297mm;border:0;background:#fff;',
  );
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  if (!doc) {
    iframe.remove();
    throw new Error('Could not create the export document.');
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    iframe.onload = () => finish();
    try {
      doc.open();
      doc.write(html);
      doc.close();
    } catch (error) {
      reject(error);
      return;
    }

    if (doc.readyState === 'complete') finish();
    window.setTimeout(finish, 1500);
  });

  await waitForImages(doc);
  return iframe;
}

export async function captureCoverJpeg(params: {
  type: CoverType;
  formData: CoverFormData;
  groupMembers: GroupMember[];
}): Promise<string> {
  const logoSrc = `${window.location.origin}${COVER_LOGO_PATH}`;
  const html = buildCoverDocumentHtml({ ...params, logoSrc });
  const iframe = await mountCoverIframe(html);

  try {
    const html2canvasMod = await import('html2canvas');
    const html2canvas = unwrapDefault(html2canvasMod);

    const target = iframe.contentDocument?.querySelector('.verve-cover') ?? iframe.contentDocument?.body;
    if (!target) {
      throw new Error('Could not find the cover page to export.');
    }

    const canvas = await html2canvas(target as HTMLElement, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      width: A4_WIDTH_PX,
      height: A4_HEIGHT_PX,
      windowWidth: A4_WIDTH_PX,
      windowHeight: A4_HEIGHT_PX,
      logging: false,
      scrollX: 0,
      scrollY: 0,
    });

    return canvas.toDataURL('image/jpeg', 0.98);
  } finally {
    iframe.remove();
  }
}

export async function exportCoverPdf(params: {
  type: CoverType;
  formData: CoverFormData;
  groupMembers: GroupMember[];
  filename?: string;
  download?: boolean;
}): Promise<File> {
  const image = await captureCoverJpeg(params);
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  pdf.addImage(image, 'JPEG', 0, 0, 210, 297);
  const filename = coverFilename(params.formData, 'pdf', params.filename);
  const file = new File([pdf.output('blob')], filename, { type: 'application/pdf' });
  if (params.download !== false) await downloadBlob(file, filename);
  return file;
}

async function createDocumentPdfFile(params: {
  html: string;
  originalDocument?: File;
  preserveOriginalDocument?: boolean;
  title: string;
  pageSettings: ImportedDocumentPageSettings;
  tocDepth: number;
  tocPageNumbers?: number[];
  coverImage?: string;
  filename: string;
  download?: boolean;
}): Promise<File> {
  const contents = createDocumentHtmlWithContents(
    params.html,
    params.tocDepth,
    params.tocPageNumbers ?? [],
  );
  const parsed = new DOMParser().parseFromString(contents.html, 'text/html');
  for (const pageBreak of Array.from(parsed.body.querySelectorAll('[data-page-break]'))) {
    pageBreak.textContent = '';
  }

  const contentsSection = parsed.body.querySelector('.verve-generated-table-of-contents');
  if (contentsSection) {
    for (const item of Array.from(contentsSection.querySelectorAll('p'))) {
      const tab = Array.from(item.querySelectorAll('span')).find((span) =>
        span.textContent?.includes('VERVE_TOC_TAB'),
      );
      if (!tab) continue;
      tab.textContent = '';
      tab.className = 'verve-pdf-toc-leader';
      item.style.display = 'flex';
      item.style.alignItems = 'baseline';
      item.style.gap = '0.5rem';
      const link = item.querySelector('a');
      if (link) link.style.textDecoration = 'none';
    }
  }

  if (
    params.originalDocument &&
    params.preserveOriginalDocument &&
    params.coverImage
  ) {
    return renderOriginalDocumentPdf({
      originalDocument: params.originalDocument,
      title: params.title,
      coverImage: params.coverImage,
      generatedContentsHtml: contentsSection?.outerHTML,
      pageSettings: params.pageSettings,
      filename: params.filename,
      download: params.download,
    });
  }

  const pageWidthMm = params.pageSettings.width / 56.692913;
  const pageHeightMm = params.pageSettings.height / 56.692913;
  const margins = {
    top: params.pageSettings.margins.top / 56.692913,
    right: params.pageSettings.margins.right / 56.692913,
    bottom: params.pageSettings.margins.bottom / 56.692913,
    left: params.pageSettings.margins.left / 56.692913,
  };
  const contentWidthMm = pageWidthMm - margins.left - margins.right;
  const contentHeightMm = pageHeightMm - margins.top - margins.bottom;
  const target = document.createElement('div');
  target.setAttribute('aria-hidden', 'true');
  target.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    'z-index:0',
    'pointer-events:none',
    `width:${contentWidthMm}mm`,
    'background:#fff',
  ].join(';');

  const style = parsed.createElement('style');
  style.textContent = `
    .verve-generated-table-of-contents { margin: 0 0 1rem; }
    .verve-generated-table-of-contents h1 { margin: 0 0 1rem; font-size: 18pt; }
    .verve-generated-table-of-contents p { margin: 0 0 0.5rem; }
    .verve-generated-table-of-contents a { color: inherit; }
    .verve-pdf-toc-leader { flex: 1; min-width: 1rem; border-bottom: 1px dashed #666; }
    [data-page-break] { display: block; height: 0; margin: 0; }
    h1, h2, h3, h4, h5, h6, img:not(.verve-pdf-cover-image), table, tr { break-inside: avoid; page-break-inside: avoid; }
    img { max-width: 100%; height: auto; }
  `;
  target.appendChild(style);
  target.insertAdjacentHTML('beforeend', parsed.body.innerHTML);
  document.body.appendChild(target);

  try {
    await waitForImages(document);
    const pdfPageHeightPx = (contentHeightMm * 96) / 25.4;
    const targetTop = target.getBoundingClientRect().top;
    for (const pageBreak of Array.from(
      target.querySelectorAll<HTMLElement>('[data-page-break]'),
    )) {
      const pageBreakTop = pageBreak.getBoundingClientRect().top - targetTop;
      const remainder = pageBreakTop % pdfPageHeightPx;
      const gap =
        remainder < 1 || pdfPageHeightPx - remainder < 1
          ? 0
          : pdfPageHeightPx - remainder;
      pageBreak.style.height = `${gap}px`;
    }

    const renderScale = 2;
    const contentWidthPx = Math.ceil((contentWidthMm * 96) / 25.4);
    const { default: html2canvasModule } = await import('html2canvas');
    const html2canvas = unwrapDefault(html2canvasModule);
    const canvas = await html2canvas(target, {
      scale: renderScale,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      width: contentWidthPx,
      height: Math.max(target.scrollHeight, Math.ceil(pdfPageHeightPx)),
      windowWidth: contentWidthPx,
      windowHeight: Math.max(target.scrollHeight, Math.ceil(pdfPageHeightPx)),
      scrollX: 0,
      scrollY: 0,
    });
    if (canvas.width === 0 || canvas.height === 0) {
      throw new Error('Could not render the imported assignment for PDF export.');
    }

    const { jsPDF } = await import('jspdf');
    const orientation = pageWidthMm > pageHeightMm ? 'landscape' : 'portrait';
    const pdf = new jsPDF({
      unit: 'mm',
      format: params.coverImage ? 'a4' : [pageWidthMm, pageHeightMm],
      orientation: params.coverImage ? 'portrait' : orientation,
    });
    if (params.coverImage) {
      pdf.addImage(params.coverImage, 'JPEG', 0, 0, 210, 297);
    }

    const pageCanvasHeight = Math.max(1, Math.ceil(pdfPageHeightPx * renderScale));
    const trailingPixels = canvas.height % pageCanvasHeight;
    const renderedContentHeight = Math.max(
      1,
      canvas.height - (trailingPixels <= 2 ? trailingPixels : 0),
    );
    const pageCount = Math.max(
      1,
      Math.ceil(renderedContentHeight / pageCanvasHeight),
    );
    for (let index = 0; index < pageCount; index += 1) {
      if (params.coverImage || index > 0) {
        pdf.addPage([pageWidthMm, pageHeightMm], orientation);
      }

      const sourceY = index * pageCanvasHeight;
      const sourceHeight = Math.min(
        pageCanvasHeight,
        renderedContentHeight - sourceY,
      );
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = canvas.width;
      pageCanvas.height = sourceHeight;
      const context = pageCanvas.getContext('2d');
      if (!context) {
        throw new Error('Could not prepare an assignment PDF page.');
      }
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      context.drawImage(
        canvas,
        0,
        sourceY,
        canvas.width,
        sourceHeight,
        0,
        0,
        canvas.width,
        sourceHeight,
      );
      const pageContentHeightMm =
        (sourceHeight / renderScale) * (25.4 / 96);
      pdf.addImage(
        pageCanvas.toDataURL('image/jpeg', 0.98),
        'JPEG',
        margins.left,
        margins.top,
        contentWidthMm,
        pageContentHeightMm,
      );
      const pageNumber = pdf.getNumberOfPages();
      pdf.setPage(pageNumber);
      pdf.setFontSize(9);
      pdf.setTextColor(100);
      pdf.text(
        String(pageNumber),
        pageWidthMm / 2,
        pageHeightMm - margins.bottom / 2,
        { align: 'center' },
      );
    }

    pdf.setProperties({
      title: params.title,
      subject: 'Edited assignment document',
    });
    const file = new File([pdf.output('blob')], params.filename, {
      type: 'application/pdf',
    });
    if (params.download !== false) await downloadBlob(file, params.filename);
    return file;
  } finally {
    target.remove();
  }
}

async function renderOriginalDocumentPdf(params: {
  originalDocument: File;
  title: string;
  coverImage: string;
  generatedContentsHtml?: string;
  pageSettings: ImportedDocumentPageSettings;
  filename: string;
  download?: boolean;
}): Promise<File> {
  const surface = document.createElement('div');
  surface.id = 'verve-pdf-render-surface';
  surface.style.cssText =
    'position:fixed;left:0;top:0;z-index:0;opacity:0;pointer-events:none;width:max-content;background:#fff;';
  const styles = document.createElement('div');
  const body = document.createElement('div');
  surface.append(styles, body);
  document.body.appendChild(surface);

  try {
    const { renderAsync } = await import('docx-preview');
    await renderAsync(params.originalDocument, body, styles, {
      className: 'verve-docx',
      breakPages: true,
      ignoreLastRenderedPageBreak: false,
      useBase64URL: true,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
    });
    await waitForImages(body.ownerDocument);

    const pages = Array.from(
      body.querySelectorAll<HTMLElement>('section.verve-docx'),
    );
    if (pages.length === 0) {
      throw new Error('Could not render pages from the imported Word document.');
    }

    const { default: html2canvasModule } = await import('html2canvas');
    const html2canvas = unwrapDefault(html2canvasModule);
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    pdf.addImage(params.coverImage, 'JPEG', 0, 0, 210, 297);

    if (params.generatedContentsHtml) {
      const pageWidthMm = params.pageSettings.width / 56.692913;
      const pageHeightMm = params.pageSettings.height / 56.692913;
      const margins = {
        top: params.pageSettings.margins.top / 56.692913,
        right: params.pageSettings.margins.right / 56.692913,
        bottom: params.pageSettings.margins.bottom / 56.692913,
        left: params.pageSettings.margins.left / 56.692913,
      };
      const contentWidthMm = pageWidthMm - margins.left - margins.right;
      const contentHeightMm = pageHeightMm - margins.top - margins.bottom;
      const tocTarget = document.createElement('div');
      tocTarget.id = 'verve-pdf-toc-surface';
      tocTarget.style.cssText = [
        'position:fixed',
        'left:0',
        'top:0',
        'z-index:0',
        'opacity:0',
        'pointer-events:none',
        `width:${contentWidthMm}mm`,
        'background:#fff',
      ].join(';');
      const tocStyle = document.createElement('style');
      tocStyle.textContent = `
        .verve-generated-table-of-contents { margin: 0 0 1rem; }
        .verve-generated-table-of-contents h1 { margin: 0 0 1rem; font-size: 18pt; }
        .verve-generated-table-of-contents p { margin: 0 0 0.5rem; }
        .verve-generated-table-of-contents a { color: inherit; }
        .verve-pdf-toc-leader { flex: 1; min-width: 1rem; border-bottom: 1px dashed #666; }
      `;
      tocTarget.appendChild(tocStyle);
      tocTarget.insertAdjacentHTML('beforeend', params.generatedContentsHtml);
      surface.appendChild(tocTarget);
      await waitForImages(tocTarget.ownerDocument);
      const tocWidthPx = Math.ceil((contentWidthMm * 96) / 25.4);
      const tocCanvas = await html2canvas(tocTarget, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        width: tocWidthPx,
        height: Math.max(tocTarget.scrollHeight, 1),
        windowWidth: tocWidthPx,
        windowHeight: Math.max(tocTarget.scrollHeight, 1),
        scrollX: 0,
        scrollY: 0,
        onclone: (clonedDocument) => {
          const clonedSurface = clonedDocument.getElementById(surface.id);
          if (clonedSurface) clonedSurface.style.opacity = '1';
          const clone = clonedDocument.getElementById(tocTarget.id);
          if (clone) clone.style.opacity = '1';
        },
      });
      if (tocCanvas.width === 0 || tocCanvas.height === 0) {
        throw new Error('Could not render the generated table of contents.');
      }

      const pageContentHeight = Math.max(
        1,
        Math.ceil((contentHeightMm * 96 * 2) / 25.4),
      );
      const tocPageCount = Math.max(
        1,
        Math.ceil(tocCanvas.height / pageContentHeight),
      );
      const orientation = pageWidthMm > pageHeightMm ? 'landscape' : 'portrait';
      for (let index = 0; index < tocPageCount; index += 1) {
        pdf.addPage([pageWidthMm, pageHeightMm], orientation);
        const sourceY = index * pageContentHeight;
        const sourceHeight = Math.min(
          pageContentHeight,
          tocCanvas.height - sourceY,
        );
        const tocPage = document.createElement('canvas');
        tocPage.width = tocCanvas.width;
        tocPage.height = sourceHeight;
        const context = tocPage.getContext('2d');
        if (!context) {
          throw new Error('Could not prepare a table-of-contents PDF page.');
        }
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, tocPage.width, tocPage.height);
        context.drawImage(
          tocCanvas,
          0,
          sourceY,
          tocCanvas.width,
          sourceHeight,
          0,
          0,
          tocCanvas.width,
          sourceHeight,
        );
        pdf.addImage(
          tocPage.toDataURL('image/jpeg', 0.98),
          'JPEG',
          margins.left,
          margins.top,
          contentWidthMm,
          (sourceHeight * 25.4) / (96 * 2),
        );
      }
      tocTarget.remove();
    }

    for (const page of pages) {
      const bounds = page.getBoundingClientRect();
      const pageWidthPx = Math.ceil(bounds.width);
      const pageHeightPx = Math.ceil(bounds.height);
      if (pageWidthPx < 1 || pageHeightPx < 1) {
        throw new Error('The imported Word document contains an empty page.');
      }

      const minHeight = Number.parseFloat(window.getComputedStyle(page).minHeight);
      const physicalPageHeight =
        Number.isFinite(minHeight) && minHeight > 0
          ? Math.min(bounds.height, minHeight)
          : bounds.height;
      page.style.boxShadow = 'none';

      const canvas = await html2canvas(page, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        width: pageWidthPx,
        height: pageHeightPx,
        windowWidth: pageWidthPx,
        windowHeight: pageHeightPx,
        scrollX: 0,
        scrollY: 0,
        onclone: (clonedDocument) => {
          const clonedSurface = clonedDocument.getElementById(surface.id);
          if (clonedSurface) clonedSurface.style.opacity = '1';
        },
      });
      if (canvas.width === 0 || canvas.height === 0) {
        throw new Error('Could not capture an imported Word document page.');
      }

      const pageWidthMm = (bounds.width * 25.4) / 96;
      const pageHeightMm = (physicalPageHeight * 25.4) / 96;
      const orientation = pageWidthMm > pageHeightMm ? 'landscape' : 'portrait';
      const sourcePageHeight = Math.max(1, Math.ceil(physicalPageHeight * 2));
      const trailingPixels = canvas.height % sourcePageHeight;
      const renderedHeight =
        trailingPixels <= 2 ? canvas.height - trailingPixels : canvas.height;
      const sliceCount = Math.max(1, Math.ceil(renderedHeight / sourcePageHeight));

      for (let slice = 0; slice < sliceCount; slice += 1) {
        if (params.coverImage || slice > 0 || page !== pages[0]) {
          pdf.addPage([pageWidthMm, pageHeightMm], orientation);
        }

        const sourceY = slice * sourcePageHeight;
        const sourceHeight = Math.min(sourcePageHeight, renderedHeight - sourceY);
        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = canvas.width;
        pageCanvas.height = sourceHeight;
        const context = pageCanvas.getContext('2d');
        if (!context) {
          throw new Error('Could not prepare an imported Word PDF page.');
        }
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        context.drawImage(
          canvas,
          0,
          sourceY,
          canvas.width,
          sourceHeight,
          0,
          0,
          canvas.width,
          sourceHeight,
        );
        pdf.addImage(
          pageCanvas.toDataURL('image/jpeg', 0.98),
          'JPEG',
          0,
          0,
          pageWidthMm,
          (sourceHeight * 25.4) / (96 * 2),
        );
      }
    }

    pdf.setProperties({
      title: params.title,
      subject: 'Imported assignment document',
    });
    const file = new File([pdf.output('blob')], params.filename, {
      type: 'application/pdf',
    });
    if (params.download !== false) await downloadBlob(file, params.filename);
    return file;
  } finally {
    surface.remove();
  }
}

export async function exportEditedDocumentPdf(params: {
  html: string;
  title: string;
  pageSettings: ImportedDocumentPageSettings;
  tocDepth: number;
  tocPageNumbers?: number[];
  download?: boolean;
}): Promise<File> {
  return createDocumentPdfFile({
    ...params,
    filename: exportFilename(params.title, 'Edited_Document', 'pdf'),
  });
}

async function exportOriginalDocumentWithCover(params: {
  type: CoverType;
  formData: CoverFormData;
  groupMembers: GroupMember[];
  documentFile: File;
  documentTitle: string;
  filename: string;
  reservationId?: string;
  download?: boolean;
}): Promise<File> {
  const coverFile = await exportCoverPdf({
    type: params.type,
    formData: params.formData,
    groupMembers: params.groupMembers,
    download: false,
  });
  const ticketResponse = await fetch('/api/exports/conversion-ticket', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(
      params.reservationId ? { reservationId: params.reservationId } : {},
    ),
  });
  const ticketContentType = ticketResponse.headers.get('content-type') ?? '';
  if (!ticketContentType.includes('application/json')) {
    throw new Error(
      'The document conversion service returned an unexpected response. Try again later.',
    );
  }
  const ticket = (await ticketResponse.json()) as {
    token?: string;
    converterUrl?: string;
    error?: string;
  };
  if (!ticketResponse.ok || !ticket.token || !ticket.converterUrl) {
    throw new Error(ticket.error ?? 'Could not authorize document conversion.');
  }

  const formData = new FormData();
  formData.append('document', params.documentFile, params.documentFile.name);
  formData.append('cover', coverFile, coverFile.name);
  const response = await fetch(ticket.converterUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ticket.token}` },
    body: formData,
  });
  if (!response.ok) {
    const contentType = response.headers.get('content-type') ?? '';
    const payload = contentType.includes('application/json')
      ? ((await response.json()) as { error?: string })
      : null;
    throw new Error(payload?.error ?? 'Could not convert the imported Word document.');
  }
  if (!(response.headers.get('content-type') ?? '').includes('application/pdf')) {
    throw new Error('The document conversion service did not return a PDF.');
  }

  const pdf = await response.blob();
  if (pdf.size === 0) {
    throw new Error('The document conversion service returned an empty PDF.');
  }
  const file = new File([pdf], params.filename, { type: 'application/pdf' });
  if (params.download !== false) await downloadExportFile(file);
  return file;
}

export async function exportCoverAndImportedDocumentPdf(params: {
  type: CoverType;
  formData: CoverFormData;
  groupMembers: GroupMember[];
  documentFile: File;
  preserveOriginalDocument?: boolean;
  documentHtml: string;
  documentTitle: string;
  pageSettings: ImportedDocumentPageSettings;
  tocDepth: number;
  tocPageNumbers?: number[];
  filename?: string;
  reservationId?: string;
  download?: boolean;
}): Promise<File> {
  const filename = coverFilename(params.formData, 'pdf', params.filename).replace(
    /\.pdf$/i,
    '_With_Document.pdf',
  );
  if (params.preserveOriginalDocument) {
    return exportOriginalDocumentWithCover({
      type: params.type,
      formData: params.formData,
      groupMembers: params.groupMembers,
      documentFile: params.documentFile,
      documentTitle: params.documentTitle,
      filename,
      reservationId: params.reservationId,
      download: params.download,
    });
  }

  const coverImage = await captureCoverJpeg(params);
  return createDocumentPdfFile({
    html: params.documentHtml,
    originalDocument: params.documentFile,
    preserveOriginalDocument: params.preserveOriginalDocument,
    title: params.documentTitle,
    pageSettings: params.pageSettings,
    tocDepth: params.tocDepth,
    tocPageNumbers: params.tocPageNumbers,
    coverImage,
    filename,
    download: params.download,
  });
}

const noneBorder: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const ghostBorder: IBorderOptions = { style: BorderStyle.SINGLE, size: 1, color: 'FFFFFF' };
const dashedBorder: IBorderOptions = { style: BorderStyle.DASHED, size: 4, color: '000000' };
const solidBorder: IBorderOptions = { style: BorderStyle.SINGLE, size: 8, color: '000000' };
const courseRule: IBorderOptions = { style: BorderStyle.SINGLE, size: 24, color: '000000' };
const hairline: IBorderOptions = { style: BorderStyle.SINGLE, size: 4, color: '000000' };

const ghostTableBorders = {
  top: ghostBorder,
  bottom: ghostBorder,
  left: ghostBorder,
  right: ghostBorder,
  insideHorizontal: ghostBorder,
  insideVertical: ghostBorder,
};

const ghostCellBorders: ITableCellBorders = {
  top: ghostBorder,
  bottom: ghostBorder,
  left: ghostBorder,
  right: ghostBorder,
};

const PAGE_CONTENT_DXA = 9026;
const LABEL_DXA = 2740;
const COLON_DXA = 260;
const VALUE_DXA = PAGE_CONTENT_DXA - LABEL_DXA - COLON_DXA;

const FONT = 'Tahoma';
const SIZE_BODY = 20;
const SIZE_FACULTY = 27;
const SIZE_COURSE = 32;
const LINE_1_5 = { line: 360, lineRule: LineRuleType.AUTO } as const;

async function loadLogo(): Promise<{ data: ArrayBuffer; width: number; height: number } | null> {
  try {
    const response = await fetch(COVER_LOGO_PATH);
    if (!response.ok) return null;
    const data = await response.arrayBuffer();
    const url = URL.createObjectURL(new Blob([data]));
    const size = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () => {
        resolve({ width: img.naturalWidth || 280, height: img.naturalHeight || 90 });
        URL.revokeObjectURL(url);
      };
      img.onerror = () => {
        resolve({ width: 280, height: 90 });
        URL.revokeObjectURL(url);
      };
      img.src = url;
    });
    const height = 120;
    const width = Math.round((size.width / size.height) * height) || 320;
    return { data, width, height };
  } catch {
    return null;
  }
}

function bodyParagraph(text: string, extra?: { bold?: boolean; after?: number; before?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType] }) {
  return new Paragraph({
    spacing: { ...LINE_1_5, before: extra?.before, after: extra?.after },
    alignment: extra?.align,
    children: [new TextRun({ text, font: FONT, size: SIZE_BODY, bold: extra?.bold })],
  });
}

function hiddenCell(width: number, paragraph: Paragraph, extra?: { margins?: { top: number; bottom: number; left: number; right: number } }) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    borders: ghostCellBorders,
    margins: extra?.margins ?? { top: 0, bottom: 0, left: 0, right: 0 },
    children: [paragraph],
  });
}

function detailsTable(rows: { label: string; value: string }[]) {
  return new Table({
    width: { size: PAGE_CONTENT_DXA, type: WidthType.DXA },
    columnWidths: [LABEL_DXA, COLON_DXA, VALUE_DXA],
    layout: TableLayoutType.FIXED,
    borders: ghostTableBorders,
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    rows: rows.map(
      (row) =>
        new TableRow({
          children: [
            hiddenCell(LABEL_DXA, bodyParagraph(row.label, { bold: true })),
            hiddenCell(COLON_DXA, bodyParagraph(':')),
            hiddenCell(VALUE_DXA, bodyParagraph(row.value), {
              margins: { top: 0, bottom: 0, left: 80, right: 0 },
            }),
          ],
        }),
    ),
  });
}

function courseTable(text: string) {
  return new Table({
    width: { size: PAGE_CONTENT_DXA, type: WidthType.DXA },
    columnWidths: [PAGE_CONTENT_DXA],
    layout: TableLayoutType.FIXED,
    borders: {
      top: courseRule,
      bottom: courseRule,
      left: ghostBorder,
      right: ghostBorder,
      insideHorizontal: ghostBorder,
      insideVertical: ghostBorder,
    },
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: PAGE_CONTENT_DXA, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            borders: {
              top: courseRule,
              bottom: courseRule,
              left: ghostBorder,
              right: ghostBorder,
            },
            margins: { top: 216, bottom: 216, left: 0, right: 0 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: {
                  before: 0,
                  after: 0,
                  line: 340,
                  lineRule: LineRuleType.EXACT,
                },
                children: [new TextRun({ text, font: FONT, size: SIZE_COURSE, bold: true })],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function signatureTable(label: string) {
  const leftWidth = 5600;
  const rightWidth = PAGE_CONTENT_DXA - leftWidth;
  return new Table({
    width: { size: PAGE_CONTENT_DXA, type: WidthType.DXA },
    columnWidths: [leftWidth, rightWidth],
    layout: TableLayoutType.FIXED,
    borders: ghostTableBorders,
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    rows: [
      new TableRow({
        children: [
          hiddenCell(leftWidth, bodyParagraph(label, { before: 20, after: 20 })),
          hiddenCell(rightWidth, bodyParagraph('Date:', { before: 20, after: 20 })),
        ],
      }),
    ],
  });
}

function headerCell(text: string) {
  return new TableCell({
    shading: { fill: '000000' },
    verticalAlign: VerticalAlign.CENTER,
    borders: { top: hairline, bottom: hairline, left: hairline, right: hairline },
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: LINE_1_5,
        children: [new TextRun({ text, font: FONT, size: SIZE_BODY, bold: true, color: 'FFFFFF' })],
      }),
    ],
  });
}

function memberCell(text: string, center = false) {
  return new TableCell({
    borders: { top: hairline, bottom: hairline, left: hairline, right: hairline },
    children: [
      new Paragraph({
        alignment: center ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: LINE_1_5,
        children: [new TextRun({ text, font: FONT, size: SIZE_BODY })],
      }),
    ],
  });
}

export async function buildCoverWordChildren(params: {
  type: CoverType;
  formData: CoverFormData;
  groupMembers: GroupMember[];
}): Promise<FileChild[]> {
  const { type, formData, groupMembers } = params;
  const logo = await loadLogo();
  const children: FileChild[] = [];

  if (logo) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 160 },
        children: [
          new ImageRun({
            type: 'jpg',
            data: logo.data,
            transformation: { width: logo.width, height: logo.height },
            altText: {
              title: 'University logo',
              description: 'Limkokwing University of Creative Technology Sierra Leone',
              name: 'LUCT logo',
            },
          }),
        ],
      }),
    );
  }

  if (formData.faculty.trim()) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { ...LINE_1_5, after: 160 },
        children: [new TextRun({ text: formData.faculty.toUpperCase(), font: FONT, size: SIZE_FACULTY, bold: true })],
      }),
    );
  }

  const courseLine = `${formData.courseCode}: ${formData.courseTitle}`.toUpperCase();
  children.push(courseTable(courseLine));
  children.push(new Paragraph({ spacing: { after: 160 }, children: [] }));

  const lecturerLabel = type === 'Group' ? 'Lecturer' : 'Lecturer/Examiner';
  const detailRows = [
    { label: 'Title', value: formData.assignmentTitle },
    { label: 'Issue Date', value: formatCoverDate(formData.issueDate) },
    { label: 'Due Date', value: formatCoverDate(formData.dueDate) },
    { label: lecturerLabel, value: formData.lecturer },
    ...(type === 'Individual'
      ? [
          { label: 'Name of Student', value: formData.studentName },
          { label: 'Student ID No.', value: formData.studentId },
        ]
      : []),
    { label: 'Class', value: formData.className },
    { label: 'Semester/Year', value: formData.semester },
  ];
  children.push(detailsTable(detailRows));

  if (type === 'Individual') {
    children.push(
      new Paragraph({
        spacing: { ...LINE_1_5, before: 80, after: 80 },
        alignment: AlignmentType.JUSTIFIED,
        children: [new TextRun({ text: ATTESTATION_INDIVIDUAL, font: FONT, size: SIZE_BODY })],
      }),
    );
    children.push(signatureTable("Student's Signature :"));
  } else {
    children.push(
      new Paragraph({
        spacing: { ...LINE_1_5, before: 160, after: 60 },
        children: [
          new TextRun({
            text: 'Academic Honesty Policy Statement',
            font: FONT,
            size: SIZE_BODY,
            bold: true,
            underline: {},
          }),
        ],
      }),
    );
    children.push(
      new Paragraph({
        spacing: { ...LINE_1_5, after: 80 },
        alignment: AlignmentType.JUSTIFIED,
        children: [new TextRun({ text: ATTESTATION_GROUP, font: FONT, size: SIZE_BODY })],
      }),
    );
    children.push(signatureTable("Student's Signature:"));

    const colNum = 500;
    const colName = 2500;
    const colSurname = 2200;
    const colId = 1800;
    const colSign = PAGE_CONTENT_DXA - colNum - colName - colSurname - colId;

    children.push(
      new Table({
        width: { size: PAGE_CONTENT_DXA, type: WidthType.DXA },
        columnWidths: [colNum, colName, colSurname, colId, colSign],
        layout: TableLayoutType.FIXED,
        borders: {
          top: hairline,
          bottom: hairline,
          left: hairline,
          right: hairline,
          insideHorizontal: hairline,
          insideVertical: hairline,
        },
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              headerCell(''),
              headerCell('NAME'),
              headerCell('SURNAME'),
              headerCell('ID'),
              headerCell('SIGN'),
            ],
          }),
          ...groupMembers.map((member, index) => {
            const { name, surname } = splitName(member.name);
            return new TableRow({
              children: [
                memberCell(String(index + 1), true),
                memberCell(name),
                memberCell(surname),
                memberCell(member.id),
                memberCell(''),
              ],
            });
          }),
        ],
      }),
    );
  }

  const blankLines = Array.from({ length: 6 }, () =>
    new Paragraph({ spacing: LINE_1_5, children: [new TextRun({ text: ' ' })] }),
  );
  const leftWidth = 5867;
  const rightWidth = PAGE_CONTENT_DXA - leftWidth;

  children.push(
    new Paragraph({ spacing: { before: 40, after: 0 }, children: [] }),
    new Table({
      width: { size: PAGE_CONTENT_DXA, type: WidthType.DXA },
      columnWidths: [leftWidth, rightWidth],
      layout: TableLayoutType.FIXED,
      borders: TableBorders.NONE,
      rows: [
        new TableRow({
          cantSplit: true,
          height: { value: 2450, rule: HeightRule.ATLEAST },
          children: [
            new TableCell({
              width: { size: leftWidth, type: WidthType.DXA },
              verticalAlign: VerticalAlign.TOP,
              borders: { top: solidBorder, bottom: solidBorder, left: solidBorder, right: solidBorder },
              margins: { top: 80, bottom: 180, left: 80, right: 80 },
              children: [
                new Paragraph({
                  spacing: LINE_1_5,
                  children: [new TextRun({ text: "LECTURER'S COMMENTS/GRADE:", font: FONT, size: SIZE_BODY })],
                }),
                ...blankLines,
              ],
            }),
            new TableCell({
              width: { size: rightWidth, type: WidthType.DXA },
              verticalAlign: VerticalAlign.TOP,
              borders: {
                top: dashedBorder,
                bottom: dashedBorder,
                left: noneBorder,
                right: dashedBorder,
              },
              margins: { top: 60, bottom: 60, left: 80, right: 80 },
              children: [
                new Paragraph({
                  spacing: LINE_1_5,
                  children: [
                    new TextRun({
                      text: 'for office use only upon receive',
                      font: FONT,
                      size: 16,
                      italics: true,
                    }),
                  ],
                }),
                new Paragraph({
                  spacing: { ...LINE_1_5, before: 80, after: 240 },
                  children: [new TextRun({ text: 'Remark', font: FONT, size: SIZE_BODY })],
                }),
                new Paragraph({
                  spacing: { ...LINE_1_5, after: 240 },
                  children: [new TextRun({ text: 'DATE :', font: FONT, size: SIZE_BODY })],
                }),
                new Paragraph({
                  spacing: { ...LINE_1_5, after: 240 },
                  children: [new TextRun({ text: 'TIME :', font: FONT, size: SIZE_BODY })],
                }),
                new Paragraph({ spacing: LINE_1_5, children: [new TextRun({ text: "RECEIVER'S NAME :", font: FONT, size: SIZE_BODY })] }),
              ],
            }),
          ],
        }),
      ],
    }),
  );

  return children;
}

export async function exportCoverWord(params: {
  type: CoverType;
  formData: CoverFormData;
  groupMembers: GroupMember[];
  filename?: string;
  download?: boolean;
}): Promise<File> {
  const children = await buildCoverWordChildren(params);
  const { formData } = params;

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: { font: FONT, size: SIZE_BODY },
          paragraph: { spacing: LINE_1_5 },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: '210mm', height: '297mm' },
            margin: {
              top: params.type === 'Group' && params.groupMembers.length >= 6 ? '0.5in' : '1in',
              bottom: params.type === 'Group' && params.groupMembers.length >= 6 ? '0.5in' : '1in',
              left: '1in',
              right: '1in',
            },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const filename = coverFilename(formData, 'docx', params.filename);
  const file = new File([blob], filename, {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  if (params.download !== false) await downloadBlob(file, filename);
  return file;
}

export async function exportCoverAndImportedDocumentWord(params: {
  type: CoverType;
  formData: CoverFormData;
  groupMembers: GroupMember[];
  documentFile: File;
  documentHtml?: string;
  preserveOriginalDocument?: boolean;
  documentTitle: string;
  pageSettings: ImportedDocumentPageSettings;
  tocDepth: number;
  filename?: string;
  download?: boolean;
}): Promise<File> {
  const coverImage = await captureCoverJpeg(params);
  let documentToCombine = params.documentFile;
  if (!params.preserveOriginalDocument && params.documentHtml !== undefined) {
    const documentBlob = await createEditableDocumentDocx(
      params.documentHtml,
      params.documentTitle,
      params.pageSettings,
      params.tocDepth,
    );
    documentToCombine = new File(
      [documentBlob],
      `${params.documentTitle}.docx`,
      {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
    );
  }
  const blob = await combineCoverWithImportedDocx(documentToCombine, coverImage);
  const filename = coverFilename(params.formData, 'docx', params.filename).replace(
    /\.docx$/i,
    '_With_Document.docx',
  );
  const file = new File([blob], filename, { type: blob.type });
  if (params.download !== false) await downloadBlob(file, filename);
  return file;
}

export async function exportEditedDocumentWord(params: {
  html: string;
  title: string;
  pageSettings: ImportedDocumentPageSettings;
  tocDepth: number;
  download?: boolean;
}): Promise<File> {
  const blob = await createEditableDocumentDocx(
    params.html,
    params.title,
    params.pageSettings,
    params.tocDepth,
  );
  const filename = exportFilename(params.title, 'Edited_Document', 'docx');
  const file = new File([blob], filename, { type: blob.type });
  if (params.download !== false) await downloadBlob(file, filename);
  return file;
}
