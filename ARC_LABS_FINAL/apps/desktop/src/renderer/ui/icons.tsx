import type { ReactNode } from 'react';
import type { ComponentCategoryId } from '@notreda/shared';

/** Shared size/stroke for interface icons (lucide-react). */
export const ICON = { size: 15, strokeWidth: 1.6 } as const;
export const ICON_SMALL = { size: 13, strokeWidth: 1.6 } as const;

/** Arc Labs mark: a circuit trace drawn as the letter A between two pads. */
export function BrandMark({ size = 20 }: { size?: number }) {
  return (
    <svg className="nl-brandmark" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6.6 16.9 12 7.4l5.6 10.8M8.9 13.4h6.2" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="6" cy="18.6" r="2" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="5.4" r="2.1" fill="var(--nl-accent)" />
    </svg>
  );
}

const CATEGORY_PATHS: Record<ComponentCategoryId, ReactNode> = {
  basic: (
    <>
      <path d="M2.5 12H7M17 12h4.5" />
      <rect x="7" y="8" width="10" height="8" rx="1" />
    </>
  ),
  resistors: <path d="M2 12h3.5l1.5-4 3 8 3-8 3 8 1.5-4H22" />,
  capacitors: <path d="M2 12h8M14 12h8M10 6v12M14 6v12" />,
  diodes: <path d="M2 12h6M16 12h6M8 7v10l8-5-8-5ZM16 7v10" />,
  transistors: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12H9M9 8v8M9 10.2l6-3.4V3.6M9 13.8l6 3.4v3.4" />
    </>
  ),
  'integrated-circuits': (
    <>
      <rect x="7" y="3.5" width="10" height="17" rx="1.5" />
      <path d="M4 8h3M4 12h3M4 16h3M17 8h3M17 12h3M17 16h3M10.5 3.5a1.5 1.5 0 0 0 3 0" />
    </>
  ),
  microcontrollers: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="1.5" />
      <rect x="10" y="10" width="4" height="4" rx=".5" />
      <path d="M9 3v3M12 3v3M15 3v3M9 18v3M12 18v3M15 18v3M3 9h3M3 12h3M3 15h3M18 9h3M18 12h3M18 15h3" />
    </>
  ),
  sensors: (
    <>
      <circle cx="12" cy="12" r="1.6" />
      <path d="M8.6 8.6a4.8 4.8 0 0 0 0 6.8M15.4 8.6a4.8 4.8 0 0 1 0 6.8M5.8 5.8a8.8 8.8 0 0 0 0 12.4M18.2 5.8a8.8 8.8 0 0 1 0 12.4" />
    </>
  ),
  motors: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M8.5 15.5v-7l3.5 5 3.5-5v7M2 12h2M20 12h2" />
    </>
  ),
  displays: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <path d="M7.5 9h3v6h-3zM13.5 9h3v6h-3z" />
    </>
  ),
  'power-sources': <path d="M2 12h7.5M14.5 12H22M9.5 6v12M14.5 9v6M4.5 6.5v3M3 8h3" />,
  breadboards: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <path d="M5.5 12h13" />
      <path strokeWidth="1.9" d="M7 8.6h.01M10.3 8.6h.01M13.7 8.6h.01M17 8.6h.01M7 15.4h.01M10.3 15.4h.01M13.7 15.4h.01M17 15.4h.01" />
    </>
  ),
  wires: (
    <>
      <path d="M5 17c5.5 0 3.5-10 7-10s1.5 10 7 10" />
      <circle cx="3.6" cy="17" r="1.4" />
      <circle cx="20.4" cy="17" r="1.4" />
    </>
  ),
  instruments: <path d="M4 16.5a8 8 0 0 1 16 0M12 16.5l4-6.2M3 19.5h18M12 8.5v1.3M6.9 10.6l.9.9M17.1 10.6l-.9.9" />,
};

/** Schematic-style pictogram for a component category. */
export function CategoryIcon({ category, size = 16 }: { category: ComponentCategoryId; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {CATEGORY_PATHS[category]}
    </svg>
  );
}
