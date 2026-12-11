import type { ReactNode } from 'react';

export type IconName =
  | 'home'
  | 'description'
  | 'picture_as_pdf'
  | 'print'
  | 'chat'
  | 'zoom_in'
  | 'add_circle'
  | 'add'
  | 'close'
  | 'upload_file'
  | 'cloud_upload'
  | 'cloud_off'
  | 'download'
  | 'file_download'
  | 'history'
  | 'check_circle'
  | 'psychology'
  | 'present_to_all'
  | 'auto_awesome'
  | 'settings'
  | 'play_circle'
  | 'unfold_more'
  | 'lock'
  | 'publish'
  | 'archive'
  | 'gif_box'
  | 'send'
  | 'share'
  | 'link'
  | 'arrow_outward'
  | 'arrow_back'
  | 'edit_note'
  | 'bookmark'
  | 'format_bold'
  | 'format_italic'
  | 'format_underlined'
  | 'font'
  | 'palette'
  | 'align_left'
  | 'align_center'
  | 'heading'
  | 'list_bulleted'
  | 'list_numbered'
  | 'table'
  | 'image'
  | 'redo'
  | 'page_break'
  | 'contents'
  | 'page_size'
  | 'margins';

const PATHS: Record<IconName, ReactNode> = {
  home: (
    <>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V21h5v-6h4v6h5V9.5" />
    </>
  ),
  description: (
    <>
      <path d="M6 2.5h8L19.5 8v13.5h-13.5z" />
      <path d="M13.5 2.5V8H19.5" />
      <path d="M9 13h6M9 16.5h6" />
    </>
  ),
  picture_as_pdf: (
    <>
      <path d="M6 2.5h8L19.5 8v13.5h-13.5z" />
      <path d="M13.5 2.5V8H19.5" />
      <path d="M9 13h6M9 16.5h4" />
    </>
  ),
  print: (
    <>
      <path d="M7 8V3.5h10V8" />
      <path d="M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" />
      <path d="M7 14h10v7H7z" />
      <path d="M17 11.5h.01" />
    </>
  ),
  chat: (
    <>
      <path d="M4 4.5h16v10.5H9.5L4 19.5z" />
      <path d="M8 8.5h8M8 12h5" />
    </>
  ),
  zoom_in: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M11 8.5v5M8.5 11h5M16.2 16.2 21 21" />
    </>
  ),
  add_circle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8.5v7M8.5 12h7" />
    </>
  ),
  add: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  upload_file: (
    <>
      <path d="M6 2.5h8L19.5 8v13.5h-13.5z" />
      <path d="M12 11v6m0-6-2.5 2.5M12 11l2.5 2.5" />
    </>
  ),
  cloud_upload: (
    <>
      <path d="M12 15V6.5m0 0L8.5 10M12 6.5 15.5 10" />
      <path d="M4 15.5v3.5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3.5" />
    </>
  ),
  cloud_off: (
    <>
      <path d="M6.5 18.5a4 4 0 0 1-.6-7.9A6 6 0 0 1 17.2 9.3a3.8 3.8 0 0 1 .8 7.5" />
      <path d="m4 4 16 16" />
    </>
  ),
  download: (
    <>
      <path d="M12 4.5V15m0 0 3.5-3.5M12 15 8.5 11.5" />
      <path d="M4 16.5V19a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2.5" />
    </>
  ),
  file_download: (
    <>
      <path d="M6 2.5h8L19.5 8v13.5h-13.5z" />
      <path d="M12 10v6m0 0 2.5-2.5M12 16l-2.5-2.5" />
    </>
  ),
  history: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" />
      <path d="M3.5 4v4.5h4.5" />
      <path d="M12 7.5V12l3 2.5" />
    </>
  ),
  check_circle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12.3 2.4 2.4 4.6-5.4" />
    </>
  ),
  psychology: (
    <>
      <path d="M9.5 4.5A2.8 2.8 0 0 0 6.7 7.3a2.8 2.8 0 0 0-1.9 2.6 2.8 2.8 0 0 0 1.7 2.6 2.8 2.8 0 0 0 3 3c.9 0 1.4.7 1.4 1.6v2.4h5v-1.8a4 4 0 0 0 1.9-7.2 3.8 3.8 0 0 0-3.4-5.7z" />
      <path d="M12 4.5v16" opacity="0" />
    </>
  ),
  present_to_all: (
    <>
      <rect x="3" y="4.5" width="18" height="11.5" rx="1.5" />
      <path d="M12 16v3.5M8.5 19.5h7" />
    </>
  ),
  auto_awesome: (
    <>
      <path d="M12 3.5 13.7 9l5.8 1.7-5.8 1.7L12 18l-1.7-5.6L4.5 10.7 10.3 9z" />
      <path d="M18.5 15.5c.3 1 1 1.7 2 2-1 .3-1.7 1-2 2-.3-1-1-1.7-2-2 1-.3 1.7-1 2-2Z" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v2.8M12 18.7v2.8M2.5 12h2.8M18.7 12h2.8M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" />
    </>
  ),
  play_circle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m10 8.8 5.5 3.2-5.5 3.2z" />
    </>
  ),
  unfold_more: <path d="m7 10.5 5-5 5 5M7 13.5l5 5 5-5" />,
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="1.5" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  publish: (
    <>
      <path d="M12 15.5v-11m0 0L8.5 8M12 4.5 15.5 8" />
      <path d="M4.5 20h15" />
    </>
  ),
  archive: (
    <>
      <rect x="3" y="4.5" width="18" height="4.5" rx="1" />
      <path d="M5.5 9v10a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9" />
      <path d="M10 13h4" />
    </>
  ),
  gif_box: (
    <>
      <rect x="3" y="6" width="18" height="14" rx="2" />
      <path d="M3 10.5h18" />
    </>
  ),
  send: (
    <>
      <path d="M21 3.5 10.5 14" />
      <path d="M21 3.5 14.2 20.5l-3.7-6.5-6.5-3.7z" />
    </>
  ),
  share: (
    <>
      <circle cx="18" cy="5" r="2.5" />
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="19" r="2.5" />
      <path d="m8.2 10.7 7.6-4.4M8.2 13.3l7.6 4.4" />
    </>
  ),
  link: (
    <>
      <path d="M10 13.5 14 9.5" />
      <path d="M8.2 16.2H7a4 4 0 0 1 0-8h4" />
      <path d="M16 7.8h1a4 4 0 1 1 0 8h-4" />
    </>
  ),
  arrow_outward: <path d="M7 17 17 7M8.5 7H17v8.5" />,
  arrow_back: <path d="M19 12H5m0 0 6-6m-6 6 6 6" />,
  bookmark: <path d="M6.5 3.5h11a1 1 0 0 1 1 1V21l-6.5-4-6.5 4V4.5a1 1 0 0 1 1-1Z" />,
  edit_note: (
    <>
      <path d="M4 20l1-4L16.6 4.4a2.1 2.1 0 0 1 3 3L8 19z" />
      <path d="m14.5 6.5 3 3" />
    </>
  ),
  format_bold: (
    <>
      <path d="M7 4h6a4 4 0 0 1 0 8H7z" />
      <path d="M7 12h7a4 4 0 0 1 0 8H7z" />
    </>
  ),
  format_italic: <path d="M14 4h-5m6 16h-5m3-16-5 16" />,
  format_underlined: (
    <>
      <path d="M7 4v6a5 5 0 0 0 10 0V4" />
      <path d="M5 20h14" />
    </>
  ),
  font: (
    <>
      <path d="m4 20 6.5-16h3L20 20" />
      <path d="M6.5 14h11" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18h1.2a2 2 0 0 0 1.4-3.4 1.8 1.8 0 0 1 1.3-3.1h1.2a4.9 4.9 0 0 0 4.9-4.9C22 5.9 17.5 3 12 3Z" />
      <circle cx="7.5" cy="10" r=".8" />
      <circle cx="10.5" cy="7" r=".8" />
      <circle cx="15" cy="7.5" r=".8" />
    </>
  ),
  align_left: <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />,
  align_center: <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />,
  heading: (
    <>
      <path d="M5 5v14M19 5v14M5 12h14" />
    </>
  ),
  list_bulleted: (
    <>
      <circle cx="5" cy="6" r="1" />
      <circle cx="5" cy="12" r="1" />
      <circle cx="5" cy="18" r="1" />
      <path d="M10 6h10M10 12h10M10 18h10" />
    </>
  ),
  list_numbered: (
    <>
      <path d="M4 5h2v3M4 8h2M4 11h2l-2 2h2M4 17c0-1 2-1 2 0s-2 1-2 2h2" />
      <path d="M10 6h10M10 12h10M10 18h10" />
    </>
  ),
  table: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="1" />
      <path d="M3 10h18M3 15h18M9 4v16M15 4v16" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9" r="1.5" />
      <path d="m4 17 5-5 3 3 3-4 5 6" />
    </>
  ),
  redo: (
    <>
      <path d="M20 11v5h-5" />
      <path d="M19 16a8 8 0 0 0-13-6L4 12" />
    </>
  ),
  page_break: (
    <>
      <path d="M5 3h9l5 5v4M14 3v5h5M5 3v18h5" />
      <path d="M3 15h5m8 0h5M10 15l2-2 2 2-2 2z" />
    </>
  ),
  contents: (
    <>
      <path d="M4 5h2M4 10h2M4 15h2M4 20h2M10 5h10M10 10h10M10 15h10M10 20h10" />
    </>
  ),
  page_size: (
    <>
      <path d="M6 3h9l4 4v14H6zM15 3v5h4" />
      <path d="M9 12h7M9 16h7" />
    </>
  ),
  margins: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="1" />
      <path d="M7 7h10v10H7z" />
    </>
  ),
};

export type IconProps = {
  name: IconName;
  className?: string;
};

/** Inline SVG icon — no webfont, works offline and paints instantly. */
export function Icon({ name, className = '' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={`inline-block shrink-0 ${className}`}
      style={{ fontSize: 'inherit' }}
    >
      {PATHS[name]}
    </svg>
  );
}
