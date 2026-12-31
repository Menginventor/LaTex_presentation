export type ElementType = 'text' | 'equation' | 'image' | 'widget' | 'vspace';

export type SlideLayout = 'canvas' | 'flow';
export type TextAlign = 'left' | 'center' | 'right';
export type ImageFit = 'contain' | 'cover' | 'fill';

export type AnimationEffect =
  | 'fade-in'
  | 'fade-out'
  | 'fade-in-up'
  | 'fade-in-down'
  | 'zoom-in'
  | 'zoom-out'
  | 'morph';

export type AnimationTrigger = 'on-click' | 'with-previous' | 'after-previous';

export interface SlideElement {
  id: string;
  type: ElementType;
  /** Position & size in percentage of 16:9 canvas (0-100). Used for float/canvas elements, or width/height in flow. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Content: plain/inline-LaTeX text, display LaTeX equation, image path, or widget path */
  content: string;
  /** Visual styling */
  fontSize?: number;
  color?: string;
  bg?: string;
  align?: TextAlign;
  bold?: boolean;
  italic?: boolean;
  fit?: ImageFit;
  caption?: string;
  /** LaTeX Flow Layout properties */
  float?: boolean;
  /** Column grouping for \begin{columns}...\end{columns} */
  colGroup?: string;
  colIndex?: number;
  colWidth?: number;
  colGap?: number;
}

export interface AnimationStep {
  id: string;
  targetId: string;
  effect: AnimationEffect;
  trigger: AnimationTrigger;
  duration: number; // ms
  delay: number; // ms
  /** When true on a multi-line equation, reveals one line per click */
  byLine?: boolean;
}

export type SlideKind = 'normal' | 'toc' | 'section-intro';

export interface Slide {
  id: string;
  title: string;
  bg: string;
  /** 'canvas' = absolute coordinates (default for legacy slides); 'flow' = LaTeX top-down document flow */
  layout?: SlideLayout;
  /** Document margin in % of slide dimensions (used when layout='flow', default 6) */
  margin?: number;
  /** When true, slide remains editable in studio but is skipped in Presenter Mode */
  disabled?: boolean;
  /** Structural slide kind: 'normal' (default), 'toc' (\tableofcontents), or 'section-intro' (\section{...}) */
  kind?: SlideKind;
  /** LaTeX \section{...} title (or '' for \section*{} to end numbered sections for closing slides) */
  section?: string;
  /** Optional LaTeX \subsection{...} heading starting at this slide */
  subsection?: string;
  /** Runtime auto-computed section/slide prefix (e.g. "1.2", never serialized to .tex) */
  autoNumber?: string;
  elements: SlideElement[];
  animations: AnimationStep[];
}

export interface PresentationDeck {
  /** Finalized .tex presentation format version (e.g. "1.0") */
  formatVersion?: string;
  title: string;
  theme: 'dark' | 'light';
  slides: Slide[];
}

export interface ParseResult {
  deck: PresentationDeck;
  warnings: string[];
}

export const ENTRANCE_EFFECTS: AnimationEffect[] = [
  'fade-in',
  'fade-in-up',
  'fade-in-down',
  'zoom-in',
];

export const EXIT_EFFECTS: AnimationEffect[] = ['fade-out', 'zoom-out'];

export function isEntranceEffect(effect: AnimationEffect): boolean {
  return ENTRANCE_EFFECTS.includes(effect);
}

export function isExitEffect(effect: AnimationEffect): boolean {
  return EXIT_EFFECTS.includes(effect);
}
