import type JSZip from 'jszip';

const DOCUMENT_XML_PATH = 'word/document.xml';
const DOCUMENT_RELS_PATH = 'word/_rels/document.xml.rels';
const CONTENT_TYPES_PATH = '[Content_Types].xml';
const SETTINGS_XML_PATH = 'word/settings.xml';
const STYLES_XML_PATH = 'word/styles.xml';
const WORD_NAMESPACE = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const RELATIONSHIPS_NAMESPACE = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE_RELATIONSHIPS_NAMESPACE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const DRAWING_NAMESPACE = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const DRAWING_ML_NAMESPACE = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PICTURE_NAMESPACE = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
const A4_WIDTH_EMU = 7_560_000;
const A4_HEIGHT_EMU = 10_692_000;
const A4_WIDTH_TWIPS = 11_906;
const A4_HEIGHT_TWIPS = 16_838;
const MAX_DOCUMENT_SIZE_BYTES = 25 * 1024 * 1024;
const PAGE_BREAK_MARKER = 'VERVE_IMPORTED_PAGE_BREAK';
const TOC_TAB_MARKER = 'VERVE_TOC_TAB';
const TOC_PAGE_MARKER_PREFIX = 'VERVE_TOC_PAGE_';
const DOCX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export type ImportedDocumentPageSettings = {
  width: number;
  height: number;
  margins: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
};

export const DEFAULT_IMPORTED_DOCUMENT_PAGE_SETTINGS: ImportedDocumentPageSettings = {
  width: A4_WIDTH_TWIPS,
  height: A4_HEIGHT_TWIPS,
  margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
};

function parseXml(xml: string, partName: string): XMLDocument {
  const parsed = new DOMParser().parseFromString(xml, 'application/xml');
  if (parsed.getElementsByTagName('parsererror').length > 0) {
    throw new Error(`The imported document contains invalid ${partName}.`);
  }
  return parsed;
}

function getWordAttribute(
  element: Element | undefined,
  name: string,
  allowZero = false,
): number | undefined {
  const value = element?.getAttributeNS(WORD_NAMESPACE, name);
  if (value === null || value === undefined || !/^\d+$/.test(value)) return undefined;
  const number = Number(value);
  return Number.isSafeInteger(number) && (allowZero ? number >= 0 : number > 0)
    ? number
    : undefined;
}

function getImportedPageSettings(document: XMLDocument): ImportedDocumentPageSettings {
  const sections = Array.from(document.getElementsByTagNameNS(WORD_NAMESPACE, 'sectPr'));
  const section = sections[sections.length - 1];
  if (!section) return DEFAULT_IMPORTED_DOCUMENT_PAGE_SETTINGS;

  const pageSize = section.getElementsByTagNameNS(WORD_NAMESPACE, 'pgSz')[0];
  const pageMargins = section.getElementsByTagNameNS(WORD_NAMESPACE, 'pgMar')[0];
  const defaults = DEFAULT_IMPORTED_DOCUMENT_PAGE_SETTINGS;
  return {
    width: getWordAttribute(pageSize, 'w') ?? defaults.width,
    height: getWordAttribute(pageSize, 'h') ?? defaults.height,
    margins: {
      top: getWordAttribute(pageMargins, 'top', true) ?? defaults.margins.top,
      right: getWordAttribute(pageMargins, 'right', true) ?? defaults.margins.right,
      bottom: getWordAttribute(pageMargins, 'bottom', true) ?? defaults.margins.bottom,
      left: getWordAttribute(pageMargins, 'left', true) ?? defaults.margins.left,
    },
  };
}

function getWordChild(element: Element | undefined, localName: string): Element | undefined {
  return Array.from(element?.children ?? []).find(
    (child) => child.namespaceURI === WORD_NAMESPACE && child.localName === localName,
  );
}

function getRunFontSize(runProperties: Element | undefined): number | undefined {
  const size = getWordChild(runProperties, 'sz');
  return getWordAttribute(size, 'val');
}

function getStyleFontSizes(styles: XMLDocument | undefined): Map<string, {
  basedOn?: string;
  fontSize?: number;
}> {
  const result = new Map<string, { basedOn?: string; fontSize?: number }>();
  for (const style of Array.from(
    styles?.getElementsByTagNameNS(WORD_NAMESPACE, 'style') ?? [],
  )) {
    const styleId = style.getAttributeNS(WORD_NAMESPACE, 'styleId');
    if (!styleId) continue;
    const basedOn =
      getWordChild(style, 'basedOn')?.getAttributeNS(WORD_NAMESPACE, 'val') ??
      undefined;
    const fontSize = getRunFontSize(getWordChild(style, 'rPr'));
    result.set(styleId, { basedOn, fontSize });
  }
  return result;
}

function getParagraphFontSize(
  paragraph: Element,
  styles: Map<string, { basedOn?: string; fontSize?: number }>,
): number | undefined {
  const runSizes = Array.from(
    paragraph.getElementsByTagNameNS(WORD_NAMESPACE, 'r'),
  )
    .map((run) => getRunFontSize(getWordChild(run, 'rPr')))
    .filter((size): size is number => size !== undefined);
  if (runSizes.length > 0) {
    return runSizes.every((size) => size === runSizes[0]) ? runSizes[0] : undefined;
  }

  const paragraphProperties = getWordChild(paragraph, 'pPr');
  const paragraphRunSize = getRunFontSize(
    getWordChild(paragraphProperties, 'rPr'),
  );
  if (paragraphRunSize !== undefined) return paragraphRunSize;

  let styleId = getWordChild(paragraphProperties, 'pStyle')?.getAttributeNS(
    WORD_NAMESPACE,
    'val',
  );
  const seen = new Set<string>();
  while (styleId && !seen.has(styleId)) {
    seen.add(styleId);
    const style = styles.get(styleId);
    if (style?.fontSize !== undefined) return style.fontSize;
    styleId = style?.basedOn;
  }
  return undefined;
}

function normalizeDocumentText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function documentHasTableOfContents(html: string): boolean {
  if (typeof DOMParser === 'undefined') return false;
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  if (body.querySelector('[class*="toc" i], [id*="toc" i]')) return true;

  const blocks = Array.from(body.children).slice(0, 20);
  for (let index = 0; index < blocks.length; index += 1) {
    const title = normalizeDocumentText(blocks[index].textContent);
    if (/^(table of contents?|toc)$/.test(title)) return true;
    if (title !== 'contents') continue;
    const entries = blocks.slice(index + 1, index + 12).filter((block) => {
      const text = normalizeDocumentText(block.textContent);
      return (
        block.querySelector('a') !== null ||
        /(?:\.{2,}|…+)\s*\d+$/.test(text) ||
        /\s\d+$/.test(text)
      );
    });
    const list = blocks.slice(index + 1, index + 4).find(
      (block) => block.matches('ol,ul') && block.children.length > 1,
    );
    if (entries.length >= 2 || list) return true;
  }
  return false;
}

function applyWordHeadingFontSizes(
  wordDocument: XMLDocument,
  styles: XMLDocument | undefined,
  htmlBody: HTMLElement,
): void {
  const styleSizes = getStyleFontSizes(styles);
  const sizesByText = new Map<string, number[]>();
  for (const paragraph of Array.from(
    wordDocument.getElementsByTagNameNS(WORD_NAMESPACE, 'p'),
  )) {
    const text = normalizeDocumentText(
      Array.from(paragraph.getElementsByTagNameNS(WORD_NAMESPACE, 't'))
        .map((item) => item.textContent ?? '')
        .join(''),
    );
    const fontSize = getParagraphFontSize(paragraph, styleSizes);
    if (!text || fontSize === undefined) continue;
    const sizes = sizesByText.get(text) ?? [];
    sizes.push(fontSize);
    sizesByText.set(text, sizes);
  }

  for (const heading of Array.from(htmlBody.querySelectorAll('h1,h2,h3,h4,h5,h6'))) {
    const text = normalizeDocumentText(heading.textContent);
    const size = sizesByText.get(text)?.shift();
    if (size !== undefined) {
      const sizedText = htmlBody.ownerDocument.createElement('span');
      sizedText.style.fontSize = `${size / 2}pt`;
      while (heading.firstChild) sizedText.appendChild(heading.firstChild);
      heading.appendChild(sizedText);
    }
  }
}

function createPageBreakRun(document: XMLDocument): Element {
  const run = document.createElementNS(WORD_NAMESPACE, 'w:r');
  const text = document.createElementNS(WORD_NAMESPACE, 'w:t');
  text.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
  text.textContent = PAGE_BREAK_MARKER;
  run.appendChild(text);
  return run;
}

function createPageBreakParagraph(document: XMLDocument): Element {
  const paragraph = document.createElementNS(WORD_NAMESPACE, 'w:p');
  paragraph.appendChild(createPageBreakRun(document));
  return paragraph;
}

function insertPageBreakBeforeParagraph(document: XMLDocument, paragraph: Element): void {
  const marker = createPageBreakParagraph(document);
  paragraph.parentNode?.insertBefore(marker, paragraph);
}

function insertPageBreakAfterParagraph(document: XMLDocument, paragraph: Element): void {
  const marker = createPageBreakParagraph(document);
  paragraph.parentNode?.insertBefore(marker, paragraph.nextSibling);
}

function splitParagraphAtPageBreak(document: XMLDocument, pageBreak: Element): void {
  const run = pageBreak.parentElement;
  const paragraph = run?.parentElement;
  if (!run || !paragraph || paragraph.localName !== 'p' || run.parentNode !== paragraph) {
    let ancestor = pageBreak.parentNode;
    while (ancestor && (!(ancestor instanceof Element) || ancestor.localName !== 'p')) {
      ancestor = ancestor.parentNode;
    }
    pageBreak.remove();
    if (ancestor instanceof Element) insertPageBreakBeforeParagraph(document, ancestor);
    return;
  }

  const runChildren = Array.from(run.childNodes);
  const breakIndex = runChildren.indexOf(pageBreak);
  if (breakIndex < 0) return;
  const runProperties = runChildren.find(
    (child) => child instanceof Element && child.localName === 'rPr',
  );
  const beforeChildren = runChildren.slice(0, breakIndex).filter((child) => child !== runProperties);
  const afterChildren = runChildren.slice(breakIndex + 1).filter((child) => child !== runProperties);
  const cloneRunWithChildren = (children: ChildNode[]) => {
    const clone = run.cloneNode(false) as Element;
    if (runProperties) clone.appendChild(runProperties.cloneNode(true));
    for (const child of children) clone.appendChild(child.cloneNode(true));
    return clone;
  };
  const afterParagraph = paragraph.cloneNode(false) as Element;
  const paragraphProperties = paragraph.getElementsByTagNameNS(WORD_NAMESPACE, 'pPr')[0];
  if (paragraphProperties) afterParagraph.appendChild(paragraphProperties.cloneNode(true));

  const parent = paragraph.parentNode;
  if (!parent) return;
  const afterRun = cloneRunWithChildren(afterChildren);
  const hasAfterRunContent = afterChildren.length > 0;
  const followingParagraphNodes: Node[] = [];
  let followingNode = run.nextSibling;
  while (followingNode) {
    const next = followingNode.nextSibling;
    followingParagraphNodes.push(followingNode);
    followingNode = next;
  }

  if (beforeChildren.length > 0) {
    paragraph.replaceChild(cloneRunWithChildren(beforeChildren), run);
  } else {
    run.remove();
  }
  if (hasAfterRunContent) afterParagraph.appendChild(afterRun);
  for (const child of followingParagraphNodes) afterParagraph.appendChild(child);

  const marker = createPageBreakParagraph(document);
  parent.insertBefore(marker, paragraph.nextSibling);
  if (hasAfterRunContent || followingParagraphNodes.length > 0) {
    parent.insertBefore(afterParagraph, marker.nextSibling);
  }
}

function markImportedPageBreaks(document: XMLDocument): void {
  while (true) {
    const pageBreak = Array.from(document.getElementsByTagNameNS(WORD_NAMESPACE, 'br')).find(
      (element) => element.getAttributeNS(WORD_NAMESPACE, 'type') === 'page',
    );
    if (!pageBreak) break;
    splitParagraphAtPageBreak(document, pageBreak);
  }

  while (true) {
    const pageBreak = Array.from(
      document.getElementsByTagNameNS(WORD_NAMESPACE, 'lastRenderedPageBreak'),
    ).find((element) => {
      let paragraph = element.parentElement;
      while (paragraph && paragraph.localName !== 'p') {
        paragraph = paragraph.parentElement;
      }
      return !Array.from(
        paragraph?.getElementsByTagNameNS(WORD_NAMESPACE, 'br') ?? [],
      ).some((lineBreak) => lineBreak.getAttributeNS(WORD_NAMESPACE, 'type') === 'page');
    });
    if (!pageBreak) break;
    splitParagraphAtPageBreak(document, pageBreak);
  }

  for (const paragraph of Array.from(document.getElementsByTagNameNS(WORD_NAMESPACE, 'p'))) {
    const pageBreakBefore = paragraph.getElementsByTagNameNS(
      WORD_NAMESPACE,
      'pageBreakBefore',
    )[0];
    if (pageBreakBefore) {
      pageBreakBefore.remove();
      insertPageBreakBeforeParagraph(document, paragraph);
    }

    const section = paragraph.getElementsByTagNameNS(WORD_NAMESPACE, 'sectPr')[0];
    const breakType = section?.getElementsByTagNameNS(WORD_NAMESPACE, 'type')[0]
      ?.getAttributeNS(WORD_NAMESPACE, 'val');
    if (breakType && ['nextPage', 'oddPage', 'evenPage'].includes(breakType)) {
      insertPageBreakAfterParagraph(document, paragraph);
    }
  }
}

export async function importDocxForEditing(file: File): Promise<{
  html: string;
  pageSettings: ImportedDocumentPageSettings;
  warnings: boolean;
}> {
  const { default: jsZip } = await import('jszip');
  let zip: JSZip;
  try {
    zip = await jsZip.loadAsync(file);
  } catch {
    throw new Error('The selected file is not a valid .docx document.');
  }

  const documentPart = zip.file(DOCUMENT_XML_PATH);
  if (!documentPart) {
    throw new Error('The selected file is missing its Word document content.');
  }
  const document = parseXml(await documentPart.async('string'), 'Word document XML');
  const sections = Array.from(document.getElementsByTagNameNS(WORD_NAMESPACE, 'sectPr'));
  const pageSettings = getImportedPageSettings(document);
  const stylesPart = zip.file(STYLES_XML_PATH);
  const styles = stylesPart
    ? parseXml(await stylesPart.async('string'), 'Word styles')
    : undefined;
  markImportedPageBreaks(document);
  zip.file(DOCUMENT_XML_PATH, new XMLSerializer().serializeToString(document));
  const mammoth = await import('mammoth');
  const result = await mammoth.convertToHtml({
    arrayBuffer: await zip.generateAsync({ type: 'arraybuffer' }),
  });
  const parsedHtml = new DOMParser().parseFromString(result.value, 'text/html');
  applyWordHeadingFontSizes(document, styles, parsedHtml.body);
  for (const paragraph of Array.from(parsedHtml.body.querySelectorAll('p'))) {
    if (paragraph.textContent?.trim() !== PAGE_BREAK_MARKER) continue;
    const pageBreak = parsedHtml.createElement('div');
    pageBreak.setAttribute('data-page-break', 'true');
    pageBreak.textContent = PAGE_BREAK_MARKER;
    paragraph.replaceWith(pageBreak);
  }
  return {
    html: parsedHtml.body.innerHTML,
    pageSettings,
    warnings: result.messages.length > 0 || sections.length > 1,
  };
}

export async function createEditableDocumentDocx(
  html: string,
  title: string,
  pageSettings: ImportedDocumentPageSettings = DEFAULT_IMPORTED_DOCUMENT_PAGE_SETTINGS,
  tocDepth = 3,
): Promise<Blob> {
  const { default: htmlToDocx } = await import('@turbodocx/html-to-docx');
  const contents = createDocumentHtmlWithContents(html, tocDepth, undefined, true);
  const document = await htmlToDocx(
    `<html><head><meta charset="UTF-8"></head><body>${contents.html}</body></html>`,
    null,
    {
      title,
      font: 'Arial',
      pageSize: { width: pageSettings.width, height: pageSettings.height },
      margins: pageSettings.margins,
      browserLayout: true,
      imageProcessing: { maxRetries: 0, maxImageSize: MAX_DOCUMENT_SIZE_BYTES },
    },
  );
  if (!(document instanceof Blob)) {
    throw new Error('Could not create the edited Word document in this browser.');
  }
  return applyPageSettingsAndBreaks(document, pageSettings, contents.headings);
}

export function createDocumentHtmlWithContents(
  html: string,
  tocDepth: number,
  tocPageNumbers?: number[],
  includeWordMarkers = false,
): {
  html: string;
  headings: Array<{ title: string; bookmark: string }>;
} {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  for (const pageBreak of Array.from(parsed.body.querySelectorAll('[data-page-break]'))) {
    pageBreak.textContent = includeWordMarkers ? PAGE_BREAK_MARKER : '';
  }
  if (documentHasTableOfContents(parsed.body.innerHTML)) {
    return { html: parsed.body.innerHTML, headings: [] };
  }
  const allHeadings = Array.from(parsed.body.querySelectorAll('h1,h2,h3,h4,h5,h6'))
    .map((heading, index) => {
      const title = heading.textContent?.trim() ?? '';
      if (!title) return null;
      const bookmark = `VerveHeading${index + 1}`;
      heading.id = bookmark;
      return { title, bookmark, level: Number(heading.tagName.slice(1)), index };
    })
    .filter(
      (heading): heading is {
        title: string;
        bookmark: string;
        level: number;
        index: number;
      } =>
        heading !== null,
    );
  const headings = allHeadings.filter((heading) => heading.level <= tocDepth);
  if (headings.length === 0) return { html: parsed.body.innerHTML, headings: [] };

  const contents = parsed.createElement('section');
  contents.className = 'verve-generated-table-of-contents';
  const title = parsed.createElement('h1');
  title.textContent = 'Contents';
  contents.appendChild(title);
  for (const heading of headings) {
    const item = parsed.createElement('p');
    item.style.marginLeft = `${(heading.level - 1) * 18}px`;
    const link = parsed.createElement('a');
    link.href = `#${heading.bookmark}`;
    link.textContent = heading.title;
    item.appendChild(link);
    const tab = parsed.createElement('span');
    tab.textContent = TOC_TAB_MARKER;
    item.appendChild(tab);
    const page = parsed.createElement('span');
    page.textContent =
      tocPageNumbers === undefined
        ? `${TOC_PAGE_MARKER_PREFIX}${heading.bookmark}`
        : String(tocPageNumbers[heading.index] ?? '');
    item.appendChild(page);
    contents.appendChild(item);
  }
  parsed.body.insertBefore(contents, parsed.body.firstChild);
  const contentsPageBreak = parsed.createElement('div');
  contentsPageBreak.setAttribute('data-page-break', 'true');
  contentsPageBreak.textContent = includeWordMarkers ? PAGE_BREAK_MARKER : '';
  parsed.body.insertBefore(contentsPageBreak, contents.nextSibling);
  return { html: parsed.body.innerHTML, headings };
}

async function applyPageSettingsAndBreaks(
  file: Blob,
  pageSettings: ImportedDocumentPageSettings,
  tocHeadings: Array<{ title: string; bookmark: string }>,
): Promise<Blob> {
  const { default: jsZip } = await import('jszip');
  const zip = await jsZip.loadAsync(file);
  const documentPart = zip.file(DOCUMENT_XML_PATH);
  if (!documentPart) throw new Error('Could not update the exported Word document layout.');
  const document = parseXml(await documentPart.async('string'), 'exported Word document XML');
  const body = document.getElementsByTagNameNS(WORD_NAMESPACE, 'body')[0];
  if (!body) throw new Error('Could not find the exported Word document body.');
  const sections = Array.from(document.getElementsByTagNameNS(WORD_NAMESPACE, 'sectPr'));
  let section = sections[sections.length - 1];
  if (!section) {
    section = document.createElementNS(WORD_NAMESPACE, 'w:sectPr');
    body.appendChild(section);
  }

  let size = section.getElementsByTagNameNS(WORD_NAMESPACE, 'pgSz')[0];
  if (!size) size = appendNamespacedElement(document, section, WORD_NAMESPACE, 'w:pgSz');
  size.setAttributeNS(WORD_NAMESPACE, 'w:w', String(pageSettings.width));
  size.setAttributeNS(WORD_NAMESPACE, 'w:h', String(pageSettings.height));

  let margins = section.getElementsByTagNameNS(WORD_NAMESPACE, 'pgMar')[0];
  if (!margins) margins = appendNamespacedElement(document, section, WORD_NAMESPACE, 'w:pgMar');
  for (const edge of ['top', 'right', 'bottom', 'left'] as const) {
    margins.setAttributeNS(WORD_NAMESPACE, `w:${edge}`, String(pageSettings.margins[edge]));
  }

  addContentsBookmarks(document, tocHeadings);
  addContentsTabStops(document, pageSettings);
  replaceContentsMarkers(document);
  const textNodes = Array.from(document.getElementsByTagNameNS(WORD_NAMESPACE, 't'));
  for (const textNode of textNodes) {
    const value = textNode.textContent ?? '';
    if (!value.includes(PAGE_BREAK_MARKER)) continue;
    const parent = textNode.parentNode;
    if (!parent) continue;
    const followingNode = textNode.nextSibling;
    textNode.remove();
    const parts = value.split(PAGE_BREAK_MARKER);
    parts.forEach((part, index) => {
      if (part) {
        const text = document.createElementNS(WORD_NAMESPACE, 'w:t');
        text.textContent = part;
        if (/^\s|\s$/.test(part)) {
          text.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
        }
        parent.insertBefore(text, followingNode);
      }
      if (index < parts.length - 1) {
        const pageBreak = document.createElementNS(WORD_NAMESPACE, 'w:br');
        pageBreak.setAttributeNS(WORD_NAMESPACE, 'w:type', 'page');
        parent.insertBefore(pageBreak, followingNode);
      }
    });
  }

  const relationshipsPart = zip.file(DOCUMENT_RELS_PATH);
  const relationships = relationshipsPart
    ? parseXml(await relationshipsPart.async('string'), 'Word relationships')
    : document.implementation.createDocument(RELATIONSHIPS_NAMESPACE, 'Relationships');
  const contentTypesPart = zip.file(CONTENT_TYPES_PATH);
  if (!contentTypesPart) {
    throw new Error('The exported Word document is missing content type information.');
  }
  const contentTypes = parseXml(await contentTypesPart.async('string'), 'content types');
  addPageNumberFooter(zip, document, relationships, contentTypes);
  await ensureUpdatedFields(zip, document, relationships, contentTypes);

  zip.file(DOCUMENT_XML_PATH, new XMLSerializer().serializeToString(document));
  zip.file(DOCUMENT_RELS_PATH, new XMLSerializer().serializeToString(relationships));
  zip.file(CONTENT_TYPES_PATH, new XMLSerializer().serializeToString(contentTypes));
  return zip.generateAsync({
    type: 'blob',
    mimeType: DOCX_CONTENT_TYPE,
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

function addContentsBookmarks(
  document: XMLDocument,
  headings: Array<{ title: string; bookmark: string }>,
): void {
  if (headings.length === 0) return;
  const paragraphs = Array.from(document.getElementsByTagNameNS(WORD_NAMESPACE, 'p'));
  const contentsEnd = paragraphs.findIndex((paragraph) =>
    Array.from(paragraph.getElementsByTagNameNS(WORD_NAMESPACE, 't')).some((text) =>
      (text.textContent ?? '').includes(TOC_PAGE_MARKER_PREFIX),
    ),
  );
  let searchFrom = Math.max(0, contentsEnd + 1);
  const existingIds = Array.from(
    document.getElementsByTagNameNS(WORD_NAMESPACE, 'bookmarkStart'),
  )
    .map((bookmark) => Number(bookmark.getAttributeNS(WORD_NAMESPACE, 'id')))
    .filter(Number.isSafeInteger);
  let nextId = Math.max(0, ...existingIds) + 1;

  for (const heading of headings) {
    const headingIndex = paragraphs.findIndex((paragraph, index) => {
      if (index < searchFrom) return false;
      const text = Array.from(paragraph.getElementsByTagNameNS(WORD_NAMESPACE, 't'))
        .map((item) => item.textContent ?? '')
        .join('')
        .trim();
      return text === heading.title;
    });
    if (headingIndex < 0) continue;

    const paragraph = paragraphs[headingIndex];
    const bookmarkStart = document.createElementNS(WORD_NAMESPACE, 'w:bookmarkStart');
    bookmarkStart.setAttributeNS(WORD_NAMESPACE, 'w:id', String(nextId));
    bookmarkStart.setAttributeNS(WORD_NAMESPACE, 'w:name', heading.bookmark);
    const paragraphProperties = paragraph.getElementsByTagNameNS(WORD_NAMESPACE, 'pPr')[0];
    paragraph.insertBefore(
      bookmarkStart,
      paragraphProperties?.nextSibling ?? paragraph.firstChild,
    );
    const bookmarkEnd = document.createElementNS(WORD_NAMESPACE, 'w:bookmarkEnd');
    bookmarkEnd.setAttributeNS(WORD_NAMESPACE, 'w:id', String(nextId));
    paragraph.appendChild(bookmarkEnd);
    nextId += 1;
    searchFrom = headingIndex + 1;
  }
}

function addContentsTabStops(
  document: XMLDocument,
  pageSettings: ImportedDocumentPageSettings,
): void {
  for (const paragraph of Array.from(document.getElementsByTagNameNS(WORD_NAMESPACE, 'p'))) {
    const hasContentsMarker = Array.from(
      paragraph.getElementsByTagNameNS(WORD_NAMESPACE, 't'),
    ).some((text) => (text.textContent ?? '').includes(TOC_PAGE_MARKER_PREFIX));
    if (!hasContentsMarker) continue;
    let properties = paragraph.getElementsByTagNameNS(WORD_NAMESPACE, 'pPr')[0];
    if (!properties) {
      properties = document.createElementNS(WORD_NAMESPACE, 'w:pPr');
      paragraph.insertBefore(properties, paragraph.firstChild);
    }
    const tabs = appendNamespacedElement(document, properties, WORD_NAMESPACE, 'w:tabs');
    const tab = appendNamespacedElement(document, tabs, WORD_NAMESPACE, 'w:tab');
    tab.setAttributeNS(WORD_NAMESPACE, 'w:val', 'right');
    tab.setAttributeNS(WORD_NAMESPACE, 'w:leader', 'hyphen');
    tab.setAttributeNS(
      WORD_NAMESPACE,
      'w:pos',
      String(pageSettings.width - pageSettings.margins.left - pageSettings.margins.right),
    );
  }
}

function createFieldRuns(document: XMLDocument, instruction: string): Element[] {
  const createRun = (child: Element) => {
    const run = document.createElementNS(WORD_NAMESPACE, 'w:r');
    run.appendChild(child);
    return run;
  };
  const fieldChar = (type: 'begin' | 'separate' | 'end') => {
    const field = document.createElementNS(WORD_NAMESPACE, 'w:fldChar');
    field.setAttributeNS(WORD_NAMESPACE, 'w:fldCharType', type);
    return field;
  };
  const instructionText = document.createElementNS(WORD_NAMESPACE, 'w:instrText');
  instructionText.setAttributeNS(
    'http://www.w3.org/XML/1998/namespace',
    'xml:space',
    'preserve',
  );
  instructionText.textContent = ` ${instruction} `;
  const result = document.createElementNS(WORD_NAMESPACE, 'w:t');
  result.textContent = '1';
  return [
    createRun(fieldChar('begin')),
    createRun(instructionText),
    createRun(fieldChar('separate')),
    createRun(result),
    createRun(fieldChar('end')),
  ];
}

function replaceContentsMarkers(document: XMLDocument): void {
  const textNodes = Array.from(document.getElementsByTagNameNS(WORD_NAMESPACE, 't'));
  for (const textNode of textNodes) {
    const value = textNode.textContent ?? '';
    const markers = Array.from(
      value.matchAll(/VERVE_TOC_TAB|VERVE_TOC_PAGE_(VerveHeading\d+)/g),
    );
    if (markers.length === 0) continue;

    const run = textNode.parentElement;
    const paragraph = run?.parentElement;
    if (!run || !paragraph || paragraph.localName !== 'p') continue;
    const followingNode = run.nextSibling;
    run.remove();
    const appendTextRun = (text: string) => {
      if (!text) return;
      const newRun = document.createElementNS(WORD_NAMESPACE, 'w:r');
      const newText = document.createElementNS(WORD_NAMESPACE, 'w:t');
      newText.textContent = text;
      newRun.appendChild(newText);
      paragraph.insertBefore(newRun, followingNode);
    };
    let cursor = 0;
    for (const marker of markers) {
      const markerIndex = marker.index ?? cursor;
      appendTextRun(value.slice(cursor, markerIndex));
      if (marker[1]) {
        const bookmark = marker[1];
        for (const fieldRun of createFieldRuns(document, `PAGEREF ${bookmark} \\h`)) {
          paragraph.insertBefore(fieldRun, followingNode);
        }
      } else {
        const tabRun = document.createElementNS(WORD_NAMESPACE, 'w:r');
        tabRun.appendChild(document.createElementNS(WORD_NAMESPACE, 'w:tab'));
        paragraph.insertBefore(tabRun, followingNode);
      }
      cursor = markerIndex + marker[0].length;
    }
    appendTextRun(value.slice(cursor));
  }
}

function addPageNumberFooter(
  zip: JSZip,
  document: XMLDocument,
  relationships: XMLDocument,
  contentTypes: XMLDocument,
): void {
  let footerPath = 'word/footer1.xml';
  let footerIndex = 1;
  while (zip.file(footerPath)) {
    footerIndex += 1;
    footerPath = `word/footer${footerIndex}.xml`;
  }
  const relationshipId = getNextRelationshipId(relationships);
  const relationship = relationships.createElementNS(
    RELATIONSHIPS_NAMESPACE,
    'Relationship',
  );
  relationship.setAttribute('Id', relationshipId);
  relationship.setAttribute('Type', `${OFFICE_RELATIONSHIPS_NAMESPACE}/footer`);
  relationship.setAttribute('Target', footerPath.slice('word/'.length));
  relationships.documentElement.appendChild(relationship);

  const footer = document.implementation.createDocument(WORD_NAMESPACE, 'w:ftr');
  const paragraph = appendNamespacedElement(
    footer,
    footer.documentElement,
    WORD_NAMESPACE,
    'w:p',
  );
  const paragraphProperties = appendNamespacedElement(
    footer,
    paragraph,
    WORD_NAMESPACE,
    'w:pPr',
  );
  const alignment = appendNamespacedElement(
    footer,
    paragraphProperties,
    WORD_NAMESPACE,
    'w:jc',
  );
  alignment.setAttributeNS(WORD_NAMESPACE, 'w:val', 'center');
  for (const fieldRun of createFieldRuns(footer, 'PAGE')) {
    paragraph.appendChild(fieldRun);
  }
  zip.file(footerPath, new XMLSerializer().serializeToString(footer));

  ensureContentTypeOverride(
    contentTypes,
    `/${footerPath}`,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
  );

  const sections = Array.from(document.getElementsByTagNameNS(WORD_NAMESPACE, 'sectPr'));
  for (const section of sections) {
    for (const existing of Array.from(
      section.getElementsByTagNameNS(WORD_NAMESPACE, 'footerReference'),
    )) {
      if (existing.getAttributeNS(WORD_NAMESPACE, 'type') === 'default') {
        existing.remove();
      }
    }
    const reference = document.createElementNS(WORD_NAMESPACE, 'w:footerReference');
    reference.setAttributeNS(WORD_NAMESPACE, 'w:type', 'default');
    reference.setAttributeNS(OFFICE_RELATIONSHIPS_NAMESPACE, 'r:id', relationshipId);
    section.insertBefore(reference, section.firstChild);
  }
}

function ensureContentTypeOverride(
  contentTypes: XMLDocument,
  partName: string,
  type: string,
): void {
  const overrides = Array.from(
    contentTypes.getElementsByTagNameNS(
      'http://schemas.openxmlformats.org/package/2006/content-types',
      'Override',
    ),
  );
  if (overrides.some((override) => override.getAttribute('PartName') === partName)) return;
  const override = contentTypes.createElementNS(
    contentTypes.documentElement.namespaceURI,
    'Override',
  );
  override.setAttribute('PartName', partName);
  override.setAttribute('ContentType', type);
  contentTypes.documentElement.appendChild(override);
}

async function ensureUpdatedFields(
  zip: JSZip,
  document: XMLDocument,
  relationships: XMLDocument,
  contentTypes: XMLDocument,
): Promise<void> {
  let settings: XMLDocument;
  const settingsPart = zip.file(SETTINGS_XML_PATH);
  if (settingsPart) {
    settings = parseXml(await settingsPart.async('string'), 'Word settings');
  } else {
    settings = document.implementation.createDocument(WORD_NAMESPACE, 'w:settings');
  }
  const hasSettingsRelationship = Array.from(
    relationships.getElementsByTagNameNS(RELATIONSHIPS_NAMESPACE, 'Relationship'),
  ).some((relationship) => relationship.getAttribute('Type') === `${OFFICE_RELATIONSHIPS_NAMESPACE}/settings`);
  if (!hasSettingsRelationship) {
    const relationship = relationships.createElementNS(
      RELATIONSHIPS_NAMESPACE,
      'Relationship',
    );
    relationship.setAttribute('Id', getNextRelationshipId(relationships));
    relationship.setAttribute('Type', `${OFFICE_RELATIONSHIPS_NAMESPACE}/settings`);
    relationship.setAttribute('Target', 'settings.xml');
    relationships.documentElement.appendChild(relationship);
  }
  setUpdateFields(settings);
  zip.file(SETTINGS_XML_PATH, new XMLSerializer().serializeToString(settings));
  ensureContentTypeOverride(
    contentTypes,
    '/word/settings.xml',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
  );
}

function setUpdateFields(settings: XMLDocument): void {
  const existing = settings.getElementsByTagNameNS(WORD_NAMESPACE, 'updateFields')[0];
  const updateFields =
    existing ??
    appendNamespacedElement(
      settings,
      settings.documentElement,
      WORD_NAMESPACE,
      'w:updateFields',
    );
  updateFields.setAttributeNS(WORD_NAMESPACE, 'w:val', 'true');
}

function createWordElement(document: XMLDocument, name: string): Element {
  return document.createElementNS(WORD_NAMESPACE, `w:${name}`);
}

function appendNamespacedElement(
  document: XMLDocument,
  parent: Element,
  namespace: string,
  qualifiedName: string,
): Element {
  const child = document.createElementNS(namespace, qualifiedName);
  parent.appendChild(child);
  return child;
}

function createCoverParagraph(
  document: XMLDocument,
  relationshipId: string,
  drawingId: number,
): Element {
  const paragraph = createWordElement(document, 'p');
  const paragraphProperties = appendNamespacedElement(
    document,
    paragraph,
    WORD_NAMESPACE,
    'w:pPr',
  );
  const spacing = appendNamespacedElement(
    document,
    paragraphProperties,
    WORD_NAMESPACE,
    'w:spacing',
  );
  spacing.setAttributeNS(WORD_NAMESPACE, 'w:before', '0');
  spacing.setAttributeNS(WORD_NAMESPACE, 'w:after', '0');

  const run = appendNamespacedElement(document, paragraph, WORD_NAMESPACE, 'w:r');
  const drawing = appendNamespacedElement(document, run, WORD_NAMESPACE, 'w:drawing');
  const inline = appendNamespacedElement(document, drawing, DRAWING_NAMESPACE, 'wp:inline');
  inline.setAttribute('distT', '0');
  inline.setAttribute('distB', '0');
  inline.setAttribute('distL', '0');
  inline.setAttribute('distR', '0');

  const extent = appendNamespacedElement(document, inline, DRAWING_NAMESPACE, 'wp:extent');
  extent.setAttribute('cx', String(A4_WIDTH_EMU));
  extent.setAttribute('cy', String(A4_HEIGHT_EMU));

  const effectExtent = appendNamespacedElement(
    document,
    inline,
    DRAWING_NAMESPACE,
    'wp:effectExtent',
  );
  effectExtent.setAttribute('l', '0');
  effectExtent.setAttribute('t', '0');
  effectExtent.setAttribute('r', '0');
  effectExtent.setAttribute('b', '0');

  const docProperties = appendNamespacedElement(
    document,
    inline,
    DRAWING_NAMESPACE,
    'wp:docPr',
  );
  docProperties.setAttribute('id', String(drawingId));
  docProperties.setAttribute('name', 'Verve cover page');
  docProperties.setAttribute('descr', 'Verve assignment cover page');

  const frameProperties = appendNamespacedElement(
    document,
    inline,
    DRAWING_NAMESPACE,
    'wp:cNvGraphicFramePr',
  );
  appendNamespacedElement(
    document,
    frameProperties,
    DRAWING_ML_NAMESPACE,
    'a:graphicFrameLocks',
  ).setAttribute('noChangeAspect', '1');

  const graphic = appendNamespacedElement(
    document,
    inline,
    DRAWING_ML_NAMESPACE,
    'a:graphic',
  );
  const graphicData = appendNamespacedElement(
    document,
    graphic,
    DRAWING_ML_NAMESPACE,
    'a:graphicData',
  );
  graphicData.setAttribute('uri', PICTURE_NAMESPACE);

  const picture = appendNamespacedElement(document, graphicData, PICTURE_NAMESPACE, 'pic:pic');
  const nonVisualProperties = appendNamespacedElement(
    document,
    picture,
    PICTURE_NAMESPACE,
    'pic:nvPicPr',
  );
  const pictureProperties = appendNamespacedElement(
    document,
    nonVisualProperties,
    PICTURE_NAMESPACE,
    'pic:cNvPr',
  );
  pictureProperties.setAttribute('id', '0');
  pictureProperties.setAttribute('name', 'verve-cover.jpg');
  appendNamespacedElement(
    document,
    nonVisualProperties,
    PICTURE_NAMESPACE,
    'pic:cNvPicPr',
  );

  const fill = appendNamespacedElement(document, picture, PICTURE_NAMESPACE, 'pic:blipFill');
  const image = appendNamespacedElement(document, fill, DRAWING_ML_NAMESPACE, 'a:blip');
  image.setAttributeNS(OFFICE_RELATIONSHIPS_NAMESPACE, 'r:embed', relationshipId);
  const stretch = appendNamespacedElement(document, fill, DRAWING_ML_NAMESPACE, 'a:stretch');
  appendNamespacedElement(document, stretch, DRAWING_ML_NAMESPACE, 'a:fillRect');

  const shapeProperties = appendNamespacedElement(
    document,
    picture,
    PICTURE_NAMESPACE,
    'pic:spPr',
  );
  const transform = appendNamespacedElement(
    document,
    shapeProperties,
    DRAWING_ML_NAMESPACE,
    'a:xfrm',
  );
  appendNamespacedElement(document, transform, DRAWING_ML_NAMESPACE, 'a:off')
    .setAttribute('x', '0');
  transform.lastElementChild?.setAttribute('y', '0');
  const shapeExtent = appendNamespacedElement(
    document,
    transform,
    DRAWING_ML_NAMESPACE,
    'a:ext',
  );
  shapeExtent.setAttribute('cx', String(A4_WIDTH_EMU));
  shapeExtent.setAttribute('cy', String(A4_HEIGHT_EMU));
  const geometry = appendNamespacedElement(
    document,
    shapeProperties,
    DRAWING_ML_NAMESPACE,
    'a:prstGeom',
  );
  geometry.setAttribute('prst', 'rect');
  appendNamespacedElement(document, geometry, DRAWING_ML_NAMESPACE, 'a:avLst');

  return paragraph;
}

function createCoverSectionParagraph(document: XMLDocument): Element {
  const paragraph = createWordElement(document, 'p');
  const properties = appendNamespacedElement(document, paragraph, WORD_NAMESPACE, 'w:pPr');
  const section = appendNamespacedElement(document, properties, WORD_NAMESPACE, 'w:sectPr');
  const type = appendNamespacedElement(document, section, WORD_NAMESPACE, 'w:type');
  type.setAttributeNS(WORD_NAMESPACE, 'w:val', 'nextPage');

  const pageSize = appendNamespacedElement(document, section, WORD_NAMESPACE, 'w:pgSz');
  pageSize.setAttributeNS(WORD_NAMESPACE, 'w:w', String(A4_WIDTH_TWIPS));
  pageSize.setAttributeNS(WORD_NAMESPACE, 'w:h', String(A4_HEIGHT_TWIPS));

  const margins = appendNamespacedElement(document, section, WORD_NAMESPACE, 'w:pgMar');
  for (const edge of ['top', 'right', 'bottom', 'left', 'header', 'footer', 'gutter']) {
    margins.setAttributeNS(WORD_NAMESPACE, `w:${edge}`, '0');
  }

  return paragraph;
}

function getNextRelationshipId(document: XMLDocument): string {
  const ids = Array.from(document.getElementsByTagNameNS(RELATIONSHIPS_NAMESPACE, 'Relationship'))
    .map((relationship) => relationship.getAttribute('Id') ?? '')
    .map((id) => Number(id.match(/^rId(\d+)$/)?.[1] ?? 0));
  return `rId${Math.max(0, ...ids) + 1}`;
}

function getNextDrawingId(document: XMLDocument): number {
  const ids = Array.from(document.getElementsByTagNameNS(DRAWING_NAMESPACE, 'docPr'))
    .map((drawing) => Number(drawing.getAttribute('id')))
    .filter(Number.isSafeInteger);
  return Math.max(0, ...ids) + 1;
}

function ensureJpegContentType(document: XMLDocument): void {
  const hasJpegType = Array.from(
    document.getElementsByTagNameNS(
      'http://schemas.openxmlformats.org/package/2006/content-types',
      'Default',
    ),
  ).some((entry) => entry.getAttribute('Extension')?.toLowerCase() === 'jpg');
  if (hasJpegType) return;

  const root = document.documentElement;
  const defaultType = document.createElementNS(root.namespaceURI, 'Default');
  defaultType.setAttribute('Extension', 'jpg');
  defaultType.setAttribute('ContentType', 'image/jpeg');
  root.appendChild(defaultType);
}

export async function combineCoverWithImportedDocx(
  file: File,
  coverJpegDataUrl: string,
): Promise<Blob> {
  if (!file.name.toLowerCase().endsWith('.docx')) {
    throw new Error('Choose a Word document (.docx) to combine with the cover.');
  }
  if (file.size === 0 || file.size > MAX_DOCUMENT_SIZE_BYTES) {
    throw new Error('Choose a .docx file smaller than 25 MB.');
  }

  let zip: JSZip;
  try {
    const jsZipModule = await import('jszip');
    zip = await jsZipModule.default.loadAsync(file);
  } catch {
    throw new Error('The selected file is not a valid .docx document.');
  }

  const documentPart = zip.file(DOCUMENT_XML_PATH);
  const contentTypesPart = zip.file(CONTENT_TYPES_PATH);
  if (!documentPart || !contentTypesPart) {
    throw new Error('The selected file is missing required Word document parts.');
  }

  const [documentXml, contentTypesXml] = await Promise.all([
    documentPart.async('string'),
    contentTypesPart.async('string'),
  ]);
  const document = parseXml(documentXml, 'Word document XML');
  const body = document.getElementsByTagNameNS(WORD_NAMESPACE, 'body')[0];
  if (!body) {
    throw new Error('The selected file does not contain a supported Word document body.');
  }

  const relationshipsPart = zip.file(DOCUMENT_RELS_PATH);
  const relationships = relationshipsPart
    ? parseXml(await relationshipsPart.async('string'), 'Word relationships')
    : document.implementation.createDocument(RELATIONSHIPS_NAMESPACE, 'Relationships');
  const relationshipRoot = relationships.documentElement;
  const relationshipId = getNextRelationshipId(relationships);
  let coverImagePath = 'word/media/verve-cover.jpg';
  let coverImageIndex = 1;
  while (zip.file(coverImagePath)) {
    coverImagePath = `word/media/verve-cover-${coverImageIndex}.jpg`;
    coverImageIndex += 1;
  }
  const relationship = relationships.createElementNS(
    RELATIONSHIPS_NAMESPACE,
    'Relationship',
  );
  relationship.setAttribute('Id', relationshipId);
  relationship.setAttribute('Type', `${OFFICE_RELATIONSHIPS_NAMESPACE}/image`);
  relationship.setAttribute('Target', coverImagePath.slice('word/'.length));
  relationshipRoot.appendChild(relationship);

  const contentTypes = parseXml(contentTypesXml, 'content types');
  ensureJpegContentType(contentTypes);

  const coverImage = await fetch(coverJpegDataUrl).then(async (response) => {
    if (!response.ok) throw new Error('Could not prepare the cover page image.');
    return response.blob();
  });
  const imageParagraph = createCoverParagraph(
    document,
    relationshipId,
    getNextDrawingId(document),
  );
  const sectionParagraph = createCoverSectionParagraph(document);
  const firstBodyChild = body.firstChild;
  body.insertBefore(imageParagraph, firstBodyChild);
  body.insertBefore(sectionParagraph, firstBodyChild);

  zip.file(coverImagePath, coverImage);
  zip.file(DOCUMENT_XML_PATH, new XMLSerializer().serializeToString(document));
  zip.file(DOCUMENT_RELS_PATH, new XMLSerializer().serializeToString(relationships));
  zip.file(CONTENT_TYPES_PATH, new XMLSerializer().serializeToString(contentTypes));

  return zip.generateAsync({
    type: 'blob',
    mimeType: DOCX_CONTENT_TYPE,
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

export function downloadImportedDocx(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
