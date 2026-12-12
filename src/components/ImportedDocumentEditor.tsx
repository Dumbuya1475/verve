'use client';

import { Extension, Node, type Editor } from '@tiptap/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChangeEvent,
  ClipboardEvent,
  ComponentProps,
  CSSProperties,
} from 'react';
import { Color } from '@tiptap/extension-color';
import { FontFamily } from '@tiptap/extension-font-family';
import Image from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table/kit';
import TextAlign from '@tiptap/extension-text-align';
import { FontSize, TextStyle } from '@tiptap/extension-text-style';
import Underline from '@tiptap/extension-underline';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Icon } from '@/components/Icon';
import {
  documentHasTableOfContents,
  type ImportedDocumentPageSettings,
} from '@/lib/cover/importedDocument';

type ImportedDocumentEditorProps = {
  initialHtml: string;
  initialPageSettings: ImportedDocumentPageSettings;
  initialTocDepth: number;
  readOnly?: boolean;
  onChange: (html: string) => void;
  onHeadingPageNumbersChange: (pageNumbers: number[]) => void;
  onPageSettingsChange: (settings: ImportedDocumentPageSettings) => void;
  onTocDepthChange: (depth: number) => void;
  onError: (message: string) => void;
};

type DocumentHeading = {
  text: string;
  level: number;
  position: number;
};

type DocumentPageLayout = {
  top: number;
  height: number;
};

const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;
const PAGE_BREAK_MARKER = 'VERVE_IMPORTED_PAGE_BREAK';
const PAGE_GAP_PX = 28;
const MAX_PASTED_PAGE_CHARACTERS = 1800;
const HEADING_LEVELS = [1, 2, 3] as const;
const LINE_HEIGHTS = ['1', '1.15', '1.5', '2'] as const;
const PAGE_PRESETS = [
  { name: 'A4', width: 11906, height: 16838 },
  { name: 'Letter', width: 12240, height: 15840 },
  { name: 'Legal', width: 12240, height: 20160 },
  { name: 'A3', width: 16838, height: 23811 },
] as const;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function splitPlainTextIntoChunks(text: string, maxLength: number): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const token of text.replace(/\r\n?/g, '\n').match(/\S+|\s+/g) ?? []) {
    let remaining = token;
    while (remaining.length > 0) {
      const available = maxLength - current.length;
      if (remaining.length <= available) {
        current += remaining;
        remaining = '';
      } else if (current.length > 0) {
        chunks.push(current.trimEnd());
        current = '';
        remaining = remaining.trimStart();
      } else {
        chunks.push(remaining.slice(0, maxLength));
        remaining = remaining.slice(maxLength).trimStart();
      }
    }
  }
  if (current.trim()) chunks.push(current.trimEnd());
  return chunks;
}

function formatPastedPlainText(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const leadingSpaces = line.match(/^ +/)?.[0] ?? '';
      return (
        '&nbsp;'.repeat(leadingSpaces.length) +
        escapeHtml(line.slice(leadingSpaces.length))
      );
    })
    .join('<br>');
}

const LineHeight = Extension.create({
  name: 'lineHeight',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (element) => element.style.lineHeight || null,
            renderHTML: (attributes) =>
              attributes.lineHeight
                ? { style: `line-height: ${attributes.lineHeight}` }
                : {},
          },
        },
      },
    ];
  },
});

const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: false,
  parseHTML() {
    return [{ tag: 'div[data-page-break]' }];
  },
  renderHTML() {
    return [
      'div',
      { 'data-page-break': 'true', class: 'imported-document-page-break' },
    ];
  },
  addKeyboardShortcuts() {
    return {
      'Mod-Enter': () => this.editor.commands.insertContent({ type: this.name }),
    };
  },
});

function getDocumentHeadings(currentEditor: Editor): DocumentHeading[] {
  const headings: DocumentHeading[] = [];
  currentEditor.state.doc.descendants((node, position) => {
    if (node.type.name !== 'heading') return;
    const text = node.textContent.trim();
    if (text) {
      headings.push({
        text,
        level: Number(node.attrs.level) || 1,
        position: position + 1,
      });
    }
  });
  return headings;
}

function IconButton({
  label,
  icon,
  disabled,
  pressed,
  onClick,
}: {
  label: string;
  icon: ComponentProps<typeof Icon>['name'];
  disabled: boolean;
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="imported-document-tool focus-ring"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );
}

export function ImportedDocumentEditor({
  initialHtml,
  initialPageSettings,
  initialTocDepth,
  readOnly = false,
  onChange,
  onHeadingPageNumbersChange,
  onPageSettingsChange,
  onTocDepthChange,
  onError,
}: ImportedDocumentEditorProps) {
  const [imageInputKey, setImageInputKey] = useState(0);
  const [headings, setHeadings] = useState<DocumentHeading[]>([]);
  const [headingPages, setHeadingPages] = useState<Record<number, number>>({});
  const [pageLayouts, setPageLayouts] = useState<DocumentPageLayout[]>([]);
  const [canvasWidth, setCanvasWidth] = useState(0);
  const [activeHeadingLevel, setActiveHeadingLevel] = useState(0);
  const [activeLineHeight, setActiveLineHeight] = useState('');
  const paperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const pageSettings = initialPageSettings;
  const tocDepth = initialTocDepth;
  const [hasExistingToc] = useState(() => documentHasTableOfContents(initialHtml));
  const visibleHeadings = headings.filter((heading) => heading.level <= tocDepth);
  const updateHeadingLevel = (currentEditor: Editor) => {
    setActiveHeadingLevel(
      currentEditor.isActive('heading')
        ? Number(currentEditor.getAttributes('heading').level) || 1
        : 0,
    );
    const attributes = currentEditor.isActive('heading')
      ? currentEditor.getAttributes('heading')
      : currentEditor.getAttributes('paragraph');
    const lineHeight = String(attributes.lineHeight ?? '');
    setActiveLineHeight(
      LINE_HEIGHTS.some((value) => value === lineHeight) ? lineHeight : '',
    );
  };
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ underline: false, hardBreak: false }),
      LineHeight,
      Underline,
      TextStyle,
      FontSize,
      Color,
      FontFamily,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Image.configure({ allowBase64: true, resize: { enabled: true } }),
      TableKit,
      PageBreak,
    ],
    content: initialHtml,
    editable: !readOnly,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: 'imported-document-prosemirror focus:outline-none',
        'aria-label': readOnly
          ? 'Preview imported assignment document'
          : 'Edit imported assignment document',
      },
    },
    onCreate: ({ editor: currentEditor }) => {
      setHeadings(getDocumentHeadings(currentEditor));
      updateHeadingLevel(currentEditor);
    },
    onUpdate: ({ editor: currentEditor }) => {
      onChange(currentEditor.getHTML());
      setHeadings(getDocumentHeadings(currentEditor));
      updateHeadingLevel(currentEditor);
    },
    onSelectionUpdate: ({ editor: currentEditor }) => updateHeadingLevel(currentEditor),
  });

  const readImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        editor?.chain().focus().setImage({ src: reader.result, alt: file.name }).run();
        return;
      }
      onError('Could not read the selected image.');
    };
    reader.onerror = () => onError('Could not read the selected image.');
    reader.readAsDataURL(file);
  };

  const insertImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      onError('Choose an image file to insert.');
      return;
    }
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      onError('Choose an image smaller than 10 MB.');
      return;
    }
    onError('');
    readImage(file);
  };

  const addImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    setImageInputKey((key) => key + 1);
    if (file) insertImageFile(file);
  };

  const pasteImage = (event: ClipboardEvent<HTMLDivElement>) => {
    const item = Array.from(event.clipboardData.items).find(
      (clipboardItem) =>
        clipboardItem.kind === 'file' && clipboardItem.type.startsWith('image/'),
    );
    const file = item?.getAsFile();
    if (file) {
      event.preventDefault();
      insertImageFile(file);
      return;
    }

    const plainText = event.clipboardData.getData('text/plain');
    if (!plainText || event.clipboardData.getData('text/html') || !editor) return;
    const fontSize =
      Number.parseFloat(window.getComputedStyle(editor.view.dom).fontSize) || 16;
    const lineHeight =
      Number.parseFloat(window.getComputedStyle(editor.view.dom).lineHeight) ||
      fontSize * 1.7;
    const contentWidth = Math.max(
      1,
      pageWidthPx -
        (pageSettings.margins.left + pageSettings.margins.right) / 15,
    );
    const contentHeight = Math.max(
      1,
      pageHeightPx -
        (pageSettings.margins.top + pageSettings.margins.bottom) / 15,
    );
    const averageCharacterWidth = fontSize * 0.52;
    const estimatedPageCapacity = Math.floor(
      (contentWidth / averageCharacterWidth) *
        (contentHeight / lineHeight) *
        0.8,
    );
    const maxLength = Math.max(
      160,
      Math.min(MAX_PASTED_PAGE_CHARACTERS, estimatedPageCapacity),
    );
    const normalizedText = plainText.replace(/\r\n?/g, '\n');
    const chunks = splitPlainTextIntoChunks(normalizedText, maxLength);
    if (
      chunks.length <= 1 &&
      !normalizedText.includes('\n')
    ) {
      return;
    }

    event.preventDefault();
    const html = chunks
      .map(
        (chunk, index) =>
          `${index > 0 ? `<div data-page-break="true">${PAGE_BREAK_MARKER}</div>` : ''}<p>${formatPastedPlainText(chunk)}</p>`,
      )
      .join('');
    editor.chain().focus().insertContent(html).run();
  };

  const setMargin = (
    edge: keyof ImportedDocumentPageSettings['margins'],
    rawValue: string,
  ) => {
    const inches = Number(rawValue);
    if (!Number.isFinite(inches) || inches < 0 || inches > 3) return;
    onPageSettingsChange({
      ...pageSettings,
      margins: { ...pageSettings.margins, [edge]: Math.round(inches * 1440) },
    });
  };

  const changePagePreset = (name: string) => {
    const preset = PAGE_PRESETS.find((item) => item.name === name);
    if (!preset) return;
    const landscape = pageSettings.width > pageSettings.height;
    onPageSettingsChange({
      ...pageSettings,
      width: landscape ? preset.height : preset.width,
      height: landscape ? preset.width : preset.height,
    });
  };

  const setOrientation = (orientation: 'portrait' | 'landscape') => {
    const isLandscape = pageSettings.width > pageSettings.height;
    if ((orientation === 'landscape') === isLandscape) return;
    onPageSettingsChange({
      ...pageSettings,
      width: pageSettings.height,
      height: pageSettings.width,
    });
  };

  const matchedPreset = PAGE_PRESETS.find(
    ({ width, height }) =>
      (width === pageSettings.width && height === pageSettings.height) ||
      (height === pageSettings.width && width === pageSettings.height),
  );
  const pageWidthPx = pageSettings.width / 15;
  const pageHeightPx = pageSettings.height / 15;
  const pageRenderScale =
    canvasWidth > 0 ? Math.min(1, canvasWidth / pageWidthPx) : 1;
  const visiblePageLayouts =
    pageLayouts.length > 0 ? pageLayouts : [{ top: 0, height: pageHeightPx }];
  const lastPageLayout = visiblePageLayouts[visiblePageLayouts.length - 1];
  const pageStyle: CSSProperties = {
    width: `${pageWidthPx}px`,
    maxWidth: '100%',
    height: `${lastPageLayout.top + lastPageLayout.height}px`,
    boxSizing: 'border-box',
    paddingTop: `${pageSettings.margins.top / 15}px`,
    paddingRight: `${(pageSettings.margins.right / 15) * pageRenderScale}px`,
    paddingBottom: `${pageSettings.margins.bottom / 15}px`,
    paddingLeft: `${(pageSettings.margins.left / 15) * pageRenderScale}px`,
    backgroundColor: 'var(--outline-variant)',
    position: 'relative',
  };

  const paginateDocument = useCallback(() => {
    if (!editor || !paperRef.current) return;
    const paper = paperRef.current;
    const editorRoot = editor.view.dom;
    const contentsPreview = paper.querySelector('.imported-document-contents-preview');
    const contentsBlocks = contentsPreview
      ? Array.from(contentsPreview.children).filter(
          (child): child is HTMLElement => child instanceof HTMLElement,
        )
      : [];
    const editorBlocks = Array.from(editorRoot.children).flatMap((child) =>
      child instanceof HTMLElement && child.matches('ol,ul')
        ? Array.from(child.children).filter(
            (item): item is HTMLElement => item instanceof HTMLElement,
          )
        : child instanceof HTMLElement
          ? [child]
          : [],
    );
    const blocks = [...contentsBlocks, ...editorBlocks];

    for (const block of blocks) {
      if (block.dataset.verveAutoPageGap === 'true') {
        block.style.marginTop = block.dataset.verveBaseMarginTop ?? '';
        delete block.dataset.verveAutoPageGap;
      } else if (block.dataset.verveBaseMarginTop === undefined) {
        block.dataset.verveBaseMarginTop = block.style.marginTop;
      }
      if (block.dataset.verveAutoPageBreakHeight === 'true') {
        block.style.height = '';
        delete block.dataset.verveAutoPageBreakHeight;
      }
    }

    const paperTop = paper.getBoundingClientRect().top;
    const topMargin = pageSettings.margins.top / 15;
    const bottomMargin = pageSettings.margins.bottom / 15;
    const pages: DocumentPageLayout[] = [];
    let pageTop = 0;
    let pageContentBottom = topMargin;
    const getCurrentPageHeight = () =>
      Math.ceil(
        Math.min(
          pageHeightPx,
          Math.max(
            topMargin + bottomMargin,
            pageContentBottom - pageTop + bottomMargin,
          ),
        ),
      );

    blocks.forEach((block, index) => {
      if (contentsBlocks.length > 0 && index === contentsBlocks.length) {
        const pageHeight = getCurrentPageHeight();
        pages.push({ top: pageTop, height: pageHeight });
        pageTop += pageHeight + PAGE_GAP_PX;
        pageContentBottom = pageTop + topMargin;
      }

      let currentTop = block.getBoundingClientRect().top - paperTop;
      const height = block.getBoundingClientRect().height;
      const contentTop = pageTop + topMargin;
      const isPageBreak = block.matches('.imported-document-page-break');

      if (isPageBreak) {
        const pageHeight = getCurrentPageHeight();
        pages.push({ top: pageTop, height: pageHeight });
        const nextPageTop = pageTop + pageHeight + PAGE_GAP_PX;
        const nextBlock = blocks[index + 1];
        const nextBlockMarginTop = nextBlock
          ? Number.parseFloat(window.getComputedStyle(nextBlock).marginTop) || 0
          : 0;
        block.style.height = `${Math.max(
          1,
          nextPageTop - currentTop - nextBlockMarginTop,
        )}px`;
        block.dataset.verveAutoPageBreakHeight = 'true';
        pageTop = nextPageTop;
        pageContentBottom = pageTop + topMargin;
        return;
      }

      if (currentTop < contentTop) {
        const baseMargin =
          Number.parseFloat(window.getComputedStyle(block).marginTop) || 0;
        block.style.marginTop = `${baseMargin + contentTop - currentTop}px`;
        block.dataset.verveAutoPageGap = 'true';
        currentTop = block.getBoundingClientRect().top - paperTop;
      } else if (
        currentTop + height > pageTop + pageHeightPx - bottomMargin &&
        (height <= pageHeightPx - topMargin - bottomMargin ||
          currentTop > contentTop)
      ) {
        pages.push({ top: pageTop, height: pageHeightPx });
        pageTop += pageHeightPx + PAGE_GAP_PX;
        const nextTop = pageTop + topMargin;
        const baseMargin =
          Number.parseFloat(window.getComputedStyle(block).marginTop) || 0;
        block.style.marginTop = `${baseMargin + nextTop - currentTop}px`;
        block.dataset.verveAutoPageGap = 'true';
        currentTop = block.getBoundingClientRect().top - paperTop;
      }

      pageContentBottom = Math.max(pageContentBottom, currentTop + height);
    });

    if (pages.length === 0 || pageContentBottom > pageTop) {
      pages.push({ top: pageTop, height: getCurrentPageHeight() });
    }
    setPageLayouts((current) =>
      current.length === pages.length &&
      current.every(
        (page, index) =>
          page.top === pages[index].top &&
          page.height === pages[index].height,
      )
        ? current
        : pages,
    );

    const updatedPageNumbers: Record<number, number> = {};
    for (const heading of headings) {
      try {
        const headingTop = editor.view.coordsAtPos(heading.position).top - paperTop;
        const pageIndex = pages.findIndex(
          (page, index) =>
            headingTop >= page.top &&
            (index === pages.length - 1 || headingTop < pages[index + 1].top),
        );
        updatedPageNumbers[heading.position] = Math.max(0, pageIndex + 1);
      } catch {
        continue;
      }
    }
    setHeadingPages((current) => {
      const keys = Object.keys(updatedPageNumbers);
      if (
        keys.length === Object.keys(current).length &&
        keys.every((key) => current[Number(key)] === updatedPageNumbers[Number(key)])
      ) {
        return current;
      }
      return updatedPageNumbers;
    });
    onHeadingPageNumbersChange(
      headings.map((heading) => updatedPageNumbers[heading.position] ?? 1),
    );
  }, [
    editor,
    headings,
    onHeadingPageNumbersChange,
    pageHeightPx,
    pageSettings.margins.bottom,
    pageSettings.margins.top,
  ]);

  const insertPageBreak = useCallback(() => {
    if (!editor) return;
    editor.chain().focus().insertContent({ type: 'pageBreak' }).run();
    window.requestAnimationFrame(paginateDocument);
  }, [editor, paginateDocument]);

  useEffect(() => {
    if (!editor) return;
    let frame = 0;
    const schedulePagination = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(paginateDocument);
    };
    editor.on('update', schedulePagination);
    window.addEventListener('resize', schedulePagination);
    schedulePagination();
    return () => {
      editor.off('update', schedulePagination);
      window.removeEventListener('resize', schedulePagination);
      window.cancelAnimationFrame(frame);
    };
  }, [canvasWidth, editor, paginateDocument]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setCanvasWidth(entry.contentRect.width);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const goToHeading = (position: number) => {
    editor?.chain().focus().setTextSelection(position).scrollIntoView().run();
  };

  return (
    <div
      className={`grid items-start gap-4 ${
        readOnly ? 'grid-cols-1' : 'xl:grid-cols-[280px_minmax(0,1fr)]'
      }`}
    >
      {!readOnly ? <aside className="imported-document-sidebar custom-scrollbar">
        <details className="imported-document-panel" open>
          <summary className="imported-document-panel-title">Text &amp; formatting</summary>
          <div className="grid grid-cols-4 gap-1.5">
            <IconButton
              label="Bold"
              icon="format_bold"
              disabled={!editor}
              pressed={editor?.isActive('bold') ?? false}
              onClick={() => editor?.chain().focus().toggleBold().run()}
            />
            <IconButton
              label="Italic"
              icon="format_italic"
              disabled={!editor}
              pressed={editor?.isActive('italic') ?? false}
              onClick={() => editor?.chain().focus().toggleItalic().run()}
            />
            <IconButton
              label="Underline"
              icon="format_underlined"
              disabled={!editor}
              pressed={editor?.isActive('underline') ?? false}
              onClick={() => editor?.chain().focus().toggleUnderline().run()}
            />
            <IconButton
              label="Heading 1"
              icon="heading"
              disabled={!editor}
              pressed={editor?.isActive('heading', { level: 1 }) ?? false}
              onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="imported-document-field">
              <span><Icon name="font" /> Font family</span>
              <select
                aria-label="Font family"
                defaultValue=""
                disabled={!editor}
                onChange={(event) => {
                  if (event.target.value) {
                    editor?.chain().focus().setFontFamily(event.target.value).run();
                  } else {
                    editor?.chain().focus().unsetFontFamily().run();
                  }
                }}
              >
                <option value="">Default</option>
                <option value="Arial">Arial</option>
                <option value="Calibri">Calibri</option>
                <option value="Times New Roman">Times New Roman</option>
                <option value="Tahoma">Tahoma</option>
              </select>
            </label>
            <label className="imported-document-field">
              <span><Icon name="font" /> Font size</span>
              <select
                aria-label="Font size"
                defaultValue=""
                disabled={!editor}
                onChange={(event) => {
                  if (event.target.value) {
                    editor?.chain().focus().setFontSize(event.target.value).run();
                  } else {
                    editor?.chain().focus().unsetFontSize().run();
                  }
                }}
              >
                <option value="">Default</option>
                <option value="10pt">10 pt</option>
                <option value="11pt">11 pt</option>
                <option value="12pt">12 pt</option>
                <option value="14pt">14 pt</option>
                <option value="16pt">16 pt</option>
                <option value="18pt">18 pt</option>
                <option value="24pt">24 pt</option>
                <option value="36pt">36 pt</option>
              </select>
            </label>
          </div>
          <label className="imported-document-field">
            <span>Line height</span>
            <select
              aria-label="Line height"
              value={activeLineHeight}
              disabled={!editor}
              onChange={(event) => {
                const nodeType = editor?.isActive('heading')
                  ? 'heading'
                  : 'paragraph';
                editor
                  ?.chain()
                  .focus()
                  .updateAttributes(nodeType, {
                    lineHeight: event.target.value || null,
                  })
                  .run();
              }}
            >
              <option value="">Default</option>
              <option value="1">Single</option>
              <option value="1.15">1.15</option>
              <option value="1.5">1.5</option>
              <option value="2">Double</option>
            </select>
          </label>
          <label className="imported-document-field">
            <span><Icon name="heading" /> Paragraph style</span>
            <select
              aria-label="Paragraph style"
              value={activeHeadingLevel}
              disabled={!editor}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (value === 0) {
                  editor?.chain().focus().setParagraph().run();
                } else {
                  const level = HEADING_LEVELS.find((item) => item === value);
                  if (level) editor?.chain().focus().setHeading({ level }).run();
                }
              }}
            >
              <option value={0}>Paragraph</option>
              <option value={1}>Heading 1</option>
              <option value={2}>Heading 2</option>
              <option value={3}>Heading 3</option>
            </select>
          </label>
          <label className="imported-document-field">
            <span><Icon name="palette" /> Text color</span>
            <input
              type="color"
              aria-label="Text color"
              disabled={!editor}
              onChange={(event) => editor?.chain().focus().setColor(event.target.value).run()}
            />
          </label>
          <div className="grid grid-cols-4 gap-1.5">
            <IconButton
              label="Align left"
              icon="align_left"
              disabled={!editor}
              onClick={() => editor?.chain().focus().setTextAlign('left').run()}
            />
            <IconButton
              label="Center align"
              icon="align_center"
              disabled={!editor}
              onClick={() => editor?.chain().focus().setTextAlign('center').run()}
            />
            <IconButton
              label="Bulleted list"
              icon="list_bulleted"
              disabled={!editor}
              pressed={editor?.isActive('bulletList') ?? false}
              onClick={() => editor?.chain().focus().toggleBulletList().run()}
            />
            <IconButton
              label="Numbered list"
              icon="list_numbered"
              disabled={!editor}
              pressed={editor?.isActive('orderedList') ?? false}
              onClick={() => editor?.chain().focus().toggleOrderedList().run()}
            />
          </div>
        </details>

        <details className="imported-document-panel" open>
          <summary className="imported-document-panel-title">
            <Icon name="page_size" /> Page layout
          </summary>
          <label className="imported-document-field">
            <span><Icon name="page_size" /> Page size</span>
            <select
              aria-label="Page size"
              value={matchedPreset?.name ?? 'custom'}
              onChange={(event) => changePagePreset(event.target.value)}
            >
              {matchedPreset ? null : <option value="custom">Custom</option>}
              {PAGE_PRESETS.map(({ name }) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label className="imported-document-field">
            <span>Orientation</span>
            <select
              aria-label="Page orientation"
              value={pageSettings.width > pageSettings.height ? 'landscape' : 'portrait'}
              onChange={(event) =>
                setOrientation(event.target.value === 'landscape' ? 'landscape' : 'portrait')
              }
            >
              <option value="portrait">Portrait</option>
              <option value="landscape">Landscape</option>
            </select>
          </label>
          <div className="imported-document-margin-grid">
            {(['top', 'right', 'bottom', 'left'] as const).map((edge) => (
              <label className="imported-document-field" key={edge}>
                <span>{edge[0].toUpperCase()}{edge.slice(1)} margin</span>
                <input
                  type="number"
                  aria-label={`${edge} margin in inches`}
                  min="0"
                  max="3"
                  step="0.1"
                  value={(pageSettings.margins[edge] / 1440).toFixed(2)}
                  onChange={(event) => setMargin(edge, event.target.value)}
                />
              </label>
            ))}
          </div>
        </details>

        <details className="imported-document-panel" open>
          <summary className="imported-document-panel-title">Insert</summary>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="imported-document-action focus-ring"
              disabled={!editor}
              onClick={() =>
                editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
              }
            >
              <Icon name="table" /> Table
            </button>
            <label className="imported-document-action focus-ring">
              <Icon name="image" /> Image
              <input
                key={imageInputKey}
                className="sr-only"
                type="file"
                accept="image/*"
                onChange={addImage}
                disabled={!editor}
              />
            </label>
            <button
              type="button"
              className="imported-document-action focus-ring col-span-2"
              title="Insert page break (Ctrl+Enter)"
              aria-keyshortcuts="Control+Enter Meta+Enter"
              disabled={!editor}
              onClick={insertPageBreak}
            >
              <Icon name="page_break" /> Insert page break
            </button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              className="imported-document-action focus-ring"
              aria-label="Undo"
              disabled={!editor?.can().undo()}
              onClick={() => editor?.chain().focus().undo().run()}
            >
              <Icon name="history" /> Undo
            </button>
            <button
              type="button"
              className="imported-document-action focus-ring"
              aria-label="Redo"
              disabled={!editor?.can().redo()}
              onClick={() => editor?.chain().focus().redo().run()}
            >
              <Icon name="redo" /> Redo
            </button>
          </div>
        </details>

        <details className="imported-document-panel" open aria-labelledby="document-contents-title">
          <summary id="document-contents-title" className="imported-document-panel-title">
            <Icon name="contents" /> Table of contents
          </summary>
          <label className="imported-document-field mb-2">
            <span>Include heading levels</span>
            <select
              aria-label="Table of contents heading depth"
              value={tocDepth}
              onChange={(event) => onTocDepthChange(Number(event.target.value))}
            >
              <option value={1}>1</option>
              <option value={2}>1, 2</option>
              <option value={3}>1, 2, 3</option>
            </select>
          </label>
          <p className="mb-2 text-xs text-secondary">
            Choose the heading levels shown in the contents on the page. Select a heading below to
            jump to it.
          </p>
          {visibleHeadings.length > 0 ? (
            <nav aria-label="Document table of contents" className="grid gap-1">
              {visibleHeadings.map((heading, index) => (
                <button
                  type="button"
                  key={`${heading.position}-${index}`}
                  className="imported-document-outline-link"
                  style={{ paddingLeft: `${0.5 + (heading.level - 1) * 0.65}rem` }}
                  onClick={() => goToHeading(heading.position)}
                >
                  <span>{heading.text}</span>
                  <span className="imported-document-page-number">
                    {headingPages[heading.position] ?? '—'}
                  </span>
                </button>
              ))}
            </nav>
          ) : (
            <p className="text-sm text-secondary">
              Apply a heading style to generate the contents list.
            </p>
          )}
        </details>
      </aside> : null}

      <div
        ref={canvasRef}
        className="min-w-0 overflow-auto rounded-container bg-surface p-3 sm:p-6"
        onPaste={pasteImage}
      >
        <div
          ref={paperRef}
          className="imported-document-paper mx-auto overflow-hidden rounded-control border border-outline-variant/30 shadow-soft"
          style={pageStyle}
        >
          <div className="imported-document-page-backgrounds" aria-hidden="true">
            {visiblePageLayouts.map((page, index) => (
              <div
                className="imported-document-page-background"
                key={`${page.top}-${index}`}
                style={{ top: `${page.top}px`, height: `${page.height}px` }}
              />
            ))}
          </div>
          {visibleHeadings.length > 0 && !hasExistingToc ? (
            <section className="imported-document-contents-preview" aria-label="Generated table of contents">
              <h3>Contents</h3>
              <p className="imported-document-contents-description">
                Generated from headings and included in Word exports. Word refreshes exported page
                references; the on-screen numbers are a layout preview.
              </p>
              {visibleHeadings.map((heading, index) => (
                <button
                  type="button"
                  className="imported-document-contents-entry"
                  key={`${heading.position}-${index}`}
                  style={{ paddingLeft: `${(heading.level - 1) * 16}px` }}
                  onClick={() => goToHeading(heading.position)}
                >
                  <span>{heading.text}</span>
                  <span className="imported-document-contents-leader" aria-hidden="true" />
                  <span>{headingPages[heading.position] ?? '—'}</span>
                </button>
              ))}
              <hr />
            </section>
          ) : null}
          <EditorContent editor={editor} className="imported-document-editor" />
        </div>
      </div>
    </div>
  );
}
