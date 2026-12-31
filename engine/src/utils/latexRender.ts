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
  let expr = latex.trim();
  if (expr.startsWith('\\[') && expr.endsWith('\\]')) expr = expr.slice(2, -2).trim();
  else if (expr.startsWith('$$') && expr.endsWith('$$') && expr.length >= 4) expr = expr.slice(2, -2).trim();
  const m = expr.match(MULTILINE_ENV_RE);
  if (!m) return 1;
  const rows = splitAlignedRows(m[3]);
  return Math.max(1, rows.length);
}

/** Render a display-mode LaTeX equation using KaTeX (also supports line-by-line reveal for aligned/array blocks) */
export function renderEquationHtml(
  latex: string,
  lineReveal?: { revealedLines?: number; enteringLine?: number }
): string {
  try {
    let expr = latex.trim();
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
    } else if (!expr.startsWith('\\begin{') && /(?:^|[^\\])(?:\\\[|\\\()|\$\$|\$/.test(expr)) {
      // Mixed text + math delimiters (e.g. "For:\n\[ ... \]") -> render as unified LaTeX block!
      // Note: ignore `\\[8pt]` row-spacing syntax (preceded by `\`) and raw `\begin{...}` environments.
      return renderRichTextHtml(expr);
    }

    // If line-by-line reveal is active, tag each row's cells with \htmlClass so KaTeX keeps exact alignment
    if (lineReveal?.revealedLines !== undefined) {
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
              const isVisible = lineNum <= lineReveal.revealedLines!;
              const isEntering = lineReveal.enteringLine === lineNum;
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
export function renderRichTextHtml(input: string): string {
  // 1. Extract and render math segments into placeholders first
  //    so text macros like \textbf{Sample Space $\Omega$:} can span across inline math.
  const mathTokens: string[] = [];
  const tokenRegex = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\.|[^$\\])+\$)/g;

  const withPlaceholders = input.replace(tokenRegex, (match) => {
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
  html = html.replace(/\\\\/g, '<br/>');
  html = html.replace(/\n/g, '<br/>');

  // 3. Restore rendered KaTeX HTML
  return html.replace(/@@MATH_TOKEN_(\d+)@@/g, (_m, i) => mathTokens[Number(i)] ?? '');
}
