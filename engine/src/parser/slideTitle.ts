import type { SlideElement } from './types';

/**
 * Identify the LaTeX text block acting as a slide's title.
 * Priority:
 *  1. Text element whose id ends with "-title" or matches /^title\d*$/i
 *  2. First bold text element with fontSize >= 24 (outside column groups if available)
 */
export function findSlideTitleElement(elements: SlideElement[]): SlideElement | null {
  const byId = elements.find(
    (el) =>
      el.type === 'text' &&
      (/-title$/i.test(el.id) || /^title\d*$/i.test(el.id))
  );
  if (byId) return byId;

  const topHeading = elements.find(
    (el) =>
      el.type === 'text' &&
      !el.colGroup &&
      Boolean(el.bold) &&
      (el.fontSize ?? 22) >= 24
  );
  if (topHeading) return topHeading;

  const anyHeading = elements.find(
    (el) =>
      el.type === 'text' &&
      Boolean(el.bold) &&
      (el.fontSize ?? 22) >= 24
  );
  return anyHeading ?? null;
}

/**
 * Convert a LaTeX title block string into a clean plain-text slide title
 * suitable for the sidebar, metadata, and \begin{slide}[title={...}].
 */
export function extractPlainTitle(latex: string): string {
  if (!latex || !latex.trim()) return 'Untitled';

  let s = latex.trim();

  // Remove \morphstep tail if someone ever used it in a title
  if (s.includes('\\morphstep')) {
    s = s.split(/\\morphstep\b/)[0].trim();
  }

  // Unwrap simple formatting commands repeatedly (e.g. \textbf{...}, \text{...})
  for (let pass = 0; pass < 4; pass++) {
    s = s.replace(
      /\\(?:textbf|textit|emph|text|mathrm|mathbf|mathcal|mathbb|operatorname)\{([^{}]*)\}/g,
      '$1'
    );
  }

  // Convert common LaTeX symbols & constructs to readable Unicode
  // Note: run \sqrt before \frac so nested \frac{t}{\sqrt{n}} converts cleanly to t/√n,
  // and use (?![A-Za-z]) instead of \b so subscripted commands like \varphi_Y match.
  const replacements: [RegExp, string][] = [
    [/\\&/g, '&'],
    [/\\%/g, '%'],
    [/\\\\/g, ' '],
    [/\\(?:left|right|big|Big|bigg|Bigg)(?![A-Za-z])/g, ''],
    [/\\[!,:;]|\\quad(?![A-Za-z])|\\qquad(?![A-Za-z])/g, ' '],
    [/\\sqrt\{([^{}]*)\}/g, '√$1'],
    [/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2'],
    [/\\bar\s*\{?X\}?_?n/g, 'X̄ₙ'],
    [/\\bar\s*\{?([A-Za-z])\}?/g, '$1̄'],
    [/\\varphi(?![A-Za-z])/g, 'φ'],
    [/\\phi(?![A-Za-z])/g, 'φ'],
    [/\\Omega(?![A-Za-z])/g, 'Ω'],
    [/\\sigma(?![A-Za-z])/g, 'σ'],
    [/\\mu(?![A-Za-z])/g, 'μ'],
    [/\\alpha(?![A-Za-z])/g, 'α'],
    [/\\varepsilon(?![A-Za-z])|\\epsilon(?![A-Za-z])/g, 'ε'],
    [/\\infty(?![A-Za-z])/g, '∞'],
    [/\\pm(?![A-Za-z])/g, '±'],
    [/\\cdot(?![A-Za-z])/g, '·'],
    [/\\times(?![A-Za-z])/g, '×'],
    [/\\le(?![A-Za-z])|\\leq(?![A-Za-z])/g, '≤'],
    [/\\ge(?![A-Za-z])|\\geq(?![A-Za-z])/g, '≥'],
    [/\\xrightarrow\{d\}/g, '→ᵈ'],
    [/\\to(?![A-Za-z])|\\rightarrow(?![A-Za-z])/g, '→'],
    [/\\prod(?![A-Za-z])/g, '∏'],
    [/\\sum(?![A-Za-z])/g, '∑'],
    [/\\ln(?![A-Za-z])/g, 'ln'],
    [/\\LaTeX(?![A-Za-z])/g, 'LaTeX'],
  ];

  for (const [re, rep] of replacements) {
    s = s.replace(re, rep);
  }

  // Strip math delimiters and remaining LaTeX grouping braces
  s = s.replace(/\$\$|\$|\\\[|\\\]|\\\(|\\\)/g, '');
  s = s.replace(/[{}]/g, '');
  s = s.replace(/\s+/g, ' ').trim();

  return s || 'Untitled';
}

/** Derive a slide's title from its elements (or "Untitled" if no title block exists). */
export function deriveSlideTitle(elements: SlideElement[]): string {
  const titleEl = findSlideTitleElement(elements);
  return titleEl ? extractPlainTitle(titleEl.content) : 'Untitled';
}
