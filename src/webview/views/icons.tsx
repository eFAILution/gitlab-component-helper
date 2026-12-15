/** Every icon the webviews draw, by name. */
export type IconName =
  | 'chevronRight'
  | 'chevronDown'
  | 'search'
  | 'refresh'
  | 'more'
  | 'package'
  | 'warning'
  | 'error'
  | 'info'
  | 'externalLink'
  | 'arrowUp'
  | 'add'
  | 'copy'
  | 'preview'
  | 'tag'
  | 'file'
  | 'check'
  | 'close';

interface IconShape {
  /** SVG path data, drawn as strokes in the current text colour. */
  paths: readonly string[];
  /** Stroke width, for glyphs that need a heavier line than the default. */
  width?: number;
}

const DEFAULT_STROKE = 1.3;

/** 16 by 16 line glyphs, in the style of VS Code's own icons. Colour comes from `currentColor`, so a theme can recolour them. */
const SHAPES: Record<IconName, IconShape> = {
  chevronRight: { paths: ['M6 3.5 10.5 8 6 12.5'] },
  chevronDown: { paths: ['M3.5 6 8 10.5 12.5 6'] },
  search: { paths: ['M10.5 6.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z', 'M9.5 9.5 13.5 13.5'] },
  refresh: { paths: ['M13 8a5 5 0 1 1-1.5-3.6', 'M13 2.5v3h-3'] },
  more: { paths: ['M3 8h.01', 'M8 8h.01', 'M13 8h.01'], width: 2.4 },
  package: { paths: ['M8 1.5 14 4.5v7L8 14.5 2 11.5v-7Z', 'M2 4.5 8 7.5l6-3', 'M8 7.5v7'] },
  warning: { paths: ['M8 2 14.5 13.5h-13Z', 'M8 6.5v3.5', 'M8 11.8h.01'] },
  error: { paths: ['M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z', 'M5.7 5.7l4.6 4.6', 'M10.3 5.7 5.7 10.3'] },
  info: { paths: ['M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z', 'M8 7.2V11', 'M8 4.9h.01'] },
  externalLink: {
    paths: ['M9.5 2.5h4v4', 'M13.5 2.5 7.5 8.5', 'M12 9.5v3.5H3V4.5h3.5'],
  },
  arrowUp: { paths: ['M8 13V3', 'M3.5 7.5 8 3l4.5 4.5'] },
  add: { paths: ['M8 3v10', 'M3 8h10'] },
  copy: { paths: ['M5.5 5.5h8v8h-8Z', 'M3 10.5V2.5h8'] },
  preview: {
    paths: ['M1.5 8C3 5 5.5 3.5 8 3.5S13 5 14.5 8C13 11 10.5 12.5 8 12.5S3 11 1.5 8Z', 'M10 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z'],
  },
  tag: { paths: ['M2.5 2.5h5.5l5.5 5.5-5.5 5.5L2.5 8Z', 'M5.5 5.5h.01'], width: 1.4 },
  file: { paths: ['M3.5 1.5h6l3 3v10h-9Z', 'M9.5 1.5v3h3'] },
  check: { paths: ['M3 8.5 6.5 12 13 4.5'] },
  close: { paths: ['M3.5 3.5l9 9', 'M12.5 3.5l-9 9'] },
};

/**
 * One inline SVG icon. Decorative: it hides itself from assistive tech, so a button that holds only an icon must
 * carry its own `aria-label`.
 *
 * @param props.name The glyph to draw.
 * @param props.size Edge length in pixels; defaults to the 16px VS Code uses for toolbar and tree icons.
 * @returns          An `<svg>` element.
 */
export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  const { paths, width = DEFAULT_STROKE } = SHAPES[name];
  return (
    <svg
      class={`icon icon-${name}`}
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      stroke-width={width}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths.map(d => <path d={d} />)}
    </svg>
  );
}
