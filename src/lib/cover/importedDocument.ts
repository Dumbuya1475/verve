import JSZip from 'jszip';

const DOCUMENT_XML_PATH = 'word/document.xml';
const DOCUMENT_RELS_PATH = 'word/_rels/document.xml.rels';
const CONTENT_TYPES_PATH = '[Content_Types].xml';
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
const DOCX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function parseXml(xml: string, partName: string): XMLDocument {
  const parsed = new DOMParser().parseFromString(xml, 'application/xml');
  if (parsed.getElementsByTagName('parsererror').length > 0) {
    throw new Error(`The imported document contains invalid ${partName}.`);
  }
  return parsed;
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
    zip = await JSZip.loadAsync(file);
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
