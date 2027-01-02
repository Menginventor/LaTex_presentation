import katex from 'katex';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const MULTILINE_ENV_RE =
  /^([\s\S]*?\\begin\{(aligned|alignedat|gathered|array)\}(?:\{[^}]*\})?)([\s\S]*?)(\\end\{\2\}[\s\S]*)$/;

/** Split the body of an aligned/array environment into rows, keeping any \\[dim] separator. */
function splitAlignedRows(body: string): { text: string; sep: string }[] {
  const rows: { text: string; sep: string }[] = [];
  const re = /\\\\(?:\s*\[[^\]]*\])?/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(body)) !== null) {
    rows.push({ text: body.slice(lastIdx, match.index), sep: match[0] });
    lastIdx = match.index + match[0].length;
  }
  const tail = body.slice(lastIdx);
  if (tail.trim().length > 0) {
    rows.push({ text: tail, sep: '' });
  }
  return rows.filter((r) => r.text.trim().length > 0);
}

/** Count logical lines inside a multi-line equation environment (returns 1 for single-line equations). */
export function countEquationLines(latex: string): number {
  let expr = (splitMorphStages(latex)[0] ?? latex).trim();
  if (expr.startsWith('\\[') && expr.endsWith('\\]')) expr = expr.slice(2, -2).trim();
  else if (expr.startsWith('$$') && expr.endsWith('$$') && expr.length >= 4) expr = expr.slice(2, -2).trim();
  const m = expr.match(MULTILINE_ENV_RE);
  if (!m) return 1;
  const rows = splitAlignedRows(m[3]);
  return Math.max(1, rows.length);
}

/** Check whether a LaTeX string contains action equation morph separators (\morphstep or \morphauto) */
export function hasMorphStages(latex: string): boolean {
  return /\\morph(?:step|auto)\b/.test(latex);
}

/** Split an action equation into morph stages separated by \morphstep or \morphauto */
export function splitMorphStages(latex: string): string[] {
  if (!hasMorphStages(latex)) return [latex.trim()];
  const parts = latex
    .split(/\\morph(?:step|auto)\b/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return parts.length > 0 ? parts : [latex.trim()];
}

/**
 * Return a boolean mask of length `stages.length` where `mask[i] === true` means
 * stage `i` is followed by `\morphauto` and should automatically advance to stage `i + 1`
 * after its motion finishes.
 */
export function getMorphAutoSteps(latex: string): boolean[] {
  if (!hasMorphStages(latex)) return [false];
  const re = /\\morph(step|auto)\b/g;
  const seps: boolean[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(latex)) !== null) {
    seps.push(match[1] === 'auto');
  }
  const stages = splitMorphStages(latex);
  return stages.map((_, idx) => Boolean(seps[idx]));
}

/** Expand \m{key}{body} morph token macros, \hl{body} highlight, \bbox{body} black outline box, and \arc{body} arc macros into KaTeX \htmlClass */
export function expandMorphMacros(input: string): string {
  if (!input.includes('\\m{') && !input.includes('\\hl{') && !input.includes('\\arc{') && !input.includes('\\bbox{')) return input;
  let out = '';
  let i = 0;
  while (i < input.length) {
    if (input.startsWith('\\hl{', i) || input.startsWith('\\arc{', i) || input.startsWith('\\bbox{', i)) {
      const isArc = input.startsWith('\\arc{', i);
      const isBox = input.startsWith('\\bbox{', i);
      const bStart = i + (isBox ? 5 : isArc ? 4 : 3);
      let depth = 0;
      let k = bStart;
      for (; k < input.length; k++) {
        if (input[k] === '{' && input[k - 1] !== '\\') depth++;
        else if (input[k] === '}' && input[k - 1] !== '\\') {
          depth--;
          if (depth === 0) break;
        }
      }
      if (depth === 0) {
        const inner = expandMorphMacros(input.slice(bStart + 1, k));
        const cls = isBox ? 'm-box' : isArc ? 'm-arc' : 'm-hl';
        out += `\\htmlClass{${cls}}{${inner}}`;
        i = k + 1;
        continue;
      }
    }
    if (input.startsWith('\\m{', i)) {
      const kEnd = input.indexOf('}', i + 3);
      if (kEnd !== -1) {
        const key = input.slice(i + 3, kEnd).trim().replace(/[^a-zA-Z0-9_-]/g, '');
        let bStart = kEnd + 1;
        while (bStart < input.length && /\s/.test(input[bStart])) bStart++;
        if (input[bStart] === '{') {
          let depth = 0;
          let k = bStart;
          for (; k < input.length; k++) {
            if (input[k] === '{' && input[k - 1] !== '\\') depth++;
            else if (input[k] === '}' && input[k - 1] !== '\\') {
              depth--;
              if (depth === 0) break;
            }
          }
          if (depth === 0) {
            const inner = expandMorphMacros(input.slice(bStart + 1, k));
            out += `\\htmlClass{m-tok m-tok-${key}}{${inner}}`;
            i = k + 1;
            continue;
          }
        }
      }
    }
    out += input[i++];
  }
  return out;
}

/** Render a display-mode LaTeX equation using KaTeX (supports line-by-line reveal & \morphstep action equations) */
export function renderEquationHtml(
  latex: string,
  opts?: { revealedLines?: number; enteringLine?: number; morphStage?: number }
): string {
  try {
    const stages = splitMorphStages(latex);
    const stageIdx = Math.max(0, Math.min(stages.length - 1, opts?.morphStage ?? 0));
    let expr = (stages[stageIdx] ?? '').trim();
    if (expr === '\\hide') {
      return katex.renderToString('\\vphantom{\\Bigg[}', {
        displayMode: true,
        throwOnError: false,
        strict: false,
      });
    }
    if (!expr) {
      return katex.renderToString('\\text{(empty equation)}', {
        displayMode: true,
        throwOnError: false,
        strict: false,
      });
    }
    // If purely wrapped in \[ ... \] or $$ ... $$, strip outer delimiters
    if (expr.startsWith('\\[') && expr.endsWith('\\]')) {
      expr = expr.slice(2, -2).trim();
    } else if (expr.startsWith('$$') && expr.endsWith('$$') && expr.length >= 4) {
      expr = expr.slice(2, -2).trim();
    } else if (
      !expr.startsWith('\\begin{') &&
      !expr.includes('\\m{') &&
      /(?:^|[^\\])(?:\\\[|\\\()|\$\$|\$/.test(expr)
    ) {
      // Mixed text + math delimiters (e.g. "For:\n\[ ... \]") -> render as unified LaTeX block!
      // Note: ignore `\\[8pt]` row-spacing syntax (preceded by `\`) and raw `\begin{...}` environments.
      return renderRichTextHtml(expr);
    }

    const hasMorphTokens = expr.includes('\\m{') || expr.includes('\\hl{') || expr.includes('\\arc{') || expr.includes('\\bbox{');
    if (hasMorphTokens) {
      expr = expandMorphMacros(expr);
    }

    // Lock vertical math-axis height across single-line \morphstep stages so taller symbols never shift the equation vertically
    if (stages.length > 1 && !MULTILINE_ENV_RE.test(expr)) {
      expr = `${expr}\\vphantom{\\Bigg[}`;
    }

    // If line-by-line reveal is active, tag each row's cells with \htmlClass so KaTeX keeps exact alignment
    if (opts?.revealedLines !== undefined) {
      const m = expr.match(MULTILINE_ENV_RE);
      if (m) {
        const prefix = m[1];
        const body = m[3];
        const suffix = m[4];
        const rows = splitAlignedRows(body);
        if (rows.length > 1) {
          const taggedBody = rows
            .map((row, idx) => {
              const lineNum = idx + 1;
              const isVisible = lineNum <= opts.revealedLines!;
              const isEntering = opts.enteringLine === lineNum;
              const cls = isVisible
                ? isEntering
                  ? 'eq-line eq-line-visible eq-line-entering'
                  : 'eq-line eq-line-visible'
                : 'eq-line eq-line-hidden';
              // Split row on unescaped & and wrap each non-empty cell
              const cells = row.text.split(/(?<!\\)&/).map((cell) => {
                const t = cell.trim();
                if (!t || t === '\\hline') return cell;
                return `\\htmlClass{${cls}}{${t}}`;
              });
              return cells.join(' & ') + row.sep;
            })
            .join('\n');

          return katex.renderToString(`${prefix}\n${taggedBody}\n${suffix}`, {
            displayMode: true,
            throwOnError: false,
            strict: false,
            trust: true,
          });
        }
      }
    }

    return katex.renderToString(expr, {
      displayMode: true,
      throwOnError: false,
      strict: false,
      trust: hasMorphTokens,
    });
  } catch {
    return `<span class="katex-error">${escapeHtml(latex)}</span>`;
  }
}

/**
 * Render rich text supporting:
 * - Display math: $$ ... $$ and \[ ... \]
 * - Inline math: $ ... $ and \( ... \)
 * - Line breaks: \\ or newline
 * - Basic LaTeX text macros: \textbf{...}, \textit{...}, \emph{...}, \LaTeX, \&, \%
 */
export function renderRichTextHtml(
  input: string,
  opts?: { morphStage?: number }
): string {
  let source = input;
  let stepBadgeHtml = '';
  if (hasMorphStages(input)) {
    const stages = splitMorphStages(input);
    const stageIdx = Math.max(0, Math.min(stages.length - 1, opts?.morphStage ?? 0));
    source = stages[stageIdx] ?? '';
    if (stages.length > 1) {
      stepBadgeHtml = `<span class="morph-step-pill">(${stageIdx + 1}/${stages.length})</span> `;
    }
  }

  // 1. Extract and render math segments into placeholders first
  //    so text macros like \textbf{Sample Space $\Omega$:} can span across inline math.
  const mathTokens: string[] = [];
  const tokenRegex = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\.|[^$\\])+\$)/g;

  const withPlaceholders = source.replace(tokenRegex, (match) => {
    const idx = mathTokens.length;
    if (match.startsWith('$$') && match.endsWith('$$') && match.length >= 4) {
      const expr = match.slice(2, -2).trim();
      mathTokens.push(
        katex.renderToString(expr, {
          displayMode: true,
          throwOnError: false,
          strict: false,
        })
      );
    } else if (match.startsWith('\\[') && match.endsWith('\\]') && match.length >= 4) {
      const expr = match.slice(2, -2).trim();
      mathTokens.push(
        katex.renderToString(expr, {
          displayMode: true,
          throwOnError: false,
          strict: false,
        })
      );
    } else if (match.startsWith('\\(') && match.endsWith('\\)') && match.length >= 4) {
      const expr = match.slice(2, -2).trim();
      mathTokens.push(
        katex.renderToString(expr, {
          displayMode: false,
          throwOnError: false,
          strict: false,
        })
      );
    } else if (match.startsWith('$') && match.endsWith('$') && match.length >= 2) {
      const expr = match.slice(1, -1).trim();
      mathTokens.push(
        katex.renderToString(expr, {
          displayMode: false,
          throwOnError: false,
          strict: false,
        })
      );
    } else {
      mathTokens.push(escapeHtml(match));
    }
    return `@@MATH_TOKEN_${idx}@@`;
  });

  // 2. Escape plain text and apply lightweight LaTeX text macros
  let html = escapeHtml(withPlaceholders);
  html = html.replace(/\\textbf\{([^}]*)\}/g, '<strong>$1</strong>');
  html = html.replace(/\\(?:textit|emph)\{([^}]*)\}/g, '<em>$1</em>');
  html = html.replace(/\\LaTeX\b/g, '<span class="latex-logo">L<sup>A</sup>T<sub>E</sub>X</span>');
  html = html.replace(/\\&amp;/g, '&amp;');
  html = html.replace(/\\%/g, '%');
  html = html.replace(/\\qquad\b/g, '&emsp;&emsp;');
  html = html.replace(/\\quad\b/g, '&emsp;');
  html = html.replace(/\\;/g, '&ensp;');
  html = html.replace(/\\,/g, '&thinsp;');
  html = html.replace(/\\\\/g, '<br/>');
  html = html.replace(/\n/g, '<br/>');

  // 3. Restore rendered KaTeX HTML
  return stepBadgeHtml + html.replace(/@@MATH_TOKEN_(\d+)@@/g, (_m, i) => mathTokens[Number(i)] ?? '');
}
