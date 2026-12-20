import type { ReactElement } from 'react';

/** Original line icons (16 x 16) used by the engine toolbars. */

export type IconName =
  | 'select'
  | 'move'
  | 'rotate'
  | 'wire'
  | 'delete'
  | 'duplicate'
  | 'rotateLeft'
  | 'rotateRight'
  | 'undo'
  | 'redo'
  | 'focus'
  | 'fit'
  | 'reset'
  | 'settings'
  | 'cancel'
  | 'add';

const PATHS: Readonly<Record<IconName, ReactElement>> = {
  select: <path d="M3 2.5l9 4.2-3.9 1.4L6.7 12 3 2.5z" />,
  move: <path d="M8 1.8v12.4M1.8 8h12.4M8 1.8L6.2 3.6M8 1.8l1.8 1.8M8 14.2l-1.8-1.8M8 14.2l1.8-1.8M1.8 8l1.8-1.8M1.8 8l1.8 1.8M14.2 8l-1.8-1.8M14.2 8l-1.8 1.8" />,
  rotate: <path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.7M13.4 2.2v2.6h-2.6" />,
  wire: (
    <>
      <circle cx="3.2" cy="12.2" r="1.5" />
      <circle cx="12.8" cy="3.8" r="1.5" />
      <path d="M4.3 11.1C7 8.5 5.5 6.6 8 5.6c1.6-.6 2.6-.5 3.5-1" />
    </>
  ),
  delete: <path d="M3 4.3h10M6.2 4.3V2.8h3.6v1.5M4.3 4.3l.6 8.9h6.2l.6-8.9M6.8 6.7v4.2M9.2 6.7v4.2" />,
  duplicate: (
    <>
      <rect x="5.3" y="5.3" width="8" height="8" rx="1.2" />
      <path d="M10.7 5.3V3.6a1 1 0 0 0-1-1H3.6a1 1 0 0 0-1 1v6.1a1 1 0 0 0 1 1h1.7" />
    </>
  ),
  rotateLeft: <path d="M2.8 8a5.2 5.2 0 1 0 1.6-3.7M2.6 2.2v2.6h2.6" />,
  rotateRight: <path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.7M13.4 2.2v2.6h-2.6" />,
  undo: <path d="M5.5 3.2L2.6 6.1l2.9 2.9M2.8 6.1h6.4a3.8 3.8 0 0 1 0 7.6H6.2" />,
  redo: <path d="M10.5 3.2l2.9 2.9-2.9 2.9M13.2 6.1H6.8a3.8 3.8 0 0 0 0 7.6h3" />,
  focus: (
    <>
      <circle cx="8" cy="8" r="2.2" />
      <path d="M2.5 5.6V2.5h3.1M10.4 2.5h3.1v3.1M13.5 10.4v3.1h-3.1M5.6 13.5H2.5v-3.1" />
    </>
  ),
  fit: <path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10M5.2 5.2h5.6v5.6H5.2z" />,
  reset: <path d="M2.6 7.2L8 2.6l5.4 4.6M4.2 6.4v6.8h7.6V6.4M6.8 13.2V9.6h2.4v3.6" />,
  settings: (
    <>
      <path d="M2.5 4.6h7M12 4.6h1.5M2.5 11.4H4M6.5 11.4h7" />
      <circle cx="10.6" cy="4.6" r="1.4" />
      <circle cx="5.2" cy="11.4" r="1.4" />
    </>
  ),
  cancel: <path d="M4 4l8 8M12 4l-8 8" />,
  add: <path d="M8 3v10M3 8h10" />,
};

export function Icon({ name }: { name: IconName }): ReactElement {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}
