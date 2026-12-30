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

const VALID_EFFECTS: Set<AnimationEffect> = new Set([
  'fade-in',
  'fade-out',
  'fade-in-up',
  'fade-in-down',
  'zoom-in',
  'zoom-out',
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
    });
  }

  return animations;
}

function parseSlideBody(body: string, slideIndex: number, warnings: string[]): {
  elements: SlideElement[];
  animations: AnimationStep[];
} {
  const elements: SlideElement[] = [];
  let animations: AnimationStep[] = [];

  // Extract \begin{animations} ... \end{animations}
  const animRegex = /\\begin\{animations\}([\s\S]*?)\\end\{animations\}/g;
  let match: RegExpExecArray | null;
  let bodyWithoutAnims = body;
  while ((match = animRegex.exec(body)) !== null) {
    animations = animations.concat(parseAnimationsBlock(match[1], warnings));
    bodyWithoutAnims = bodyWithoutAnims.replace(match[0], '');
  }

  // Scan for \text, \eq, \img commands
  let i = 0;
  let elCounter = 1;
  while (i < bodyWithoutAnims.length) {
    const slash = bodyWithoutAnims.indexOf('\\', i);
    if (slash === -1) break;

    const rest = bodyWithoutAnims.slice(slash);
    const cmdMatch = rest.match(/^\\(text|eq|img|widget)\b/);
    if (!cmdMatch) {
      i = slash + 1;
      continue;
    }

    const cmd = cmdMatch[1] as 'text' | 'eq' | 'img' | 'widget';
    let cursor = slash + cmd.length + 1;
    while (cursor < bodyWithoutAnims.length && /\s/.test(bodyWithoutAnims[cursor])) cursor++;

    let opts: Record<string, string> = {};
    if (bodyWithoutAnims[cursor] === '[') {
      const optBlock = readBalanced(bodyWithoutAnims, cursor, '[', ']');
      if (optBlock) {
        opts = parseOptions(optBlock.content);
        cursor = optBlock.endIndex;
      }
    }

    while (cursor < bodyWithoutAnims.length && /\s/.test(bodyWithoutAnims[cursor])) cursor++;

    let content = '';
    if (bodyWithoutAnims[cursor] === '{') {
      const contentBlock = readBalanced(bodyWithoutAnims, cursor, '{', '}');
      if (contentBlock) {
        content = cleanBlockContent(contentBlock.content);
        cursor = contentBlock.endIndex;
      } else {
        warnings.push(`Unclosed brace in \\${cmd} on slide ${slideIndex + 1}`);
        break;
      }
    }

    const id = opts.id || `s${slideIndex + 1}-el${elCounter++}`;
    const type =
      cmd === 'text'
        ? 'text'
        : cmd === 'eq'
        ? 'equation'
        : cmd === 'widget'
        ? 'widget'
        : 'image';

    const element: SlideElement = {
      id,
      type,
      x: num(opts.x, 10),
      y: num(opts.y, 20),
      w: num(opts.w, type === 'image' ? 40 : 60),
      h: num(opts.h, type === 'image' ? 40 : 18),
      content,
      fontSize: opts.size ? num(opts.size, type === 'equation' ? 32 : 24) : type === 'equation' ? 32 : 24,
      color: opts.color || '#f8fafc',
      bg: opts.bg || undefined,
      align: (opts.align as TextAlign) || (type === 'equation' ? 'center' : 'left'),
      bold: bool(opts.bold, false),
      italic: bool(opts.italic, false),
      fit: (opts.fit as ImageFit) || 'contain',
      caption: opts.caption || undefined,
    };

    elements.push(element);
    i = cursor;
  }

  return { elements, animations };
}

export function parseTexDeck(source: string): ParseResult {
  const warnings: string[] = [];
  const clean = stripCommentLines(source);

  let title = 'Untitled Presentation';
  let theme: 'dark' | 'light' = 'dark';

  const titleMatch = clean.match(/\\title\{([\s\S]*?)\}/);
  if (titleMatch) title = titleMatch[1].trim();

  const themeMatch = clean.match(/\\theme\{([\s\S]*?)\}/);
  if (themeMatch && (themeMatch[1].trim() === 'light' || themeMatch[1].trim() === 'dark')) {
    theme = themeMatch[1].trim() as 'dark' | 'light';
  }

  const slides: Slide[] = [];
  let cursor = 0;
  let slideIdx = 0;

  while (cursor < clean.length) {
    const startToken = '\\begin{slide}';
    const startPos = clean.indexOf(startToken, cursor);
    if (startPos === -1) break;

    let pos = startPos + startToken.length;
    while (pos < clean.length && /\s/.test(clean[pos])) pos++;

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

    slides.push({
      id: slideOpts.id || `s${slideIdx + 1}`,
      title: slideOpts.title || `Slide ${slideIdx + 1}`,
      bg: slideOpts.bg || (theme === 'dark' ? '#0f172a' : '#ffffff'),
      elements,
      animations,
    });

    slideIdx++;
    cursor = endPos + endToken.length;
  }

  if (slides.length === 0) {
    warnings.push('No \\begin{slide}...\\end{slide} blocks found. Created a blank slide.');
    slides.push({
      id: 's1',
      title: 'Slide 1',
      bg: theme === 'dark' ? '#0f172a' : '#ffffff',
      elements: [],
      animations: [],
    });
  }

  return {
    deck: { title, theme, slides },
    warnings,
  };
}
