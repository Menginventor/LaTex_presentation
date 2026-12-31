import type {
  AnimationEffect,
  AnimationStep,
  AnimationTrigger,
  ImageFit,
  ParseResult,
  PresentationDeck,
  Slide,
  SlideElement,
  TextAlign,
} from './types';
import { deriveSlideTitle } from './slideTitle';
import { resolveDeckStructure } from './structure';

const VALID_EFFECTS: Set<AnimationEffect> = new Set([
  'fade-in',
  'fade-out',
  'fade-in-up',
  'fade-in-down',
  'zoom-in',
  'zoom-out',
  'morph',
]);

const VALID_TRIGGERS: Set<AnimationTrigger> = new Set([
  'on-click',
  'with-previous',
  'after-previous',
]);

/** Strip full-line % comments while preserving \% inside content */
function stripCommentLines(source: string): string {
  return source
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('%'))
    .join('\n');
}

/** Read a balanced delimited block starting at `startIndex` (which must point to `openChar`) */
function readBalanced(
  src: string,
  startIndex: number,
  openChar: string,
  closeChar: string
): { content: string; endIndex: number } | null {
  if (src[startIndex] !== openChar) return null;
  let depth = 0;
  let i = startIndex;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return {
          content: src.slice(startIndex + 1, i),
          endIndex: i + 1,
        };
      }
    }
    i++;
  }
  return null;
}

/** Parse key=value options inside [...] supporting braced values like title={Hello, World} */
function parseOptions(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  let i = 0;
  const len = raw.length;

  while (i < len) {
    while (i < len && /[\s,]/.test(raw[i])) i++;
    if (i >= len) break;

    const keyStart = i;
    while (i < len && raw[i] !== '=' && raw[i] !== ',') i++;
    const key = raw.slice(keyStart, i).trim();
    if (!key) break;

    if (i >= len || raw[i] === ',') {
      result[key] = 'true';
      i++;
      continue;
    }

    // skip '='
    i++;
    while (i < len && /\s/.test(raw[i])) i++;

    if (i < len && raw[i] === '{') {
      const balanced = readBalanced(raw, i, '{', '}');
      if (balanced) {
        result[key] = balanced.content;
        i = balanced.endIndex;
      } else {
        result[key] = raw.slice(i + 1).trim();
        break;
      }
    } else {
      const valStart = i;
      while (i < len && raw[i] !== ',') i++;
      result[key] = raw.slice(valStart, i).trim();
    }
  }

  return result;
}

function num(val: string | undefined, fallback: number): number {
  if (val === undefined || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function bool(val: string | undefined, fallback = false): boolean {
  if (val === undefined) return fallback;
  return val.toLowerCase() === 'true' || val === '1';
}

/** Dedent multi-line content inside \text{...} or \eq{...} */
function cleanBlockContent(raw: string): string {
  const lines = raw.replace(/^\r?\n/, '').replace(/\r?\n\s*$/, '').split(/\r?\n/);
  if (lines.length === 1) return lines[0].trim();

  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  const minIndent = nonEmpty.reduce((min, line) => {
    const match = line.match(/^(\s*)/);
    const indent = match ? match[1].length : 0;
    return Math.min(min, indent);
  }, Infinity);

  if (!Number.isFinite(minIndent)) return '';
  return lines.map((l) => l.slice(minIndent)).join('\n').trim();
}

function parseAnimationsBlock(block: string, warnings: string[]): AnimationStep[] {
  const animations: AnimationStep[] = [];
  let i = 0;
  let autoIdx = 1;

  while (i < block.length) {
    const cmdIdx = block.indexOf('\\anim', i);
    if (cmdIdx === -1) break;
    i = cmdIdx + 5;
    while (i < block.length && /\s/.test(block[i])) i++;

    let opts: Record<string, string> = {};
    if (block[i] === '[') {
      const optBlock = readBalanced(block, i, '[', ']');
      if (optBlock) {
        opts = parseOptions(optBlock.content);
        i = optBlock.endIndex;
      }
    }

    // Optional trailing {} if someone wrote \anim[...]{}
    let j = i;
    while (j < block.length && /\s/.test(block[j])) j++;
    if (block[j] === '{') {
      const extra = readBalanced(block, j, '{', '}');
      if (extra) i = extra.endIndex;
    }

    const targetId = opts.target || '';
    if (!targetId) {
      warnings.push('Skipped \\anim without target= attribute.');
      continue;
    }

    const rawEffect = (opts.effect || 'fade-in') as AnimationEffect;
    const effect: AnimationEffect = VALID_EFFECTS.has(rawEffect) ? rawEffect : 'fade-in';
    const rawTrigger = (opts.trigger || 'on-click') as AnimationTrigger;
    const trigger: AnimationTrigger = VALID_TRIGGERS.has(rawTrigger) ? rawTrigger : 'on-click';

    animations.push({
      id: opts.id || `anim-${autoIdx++}`,
      targetId,
      effect,
      trigger,
      duration: Math.max(50, num(opts.duration, 500)),
      delay: Math.max(0, num(opts.delay, 0)),
      byLine: bool(opts.byLine, false),
    });
  }

  return animations;
}

function parseElementsSegment(
  segment: string,
  slideIndex: number,
  state: { elCounter: number; colGroupCounter: number },
  warnings: string[],
  colMeta?: { colGroup: string; colIndex: number; colWidth?: number; colGap?: number }
): SlideElement[] {
  const elements: SlideElement[] = [];
  let i = 0;

  while (i < segment.length) {
    const slash = segment.indexOf('\\', i);
    if (slash === -1) break;

    const rest = segment.slice(slash);

    // Check for \begin{columns} ... \end{columns}
    if (!colMeta && rest.startsWith('\\begin{columns}')) {
      let cursor = slash + '\\begin{columns}'.length;
      while (cursor < segment.length && /\s/.test(segment[cursor])) cursor++;
      let colsOpts: Record<string, string> = {};
      if (segment[cursor] === '[') {
        const optBlock = readBalanced(segment, cursor, '[', ']');
        if (optBlock) {
          colsOpts = parseOptions(optBlock.content);
          cursor = optBlock.endIndex;
        }
      }
      const endCols = segment.indexOf('\\end{columns}', cursor);
      if (endCols === -1) {
        warnings.push(`Missing \\end{columns} on slide ${slideIndex + 1}`);
        break;
      }
      const colsBody = segment.slice(cursor, endCols);
      const groupId = colsOpts.id || `cols-${++state.colGroupCounter}`;
      const colGap = num(colsOpts.gap, 3);

      // Parse \begin{column}[w=...] ... \end{column}
      let cPos = 0;
      let colIdx = 0;
      while (cPos < colsBody.length) {
        const colStart = colsBody.indexOf('\\begin{column}', cPos);
        if (colStart === -1) break;
        let cc = colStart + '\\begin{column}'.length;
        while (cc < colsBody.length && /\s/.test(colsBody[cc])) cc++;
        let colOpts: Record<string, string> = {};
        if (colsBody[cc] === '[') {
          const ob = readBalanced(colsBody, cc, '[', ']');
          if (ob) {
            colOpts = parseOptions(ob.content);
            cc = ob.endIndex;
          }
        }
        const colEnd = colsBody.indexOf('\\end{column}', cc);
        if (colEnd === -1) {
          warnings.push(`Missing \\end{column} on slide ${slideIndex + 1}`);
          break;
        }
        const colBody = colsBody.slice(cc, colEnd);
        const colWidth = colOpts.w ? num(colOpts.w, 48) : undefined;
        const colEls = parseElementsSegment(colBody, slideIndex, state, warnings, {
          colGroup: groupId,
          colIndex: colIdx,
          colWidth,
          colGap,
        });
        elements.push(...colEls);
        colIdx++;
        cPos = colEnd + '\\end{column}'.length;
      }

      i = endCols + '\\end{columns}'.length;
      continue;
    }

    const cmdMatch = rest.match(/^\\(text|eq|img|widget|vspace)\b/);
    if (!cmdMatch) {
      i = slash + 1;
      continue;
    }

    const cmd = cmdMatch[1] as 'text' | 'eq' | 'img' | 'widget' | 'vspace';
    let cursor = slash + cmd.length + 1;
    while (cursor < segment.length && /\s/.test(segment[cursor])) cursor++;

    let opts: Record<string, string> = {};
    if (segment[cursor] === '[') {
      const optBlock = readBalanced(segment, cursor, '[', ']');
      if (optBlock) {
        opts = parseOptions(optBlock.content);
        cursor = optBlock.endIndex;
      }
    }

    while (cursor < segment.length && /\s/.test(segment[cursor])) cursor++;

    let content = '';
    if (segment[cursor] === '{') {
      const contentBlock = readBalanced(segment, cursor, '{', '}');
      if (contentBlock) {
        content = cleanBlockContent(contentBlock.content);
        cursor = contentBlock.endIndex;
      } else {
        warnings.push(`Unclosed brace in \\${cmd} on slide ${slideIndex + 1}`);
        break;
      }
    }

    const id = opts.id || `s${slideIndex + 1}-el${state.elCounter++}`;
    const type =
      cmd === 'text'
        ? 'text'
        : cmd === 'eq'
        ? 'equation'
        : cmd === 'widget'
        ? 'widget'
        : cmd === 'vspace'
        ? 'vspace'
        : 'image';

    const element: SlideElement = {
      id,
      type,
      x: num(opts.x, 10),
      y: num(opts.y, 20),
      w: num(opts.w, type === 'vspace' ? 100 : type === 'image' ? 40 : colMeta ? 100 : 100),
      h: num(opts.h, type === 'vspace' ? 4 : type === 'image' ? 40 : 18),
      content,
      fontSize: opts.size ? num(opts.size, type === 'equation' ? 32 : 24) : type === 'equation' ? 32 : 24,
      color: opts.color || '#0f172a',
      bg: opts.bg || undefined,
      align: (opts.align as TextAlign) || (type === 'equation' ? 'center' : 'left'),
      bold: bool(opts.bold, false),
      italic: bool(opts.italic, false),
      fit: (opts.fit as ImageFit) || 'contain',
      caption: opts.caption || undefined,
      float: bool(opts.float, false) || undefined,
      ...(colMeta
        ? {
            colGroup: colMeta.colGroup,
            colIndex: colMeta.colIndex,
            colWidth: colMeta.colWidth,
            colGap: colMeta.colGap,
          }
        : {}),
    };

    elements.push(element);
    i = cursor;
  }

  return elements;
}

function parseSlideBody(body: string, slideIndex: number, warnings: string[]): {
  elements: SlideElement[];
  animations: AnimationStep[];
} {
  let animations: AnimationStep[] = [];

  // Extract \begin{animations} ... \end{animations}
  const animRegex = /\\begin\{animations\}([\s\S]*?)\\end\{animations\}/g;
  let match: RegExpExecArray | null;
  let bodyWithoutAnims = body;
  while ((match = animRegex.exec(body)) !== null) {
    animations = animations.concat(parseAnimationsBlock(match[1], warnings));
    bodyWithoutAnims = bodyWithoutAnims.replace(match[0], '');
  }

  const elements = parseElementsSegment(
    bodyWithoutAnims,
    slideIndex,
    { elCounter: 1, colGroupCounter: 0 },
    warnings
  );

  return { elements, animations };
}

export function parseTexDeck(source: string): ParseResult {
  const warnings: string[] = [];
  const clean = stripCommentLines(source);

  let formatVersion = '1.0';
  let title = 'Untitled Presentation';
  let theme: 'dark' | 'light' = 'dark';

  const verMatch = clean.match(/\\texpres\{([\s\S]*?)\}/);
  if (verMatch) formatVersion = verMatch[1].trim() || '1.0';

  const titleMatch = clean.match(/\\title\{([\s\S]*?)\}/);
  if (titleMatch) title = titleMatch[1].trim();

  const themeMatch = clean.match(/\\theme\{([\s\S]*?)\}/);
  if (themeMatch && (themeMatch[1].trim() === 'light' || themeMatch[1].trim() === 'dark')) {
    theme = themeMatch[1].trim() as 'dark' | 'light';
  }

  const slides: Slide[] = [];
  let cursor = 0;
  let slideIdx = 0;
  let tocIdx = 0;
  let secIdx = 0;
  let pendingSectionEnd = false;
  let pendingSubsection: string | undefined = undefined;
  const defaultBg = theme === 'dark' ? '#0f172a' : '#ffffff';

  const TOKEN_RE = /\\(begin\{slide\}|tableofcontents\b|section\*|section\b|subsection\b)/g;

  while (cursor < clean.length) {
    TOKEN_RE.lastIndex = cursor;
    const m = TOKEN_RE.exec(clean);
    if (!m) break;

    const tok = m[1];
    let pos = m.index + m[0].length;
    while (pos < clean.length && /\s/.test(clean[pos])) pos++;

    if (tok === 'tableofcontents') {
      let tocOpts: Record<string, string> = {};
      if (clean[pos] === '[') {
        const optBlock = readBalanced(clean, pos, '[', ']');
        if (optBlock) {
          tocOpts = parseOptions(optBlock.content);
          pos = optBlock.endIndex;
        }
      }
      tocIdx++;
      slides.push({
        id: tocIdx === 1 ? 'toc' : `toc-${tocIdx}`,
        title: tocOpts.title || 'Table of Contents',
        bg: tocOpts.bg || defaultBg,
        layout: 'canvas',
        kind: 'toc',
        elements: [],
        animations: [],
      });
      cursor = pos;
      continue;
    }

    if (tok === 'section*') {
      if (clean[pos] === '{') {
        const arg = readBalanced(clean, pos, '{', '}');
        if (arg) pos = arg.endIndex;
      }
      pendingSectionEnd = true;
      pendingSubsection = undefined;
      cursor = pos;
      continue;
    }

    if (tok === 'section') {
      if (clean[pos] === '{') {
        const arg = readBalanced(clean, pos, '{', '}');
        if (arg) {
          const secTitle = arg.content.trim();
          pos = arg.endIndex;
          secIdx++;
          pendingSectionEnd = false;
          pendingSubsection = undefined;
          slides.push({
            id: `sec-${secIdx}`,
            title: secTitle,
            bg: defaultBg,
            layout: 'canvas',
            kind: 'section-intro',
            section: secTitle,
            elements: [],
            animations: [],
          });
        }
      }
      cursor = pos;
      continue;
    }

    if (tok === 'subsection') {
      if (clean[pos] === '{') {
        const arg = readBalanced(clean, pos, '{', '}');
        if (arg) {
          pendingSubsection = arg.content.trim();
          pos = arg.endIndex;
        }
      }
      cursor = pos;
      continue;
    }

    // tok === 'begin{slide}'
    let slideOpts: Record<string, string> = {};
    if (clean[pos] === '[') {
      const optBlock = readBalanced(clean, pos, '[', ']');
      if (optBlock) {
        slideOpts = parseOptions(optBlock.content);
        pos = optBlock.endIndex;
      }
    }

    const endToken = '\\end{slide}';
    const endPos = clean.indexOf(endToken, pos);
    if (endPos === -1) {
      warnings.push(`Missing \\end{slide} for slide ${slideIdx + 1}`);
      break;
    }

    const slideBody = clean.slice(pos, endPos);
    const { elements, animations } = parseSlideBody(slideBody, slideIdx, warnings);
    const derivedTitle = deriveSlideTitle(elements);

    slides.push({
      id: slideOpts.id || `s${slideIdx + 1}`,
      title: derivedTitle,
      bg: slideOpts.bg || defaultBg,
      layout: slideOpts.layout === 'flow' ? 'flow' : 'canvas',
      margin: slideOpts.margin ? num(slideOpts.margin, 6) : 6,
      disabled: bool(slideOpts.disabled, false),
      section: pendingSectionEnd ? '' : undefined,
      subsection: pendingSubsection,
      elements,
      animations,
    });

    pendingSectionEnd = false;
    pendingSubsection = undefined;
    slideIdx++;
    cursor = endPos + endToken.length;
  }

  if (slides.length === 0) {
    warnings.push('No \\begin{slide}...\\end{slide} blocks found. Created a blank slide.');
    slides.push({
      id: 's1',
      title: 'Slide 1',
      bg: defaultBg,
      elements: [],
      animations: [],
    });
  }

  return {
    deck: resolveDeckStructure({ formatVersion, title, theme, slides }),
    warnings,
  };
}
