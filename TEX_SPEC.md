# TeXPres Slide Language Specification & AI Context (v1.0)

> **Purpose:** Provide this document as context to an AI assistant so it can generate valid, visually balanced `.tex` slide decks that render cleanly in the **TeXPres** web presentation engine without syntax or layout errors.

---

## 1. Render Engine Architecture (What the AI Must Know)

- **Aspect Ratio & Reference Stage:** Every slide is rendered on a **16:9 stage** (`960 × 540` reference pixels) that scales proportionally to any screen.
- **Coordinate Units:** All `x`, `y`, `w`, `h`, `margin`, and `gap` values are **percentages (`0–100`)** of the 16:9 stage.
- **Math Engine:** All equations are rendered with **KaTeX** (NOT full TeXLive/pdflatex). Only KaTeX-supported math macros and environments are valid.
- **Bidirectional Round-Trip:** Every `.tex` file is parsed into slides and serialized back losslessly. Exported `.tex` files can be re-imported or saved to Google Drive / local disk.

---

## 2. Document Header

Always begin a deck with the header directives:

```tex
% LaTeX Presentation Deck (TeXPres Format v1.0)
\texpres{1.0}
\title{Your Presentation Title}
\theme{light}
```

| Directive | Allowed Values | Notes |
|---|---|---|
| `\texpres{1.0}` | `1.0` | Format version (recommended) |
| `\title{...}` | Plain text | Deck title (also used as default Export / Google Drive filename) |
| `\theme{...}` | `light` \| `dark` | Default palette (`light` = `#ffffff` bg, `#0f172a` text; `dark` = `#0f172a` bg, `#f8fafc` text) |

Lines starting with `%` are ignored as comments.

---

## 3. Slide Environment

Each slide is a `\begin{slide}[...] ... \end{slide}` block:

```tex
\begin{slide}[id=s1, title={Slide Title}, bg=#ffffff, layout=flow, margin=6]
  ... elements ...

  \begin{animations}
    ... optional animation steps ...
  \end{animations}
\end{slide}
```

| Option | Default | Description |
|---|---|---|
| `id` | `s1`, `s2`, ... | Unique slide ID (alphanumeric, `-`, `_`) |
| `title` | `Slide N` | Sidebar label. **Wrap in `{...}` if it contains spaces, commas, or `=`** |
| `bg` | `#ffffff` (light) | Slide background hex color |
| `layout` | `canvas` | **`flow` (RECOMMENDED for AI)** stacks blocks top-to-bottom automatically inside `margin`; `canvas` uses explicit `x, y, w, h` |
| `margin` | `6` | Page margin in `%` (used when `layout=flow`) |
| `disabled` | `false` | Set `disabled=true` to keep a slide editable in Studio while skipping it in Present Mode |

> **AI Rule:** Prefer `layout=flow` for content slides so elements never overlap. Use `layout=canvas` (or `float=true` inside a flow slide) only for title slides, custom diagrams, or full-stage interactive widgets.

---

## 4. Content Elements

### 4.1 Unified Text & Inline/Block LaTeX (`\text`)
Use `\text` for headings, prose, callout boxes, and mixed text + math.

```tex
\text[id=s1-t1, size=20, color=#1e293b, bg=#f8fafc, align=left, bold=false, italic=false]{
  \textbf{Key Idea:} For i.i.d. random variables $X_1, \dots, X_n$ with $\mathbf{E}[X_i] = \mu$, the standardized sum converges to $\mathcal{N}(0,1)$.
}
```

- **Supported inline formatting inside `\text{...}`:**
  - Inline math: `$ ... $` or `\( ... \)`
  - Display math: `$$ ... $$` or `\[ ... \]`
  - Text macros: `\textbf{...}`, `\textit{...}`, `\emph{...}`, `\LaTeX`, `\&`, `\%`
  - Line break: `\\` or newline
- **Do NOT use** unsupported LaTeX document macros inside `\text{...}` (`\begin{itemize}`, `\item`, `\section`, `\href`, `\color`, `\hspace`). Use plain bullet symbols (`•`) or `\\` instead.

### 4.2 Display Equation (`\eq`)
Use `\eq` for centered display-mode KaTeX formulas (auto-scales down if wider than the slide).

```tex
\eq[id=s1-eq1, size=26, color=#1d4ed8, bg=#eff6ff]{
  \begin{aligned}
  \varphi_{Z_n}(t) &= \left[\varphi_Y\!\left(\frac{t}{\sqrt{n}}\right)\right]^n \\
  \lim_{n \to \infty} \varphi_{Z_n}(t) &= e^{-t^2/2}
  \end{aligned}
}
```

- Do **not** wrap pure equations in outer `$$...$$` or `\[...\]` (though the engine strips them if present).
- Supported KaTeX environments: `aligned`, `alignedat`, `array`, `cases`, `pmatrix`, `bmatrix`, `vmatrix`, `matrix`.
- Use `\mathbf{E}` and `\mathbf{P}` for solid expectation/probability operators, and `\mathbb{R}`, `\mathcal{N}`, `\mathcal{F}` for sets/distributions.

### 4.3 Image (`\img`)
```tex
\img[id=s1-img, w=60, h=42, fit=contain, caption={Convergence to Gaussian}]{assets/clt-convergence.svg}
```
- `fit`: `contain` (default), `cover`, `fill`.
- Path is relative to `content/` (e.g., `assets/diagram.svg`) or an absolute URL.

### 4.4 Standalone Interactive Widget (`\widget`)
Embeds an interactive HTML file from `engine/public/widget/` (query params supported).
```tex
\widget[id=s1-w, x=4, y=14, w=92, h=82]{widget/probability-set-explorer.html?mode=1.2}
```

### 4.5 Vertical Space (`\vspace`) — Flow Mode Only
```tex
\vspace[id=s1-v1, h=2]
```
- `h` is height in `%` of slide height (`1` to `6` is typical).

### 4.6 Multi-Column Layout (`\begin{columns}`) — Flow Mode Only
```tex
\begin{columns}[id=s1-cols, gap=2]
  \begin{column}[w=48]
    \text[id=s1-c1, size=18, color=#1e293b, bg=#eff6ff]{\textbf{Left:} Explanation text.}
  \end{column}
  \begin{column}[w=48]
    \eq[id=s1-c2, size=24, color=#1d4ed8]{\varphi_Z(t) = e^{-t^2/2}}
  \end{column}
\end{columns}
```
- Column widths `w` should sum to `≤ 100` (e.g., two `w=48` with `gap=4`, or three `w=33` with `gap=2`).

### 4.7 Absolute Positioning (`layout=canvas` or `float=true`)
In `layout=canvas`, every element specifies `x, y, w, h` in `%`.
In `layout=flow`, add `float=true, x=..., y=..., w=..., h=...` to pin a specific element at exact coordinates.

---

## 5. Animation Queue (`\begin{animations}`)

Place at the bottom of a `\begin{slide}` block. Elements not listed in `\begin{animations}` appear immediately when the slide opens.

```tex
\begin{animations}
  \anim[id=a1, target=s1-eq1, effect=fade-in-up, trigger=on-click, duration=500]
  \anim[id=a2, target=s1-t2, effect=fade-in, trigger=after-previous, duration=400, delay=100]
\end{animations}
```

| Option | Allowed Values |
|---|---|
| `id` | Unique within the slide (`a1`, `a2`, ...) |
| `target` | Must match an element `id` on the same slide |
| `effect` | `fade-in`, `fade-out`, `fade-in-up`, `fade-in-down`, `zoom-in`, `zoom-out` |
| `trigger` | `on-click` (waits for next click/key), `with-previous`, `after-previous` |
| `duration` | Milliseconds (typical `350`–`600`) |
| `delay` | Optional milliseconds before starting (default `0`) |

---

## 6. Design & Typography Guidelines for AI Generation

1. **Option Quoting:** Always wrap option values containing spaces, commas, brackets, or `=` in `{...}` (e.g., `title={2.1 Random Variable}`, `caption={Sample Mean}`).
2. **Prevent Vertical Overflow (16:9):**
   - Keep **4–6 blocks maximum** per `layout=flow` slide.
   - Recommended font sizes (for `960 × 540` stage):
     - Slide Title: `size=30` to `34`, `bold=true`, `color=#0f172a`
     - Body Text: `size=18` to `21`, `color=#1e293b`
     - Display Equations: `size=22` to `28`, `color=#1d4ed8`
     - Callouts / Notes: `size=15` to `18`
3. **Recommended Light-Theme Palette:**
   - Primary text: `#0f172a` / `#1e293b`, Muted text: `#475569`
   - Math accent: `color=#1d4ed8`, `bg=#eff6ff` (blue)
   - Key result / success: `color=#065f46`, `bg=#ecfdf5` (emerald)
   - Warning / key rule: `color=#b45309`, `bg=#fffbeb` (amber)
   - Neutral card: `bg=#f8fafc`
4. **Unique IDs:** Prefix every element ID with its slide ID (e.g., `s4-title`, `s4-eq1`, `s4-note`) so IDs never collide.
5. **No Raw TeX Boilerplate:** Never emit `\documentclass`, `\usepackage`, `\begin{document}`, or `\end{document}`.

---

## 7. Complete Copy-Paste Example for AI

```tex
% LaTeX Presentation Deck (TeXPres Format v1.0)
\texpres{1.0}
\title{Sample Presentation}
\theme{light}

\begin{slide}[id=s1, title={Title Slide}, bg=#ffffff]
  \text[id=s1-title, x=8, y=28, w=84, h=18, size=42, color=#0f172a, align=center, bold=true]{Introduction to Fourier Analysis}
  \text[id=s1-sub, x=12, y=50, w=76, h=10, size=20, color=#475569, align=center]{From Periodic Waves to Continuous Spectra}
  \eq[id=s1-eq, x=20, y=64, w=60, h=18, size=30, color=#1d4ed8]{\hat{f}(\xi) = \int_{-\infty}^{\infty} f(x)\,e^{-2\pi i x \xi}\,dx}

  \begin{animations}
    \anim[id=a1, target=s1-eq, effect=fade-in-up, trigger=on-click, duration=550]
  \end{animations}
\end{slide}

\begin{slide}[id=s2, title={Core Properties}, bg=#ffffff, layout=flow]
  \text[id=s2-title, size=32, color=#0f172a, bold=true]{1. Linearity \& Convolution}
  \vspace[id=s2-v1, h=2]
  \begin{columns}[id=s2-cols, gap=3]
    \begin{column}[w=48]
      \text[id=s2-c1, size=18, color=#1e293b, bg=#f8fafc]{\textbf{Linearity:} Scaling and adding signals scales and adds their spectra.}
    \end{column}
    \begin{column}[w=48]
      \eq[id=s2-c2, size=22, color=#1d4ed8, bg=#eff6ff]{\mathcal{F}\{f * g\} = \mathcal{F}\{f\} \cdot \mathcal{F}\{g\}}
    \end{column}
  \end{columns}
  \vspace[id=s2-v2, h=2]
  \text[id=s2-note, size=18, color=#065f46, bg=#ecfdf5, align=center]{\textbf{Takeaway:} Convolution in time becomes simple multiplication in frequency.}

  \begin{animations}
    \anim[id=a1, target=s2-c2, effect=fade-in-up, trigger=on-click, duration=500]
    \anim[id=a2, target=s2-note, effect=fade-in, trigger=on-click, duration=450]
  \end{animations}
\end{slide}
```
