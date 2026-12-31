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

function serializeElement(el: SlideElement, isFlowSlide: boolean, indent = '  '): string {
  if (el.type === 'vspace') {
    return `${indent}\\vspace[id=${el.id}, h=${formatNum(el.h)}]`;
  }

  const isPositioned = !isFlowSlide || Boolean(el.float);
  const opts: string[] = [`id=${el.id}`];

  if (el.float && isFlowSlide) {
    opts.push('float=true');
  }

  if (isPositioned) {
    opts.push(
      `x=${formatNum(el.x)}`,
      `y=${formatNum(el.y)}`,
      `w=${formatNum(el.w)}`,
      `h=${formatNum(el.h)}`
    );
  } else {
    // In flow mode, only emit w if narrower than 100%, and h for images/widgets
    if (el.w && el.w < 100) opts.push(`w=${formatNum(el.w)}`);
    if (el.type === 'image' || el.type === 'widget') {
      opts.push(`h=${formatNum(el.h)}`);
    }
  }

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
    return `${indent}${cmd}[${opts.join(', ')}]{${trimmed}}`;
  }

  const innerIndent = `${indent}  `;
  const indented = trimmed
    .split('\n')
    .map((line) => `${innerIndent}${line}`)
    .join('\n');

  return `${indent}${cmd}[${opts.join(', ')}]{\n${indented}\n${indent}}`;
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
  if (anim.byLine) {
    opts.push('byLine=true');
  }
  return `    \\anim[${opts.join(', ')}]`;
}

function serializeSlide(slide: Slide): string {
  if (slide.kind === 'toc') {
    const customTitle = slide.title && slide.title !== 'Table of Contents';
    return customTitle
      ? `\\tableofcontents[title=${formatOptionValue(slide.title)}]`
      : '\\tableofcontents';
  }
  if (slide.kind === 'section-intro') {
    return `\\section{${slide.section || slide.title}}`;
  }

  const prefixLines: string[] = [];
  if (slide.section === '') {
    prefixLines.push('\\section*{}');
  }
  if (slide.subsection) {
    prefixLines.push(`\\subsection{${slide.subsection}}`);
  }

  const isFlow = slide.layout === 'flow';
  const slideOpts = [
    `id=${slide.id}`,
    `title=${formatOptionValue(slide.title)}`,
    `bg=${slide.bg}`,
  ];
  if (isFlow) {
    slideOpts.push('layout=flow');
    if (slide.margin !== undefined && slide.margin !== 6) {
      slideOpts.push(`margin=${formatNum(slide.margin)}`);
    }
  }
  if (slide.disabled) {
    slideOpts.push('disabled=true');
  }

  const lines: string[] = [...prefixLines, `\\begin{slide}[${slideOpts.join(', ')}]`];

  let idx = 0;
  while (idx < slide.elements.length) {
    const el = slide.elements[idx];
    if (isFlow && el.colGroup && !el.float) {
      const groupId = el.colGroup;
      const gap = el.colGap ?? 3;
      const groupEls: SlideElement[] = [];
      while (
        idx < slide.elements.length &&
        slide.elements[idx].colGroup === groupId &&
        !slide.elements[idx].float
      ) {
        groupEls.push(slide.elements[idx]);
        idx++;
      }

      // Group by colIndex
      const colMap = new Map<number, SlideElement[]>();
      for (const ge of groupEls) {
        const ci = ge.colIndex ?? 0;
        if (!colMap.has(ci)) colMap.set(ci, []);
        colMap.get(ci)!.push(ge);
      }

      lines.push(`  \\begin{columns}[id=${groupId}, gap=${formatNum(gap)}]`);
      const sortedCols = [...colMap.keys()].sort((a, b) => a - b);
      for (const ci of sortedCols) {
        const cEls = colMap.get(ci)!;
        const w = cEls[0].colWidth;
        lines.push(w ? `    \\begin{column}[w=${formatNum(w)}]` : '    \\begin{column}');
        for (const ce of cEls) {
          lines.push(serializeElement(ce, true, '      '));
        }
        lines.push('    \\end{column}');
      }
      lines.push('  \\end{columns}');
    } else {
      lines.push(serializeElement(el, isFlow, '  '));
      idx++;
    }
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
    '% LaTeX Presentation Deck (TeXPres Format v1.0)',
    '% Edit visually in the web studio or directly in this .tex file.',
    `\\texpres{${deck.formatVersion || '1.0'}}`,
    `\\title{${deck.title}}`,
    `\\theme{${deck.theme}}`,
    '',
  ];

  const body = deck.slides.map(serializeSlide).join('\n\n');
  return `${header.join('\n')}${body}\n`;
}
