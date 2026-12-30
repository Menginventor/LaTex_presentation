import katex from 'katex';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Render a display-mode LaTeX equation using KaTeX (also handles mixed text + \[...\] / $...$ gracefully) */
export function renderEquationHtml(latex: string): string {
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
