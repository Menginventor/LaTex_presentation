# Action Equation — Current State & Architecture Summary

## Short Answer: Declarative `.tex` Code or Custom JS?

**Authoring is 100% declarative `.tex` code — no custom JS per slide is needed.**

All Action Equation slides in `content/presentation.tex` (`5.1b`, `5.4`, `5.6b`, `5.7b1`, `5.7b2`) are authored purely in `.tex` and compiled/rendered by the shared presentation engine (`engine/src/`). You never write JavaScript for a specific slide or equation.

At the same time, the **shared engine** uses a set of **automatic visual heuristics in TypeScript** (`SlideElementView.tsx`) to decide *how* each stage transition animates (glide, vertical substitution, symbol arc-morph, distribution, or cross-fade) based on the token keys you write in `.tex`.

---

## 1. Well-Defined `.tex` Language Primitives (Compiled by the Engine)

| Primitive | Scope | What It Does |
|---|---|---|
| `\morphstep` | `\eq{...}` and `\text{...}` | Splits an element into ordered stages (`0..M-1`). Each stage transition consumes 1 click (`M-1` total clicks). |
| `\m{key}{body}` | `\eq{...}` | Tags a math sub-expression with a stable identity (`m-tok-<key>`) so the FLIP engine tracks and glides it across stages. |
| `\m{key__1}{body}`, `\m{key__2}{body}` | `\eq{...}` | **Clone / distribution syntax**: inherits starting coordinates from `\m{key}` in the previous stage so one symbol duplicates and glides into multiple terms (e.g. distributing $n$). |
| `\hl{body}` | `\eq{...}` | Renders a zero-layout-shift amber highlight pill (`.m-hl`) with pop-in animation. Can wrap single or multiple `\m{...}` tokens. |
| `\hide` | `\eq{...}` stage | Keeps a secondary morph equation invisible (`opacity: 0`) while reserving its vertical height so lower elements never jump. |
| `\phantom{...}` & `\mathclap{...}` | Standard KaTeX | Used to pre-widen parentheses or gaps to exact target width without hiding the current term. |
| `\anim[target=..., effect=morph, duration=...]` | `\begin{animations}` | Binds the multi-stage sequence to the slide's click queue. Pair with `trigger=with-previous` to sync a secondary equation and a step-only `\text` callout box. |
| `byLine=true` + `effect=morph` | `\eq{...}` | Can be combined on the same multi-line equation (used on Slide `5.4`: line-by-line fade-in followed by `after-previous` `\hl{...}` highlight). |

---

## 2. How the Compilation & Render Pipeline Works

1. **Parser (`engine/src/parser/parseTex.ts`)**: Parses `\eq`, `\text`, and `\anim[effect=morph]` with zero slide-specific logic.
2. **Scheduler (`engine/src/engine/animationEngine.ts`)**:
   - Counts `\morphstep` stages via `splitMorphStages()`.
   - Expands `M` stages into `M - 1` click steps and keeps `with-previous` elements (secondary equations + green callout boxes) locked to the exact same click index.
3. **LaTeX / KaTeX Compiler (`engine/src/utils/latexRender.ts`)**:
   - Expands `\m{key}{...}` → `\htmlClass{m-tok m-tok-key}{...}` and `\hl{...}` → `\htmlClass{m-hl}{...}` (`trust: true`).
   - Appends an invisible `\vphantom{\Bigg[}` vertical strut to single-line `\morphstep` equations so KaTeX's math axis stays locked vertically across all stages.
   - Automatically prepends the `(x/N)` step badge to `\text` blocks containing `\morphstep`.
4. **FLIP Animator (`engine/src/components/SlideElementView.tsx`)**:
   - Captures clean resting DOM rects synchronously (`nextStageRects`) *before* starting animations (safe against rapid clicking).
   - Uses `getVisualRect()` to measure true KaTeX glyph bounds (including tall `\Bigg[` / `\Bigg(` delimiters) and anchors `transform-origin` to each glyph's visual center.
   - Automatically animates KaTeX `.frac-line` bars for both entering and surviving fractions.
5. **Presenter Controls (`engine/src/components/PresenterMode.tsx`)**:
   - Provides the on-slide `↺ Restart (step/total)` pill, HUD `↺ Restart` button, and `R` shortcut.

---

## 3. Automatic Engine Heuristics (What the Shared JS Decides for You)

Because `.tex` stages only declare *what each stage looks like* (not low-level keyframes), `SlideElementView.tsx` infers the transition style automatically:

| Detected Pattern Between Stage `k` → `k+1` | Automatic Animation Behavior |
|---|---|
| Same key, same text (`\m{a}` → `\m{a}`) | Unified FLIP glide (`cubic-bezier(0.22, 1, 0.36, 1)`). If size changed (e.g. `\Bigg[` → `\big[`), smoothly scales vertically in lockstep with neighbors. |
| Same key, different text (e.g. `\m{prod}{\prod_{k=1}^n}` → `\m{prod}{n}`) | Cross-fading arcing **symbol morph** (old glyph ghost arcs & dissolves into new glyph). |
| Exiting key(s) + entering key(s) | **Substitution**: exiting tokens slide straight down & fade out; entering tokens drop strictly vertically from above (`-36px → 0`). Auto-detects expand-first vs shrink-later if neighbors move. |
| `\m{n}` → `\m{n__1}`, `\m{n__2}`, … | **Distribution**: holds original `n` ghost in place while cloned `n` tokens glide into open slots, then fades out original `n` and re-adjusts. |
| Zero shared non-operator tokens (or `\hide` → visible) | **Cross-fade**: fades out old equation in place and fades in new equation (no drop/morph). |

---

## 4. Current Limitations & Optional Next Improvements

- **Works out-of-the-box without custom JS**, **but** complex multi-beat choreography (like pre-widening parentheses to exact target width on `5.7b1` step `3/15` or `5.7b2` step `3/22`) currently relies on authoring an explicit intermediate `\morphstep` with `\phantom{...}` / `\mathclap{...}`.
- **Heuristic edge cases**: If you ever want a token with a different key *not* to drop from above, or want to force a cross-fade even when tokens share keys, there is no explicit per-step option yet.
- **Recommended next step (if you want to formalize further)**:
  1. Add optional per-step directives such as `\morphstep[mode=fade|sub|morph]` so authors can override heuristics declaratively when needed.
  2. Document `\morphstep`, `\m{key}{...}`, `\m{key__i}{...}`, `\hl{...}`, and `\hide` inside `TEX_SPEC.md` so AI assistants and future authors have the complete formal spec in one place.
