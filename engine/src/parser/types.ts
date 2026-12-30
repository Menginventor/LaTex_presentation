export type ElementType = 'text' | 'equation' | 'image' | 'widget';

export type TextAlign = 'left' | 'center' | 'right';
export type ImageFit = 'contain' | 'cover' | 'fill';

export type AnimationEffect =
  | 'fade-in'
  | 'fade-out'
  | 'fade-in-up'
  | 'fade-in-down'
  | 'zoom-in'
  | 'zoom-out';

export type AnimationTrigger = 'on-click' | 'with-previous' | 'after-previous';

export interface SlideElement {
  id: string;
  type: ElementType;
  /** Position & size in percentage of 16:9 canvas (0-100) */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Content: plain/inline-LaTeX text, display LaTeX equation, or image path/URL */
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
}

export interface AnimationStep {
  id: string;
  targetId: string;
  effect: AnimationEffect;
  trigger: AnimationTrigger;
  duration: number; // ms
  delay: number; // ms
}

export interface Slide {
  id: string;
  title: string;
  bg: string;
  elements: SlideElement[];
  animations: AnimationStep[];
}

export interface PresentationDeck {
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
