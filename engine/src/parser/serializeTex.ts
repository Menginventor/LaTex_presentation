import type { AnimationStep, PresentationDeck, Slide, SlideElement } from './types';

function formatOptionValue(val: string): string {
  if (/[,=\[\]{}]/.test(val) || /\s/.test(val)) {
    return `{${val}}`;
  }
  return val;
}

function formatNum(n: number): string {
  return Number(n.toFixed(1)).toString();
}

function serializeElement(el: SlideElement): string {
  const opts: string[] = [
    `id=${el.id}`,
    `x=${formatNum(el.x)}`,
    `y=${formatNum(el.y)}`,
    `w=${formatNum(el.w)}`,
    `h=${formatNum(el.h)}`,
  ];

  if (el.type === 'text' || el.type === 'equation') {
    if (el.fontSize) opts.push(`size=${formatNum(el.fontSize)}`);
    if (el.color) opts.push(`color=${el.color}`);
    if (el.bg) opts.push(`bg=${el.bg}`);
    if (el.type === 'text') {
      if (el.align && el.align !== 'left') opts.push(`align=${el.align}`);
      if (el.bold) opts.push('bold=true');
      if (el.italic) opts.push('italic=true');
    } else if (el.align && el.align !== 'center') {
      opts.push(`align=${el.align}`);
    }
  } else if (el.type === 'image') {
    if (el.fit && el.fit !== 'contain') opts.push(`fit=${el.fit}`);
    if (el.caption) opts.push(`caption=${formatOptionValue(el.caption)}`);
    if (el.bg) opts.push(`bg=${el.bg}`);
  }

  const cmd =
    el.type === 'text'
      ? '\\text'
      : el.type === 'equation'
      ? '\\eq'
      : el.type === 'widget'
      ? '\\widget'
      : '\\img';
  const trimmed = el.content.trim();

  if (el.type === 'image' || el.type === 'widget' || !trimmed.includes('\n')) {
    return `  ${cmd}[${opts.join(', ')}]{${trimmed}}`;
  }

  const indented = trimmed
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n');

  return `  ${cmd}[${opts.join(', ')}]{\n${indented}\n  }`;
}

function serializeAnimation(anim: AnimationStep): string {
  const opts: string[] = [
    `id=${anim.id}`,
    `target=${anim.targetId}`,
    `effect=${anim.effect}`,
    `trigger=${anim.trigger}`,
    `duration=${Math.round(anim.duration)}`,
  ];
  if (anim.delay > 0) {
    opts.push(`delay=${Math.round(anim.delay)}`);
  }
  return `    \\anim[${opts.join(', ')}]`;
}

function serializeSlide(slide: Slide): string {
  const slideOpts = [
    `id=${slide.id}`,
    `title=${formatOptionValue(slide.title)}`,
    `bg=${slide.bg}`,
  ];

  const lines: string[] = [`\\begin{slide}[${slideOpts.join(', ')}]`];

  for (const el of slide.elements) {
    lines.push(serializeElement(el));
  }

  if (slide.animations.length > 0) {
    if (slide.elements.length > 0) lines.push('');
    lines.push('  \\begin{animations}');
    for (const anim of slide.animations) {
      lines.push(serializeAnimation(anim));
    }
    lines.push('  \\end{animations}');
  }

  lines.push('\\end{slide}');
  return lines.join('\n');
}

export function serializeTexDeck(deck: PresentationDeck): string {
  const header = [
    '% LaTeX Presentation Deck',
    '% Edit visually in the web studio or directly in this .tex file.',
    `\\title{${deck.title}}`,
    `\\theme{${deck.theme}}`,
    '',
  ];

  const body = deck.slides.map(serializeSlide).join('\n\n');
  return `${header.join('\n')}${body}\n`;
}
