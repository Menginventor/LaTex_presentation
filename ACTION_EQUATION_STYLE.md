# Action Equation Style Guide & AI Authoring Playbook

> **Purpose:** This document captures the exact algebraic choreography, animation transitions, LaTeX macro techniques, and narration script style developed across all 16 Action Equation slides in [content/presentation.tex](content/presentation.tex).
> Feed this file alongside [TEX_SPEC.md](TEX_SPEC.md) to an AI assistant when generating new Action Equation slides so it produces smooth, jitter-free derivations on the first pass.

---

## 1. Core Philosophy & Pedagogical Rhythm

Every algebraic step follows a predictable **3-beat rhythm** instead of abruptly jumping from one line to the next:

1. **Spotlight (`\hl{...}` — 1 click):** Highlight the exact sub-expression(s) about to change. The narration box explains *why* and *what rule* is about to be applied.
2. **Prepare Space & Transform (1 click, optionally chained with `\morphauto`):**
   - If the new expression is wider or narrower, pre-open or hold the slot with `\phantom{...}` + `\mathclap{...}` / `\mathrlap{...}` so neighbors glide smoothly without colliding.
   - Execute the algebraic motion (glide, arc, distribute, substitute, merge, or cancel).
3. **Settle / Clean Up (automatic via `\morphauto`):** Collapse temporary `\phantom` padding, drop temporary parentheses, or draw the final `\boxed{...}` frame without requiring an extra presenter click.

**Golden Rule:** *One mathematical idea per click.* Break complex steps (like distribution, change of variables, or completing the square) into micro-beats connected by `\morphauto` so the presenter clicks once while the eye tracks every symbol.

---

## 2. Standard Slide Anatomy & Animation Wiring

Most Action Equation slides use `layout=flow` (or `layout=canvas` for fixed 2-row derivations) with 3 synchronized tracks:

```tex
\begin{slide}[id=sX, title={Equation: <Topic>}, bg=#ffffff, layout=flow]
  \text[id=sX-title, size=27, color=#0f172a, bold=true]{Equation: <Topic>}
  \vspace[id=sX-v1, h=1]
  \text[id=sX-sub, size=17, color=#475569]{<1-sentence goal of the derivation>}
  \vspace[id=sX-v2, h=2]

  % Track 1: Primary Action Equation
  \eq[id=sX-eq, size=22, color=#1d4ed8, bg=#eff6ff]{
    ... \morphstep ... \morphauto ...
  }
  \vspace[id=sX-v2b, h=1]

  % Track 2 (Optional): Secondary Scratchpad / Identity / Order-Check Equation
  \eq[id=sX-eq2, size=19, color=#92400e, bg=#fffbeb]{
    \hide \morphstep ... \morphstep \hide
  }
  \vspace[id=sX-v3, h=2]

  % Track 3: Synced Narration / Script Box (auto-numbered "(k/N)" by engine)
  \text[id=sX-hint, size=17, color=#065f46, bg=#ecfdf5, align=center]{
    ... \morphstep ... \morphstep ...
  }

  \begin{animations}
    \anim[id=a1, target=sX-eq,   effect=morph, trigger=on-click,      duration=900]
    \anim[id=a2, target=sX-eq2,  effect=morph, trigger=with-previous, duration=800]
    \anim[id=a3, target=sX-hint, effect=morph, trigger=with-previous, duration=450]
  \end{animations}
\end{slide}
```

### Timing Conventions Observed in CLT Deck

| Track | Role | Typical `size` | Typical Colors | Typical `duration` |
|---|---|---:|---|---:|
| `*-eq` | Primary derivation | `21–29` | `color=#1d4ed8`, optional `bg=#eff6ff` | `750–1150` ms (`750–850` standard, `1150` dense Taylor) |
| `*-eq2` | Sidecar identity / scratchpad | `19` | `color=#475569` (neutral) or `color=#92400e, bg=#fffbeb` (amber callout) | `700–1050` ms |
| `*-hint` | Presenter/viewer script | `17–19` | `color=#065f46, bg=#ecfdf5, align=center` | `400–500` ms |

### Strict Stage-Count Parity Rule
- The total number of stages (`1 + count(\morphstep) + count(\morphauto)`) **must be identical** across `*-eq`, `*-eq2`, and `*-hint`.
- Only `*-eq` needs `\morphauto` markers; `*-eq2` and `*-hint` can use `\morphstep` at the corresponding boundaries (the engine advances all `with-previous` tracks together when `*-eq` auto-advances).

---

## 3. Complete Action Equation Primitive Reference

| Primitive | Effect in Engine (`latexRender.ts` & `SlideElementView.tsx`) | When to Use |
|---|---|---|
| `\morphstep` | Stage separator that waits for a **presenter click**. | Between distinct pedagogical beats (highlight, transform, next step). |
| `\morphauto` | Stage separator that **auto-advances** immediately after the previous stage's motion finishes. | Multi-beat mechanical choreography (open space → drop in → close space; distribute → remove parens; `\fcolorbox` → `\boxed`). |
| `\m{key}{body}` | Assigns stable FLIP identity `m-tok-<key>`. Same key + same text = smooth glide. Same key + different text = arcing symbol morph. | Wrap every persistent symbol, operator, parenthesis, and term that should glide cleanly. |
| `\m{key__1}{body}`, `\m{key__2}{body}` | **Clone / Distribution syntax**: inherits starting coordinates from `\m{key}` in the previous stage. | Distributing a factor across a sum (e.g., $n$ or $\sigma_X^2$) or copying outcomes from $\Omega$ into event $A$. |
| `\hl{...}` | Zero-layout-shift amber highlight pill (`.m-hl`) with pop-in animation. | Spotlight target term(s) one click *before* acting on them. |
| `\arc{...}` | Forces FLIP glide along a **curved parabolic arc** instead of a straight line. | When a moving term crosses *over* other terms (distributing, factoring out, reordering, cancelling fractions) so it never collides visually. |
| `\bbox{...}` | Crisp black outline box (`.m-box`) around a sub-expression. | Isolating a nested expression (e.g., the exponent of $e^{\bbox{\cdots}}$) right before pulling it down to a workspace row. |
| `\hide` | Renders an invisible vertical strut (`opacity: 0`) preserving height. | Hiding `*-eq2` on stages where no sidecar identity is needed, preventing vertical layout jumps. |
| `\vphantom{...}` | Invisible vertical height lock. | Place at the start of every row in `aligned`/`gathered` using the tallest expression on the slide so rows never shift vertically. |
| `\phantom{...}` + `\mathclap{...}` / `\mathrlap{...}` | Width reservation & zero-width centered/left overlay. | Pre-widening a slot before an expanding substitution, holding width during a shrinking substitution, or overlapping two tokens to merge them. |
| `\fcolorbox{transparent}{transparent}{$\displaystyle ...$}` | Invisible box with identical padding to `\boxed{...}`. | Placed right before `\morphauto` → `\boxed{...}` so the final answer box appears with zero position shift. |

### Token Key Naming Conventions
Use short, semantic, consistent keys so the FLIP engine tracks identities reliably:
- Anchors: `lhs`, `eq`, `lim`, `int`, `intx`, `intz`, `dx`, `dy`
- Delimiters: `lp`/`rp`, `lb`/`rb`, `lpx`/`rpx`, `lnL`/`lnLr`, `expL`/`expLr`
- Signs & operators: `plus`, `min`, `m1`, `m2`, `p1`, `p2`, `s1`, `s2`
- Clones: `<baseKey>__1`, `<baseKey>__2`, `<baseKey>__3` (e.g., `n__1`, `ny2__1`, `hh__1`)
- **Rule:** Never reuse a key for an unrelated replacement (that triggers an arc-morph instead of a vertical substitution). Conversely, *intentionally* reuse a key when you want a symbol to morph directly into another (e.g. `\m{prod}{\prod_{k=1}^n}` → `\m{prod}{n}` on slide `s9m`).

---

## 4. Catalog of Algebraic Operations & Animation Recipes

These 10 recipes cover every algebraic manipulation used across the CLT presentation.

### Recipe 1: Simple In-Place Substitution (Similar Width)
*Used in: `s16m`, `s9m`*
1. Click 1: Wrap target in `\hl{\m{old}{...}}`.
2. Click 2: Replace with a **new key** `\m{new}{...}` (engine drops exiting token down and drops entering token from above).

```tex
\m{c0}{1} \hl{\m{t2}{+\,\frac{\varphi_Y''(0)}{2!}\,u^2}} \m{t3}{+\,\cdots}
\morphstep
\m{c0}{1} \m{t2b}{-\,\frac{u^2}{2}} \m{t3}{+\,\cdots}
```

---

### Recipe 2: Expanding Substitution — Pre-Widened Slot (`\phantom` + `\mathclap` + `\morphauto`)
*Used in: `s6m`, `s17m1`, `s17m2`, `s6n_conv`*
When replacing a narrow symbol (like $\varphi_Y(t/\sqrt{n})$ or $nz$) with a wide expansion, widen the surrounding gap *first* while keeping the highlighted symbol centered inside, then auto-swap:

```tex
% Stage k: Highlight target
\m{n}{n}\,\m{lnR}{\ln}\m{lp}{\Bigg(}\hl{\m{phi}{\varphi_Y\!\left(\frac{t}{\sqrt{n}}\right)}}\m{rp}{\Bigg)}
\morphstep
% Stage k+1 (Click): Pre-widen parentheses to exact target width while keeping target centered
\m{n}{n}\,\m{lnR}{\ln}\m{lp}{\Bigg(}\phantom{1 -\,\frac{t^2}{2n} -\,\cdots}\mathclap{\hl{\m{phi}{\varphi_Y\!\left(\frac{t}{\sqrt{n}}\right)}}}\phantom{+\,\frac{\mathbf{E}[Y^4]}{24\,n^2}\,t^4 +\,o\!\left(\frac{1}{n^2}\right)}\m{rp}{\Bigg)}
\morphauto
% Stage k+2 (Auto): Drop in the expanded terms into the already-open space
\m{n}{n}\,\m{lnR}{\ln}\m{lp}{\Bigg(}\m{one}{1} \m{q2}{-\,\frac{t^2}{2n}} \cdots \m{rem}{+\,o\!\left(\frac{1}{n^2}\right)}\m{rp}{\Bigg)}
```

---

### Recipe 3: Shrinking Substitution — Hold-Width Collapse (`\phantom` + `\mathclap` + `\morphauto`)
*Used in: `s6m`, `s6n_conv`*
When replacing a wide expression (like an integral) with a compact symbol (like $\varphi_X(t)$), drop the compact symbol into the center of the old width *first*, then auto-collapse the empty padding:

```tex
% Stage k: Highlight wide factors
\m{lhs}{\mathcal{F}\{f_X * f_Y\}(t)} \m{eq}{=} \hl{\m{lpx}{\Big(}\m{intx}{\int_{-\infty}^{\infty}} \cdots \m{rpx}{\Big)}}\,\hl{\m{lp}{\Big(}\m{intz}{\int_{-\infty}^{\infty}} \cdots \m{rp}{\Big)}}
\morphstep
% Stage k+1 (Click): Replace in place while holding original width
\m{lhs}{\mathcal{F}\{f_X * f_Y\}(t)} \m{eq}{=} \phantom{\Big(\int_{-\infty}^{\infty} e^{itx}}\mathclap{\m{phix}{\varphi_X(t)}}\phantom{f_X(x)\,dx\Big)}\,\phantom{\Big(\int_{-\infty}^{\infty} e^{ity}}\mathclap{\m{phiy}{\varphi_Y(t)}}\phantom{f_Y(y)\,dy\Big)}
\morphauto
% Stage k+2 (Auto): Smoothly close the gap
\m{lhs}{\mathcal{F}\{f_X * f_Y\}(t)} \m{eq}{=} \m{phix}{\varphi_X(t)}\,\m{phiy}{\varphi_Y(t)}
```

---

### Recipe 4: Distribution (`a(b + c + d) → ab + ac + ad`) — 3-Beat `\morphauto`
*Used in: `s17m1`, `s6n_conv`*
1. Click 1: Highlight the outer factor `\hl{\m{n}{n}}`.
2. Click 2: Insert `\phantom{n}` slots in front of each inner term so terms slide open cleanly.
3. `\morphauto`: Clone `n` into `\m{n__1}{n}`, `\m{n__2}{n}`, ... (optionally wrap in `\arc{...}` to arc over parentheses/terms).
4. `\morphauto`: Remove the parentheses and settle.

```tex
% Beat 1 (Click): Highlight outer factor
\hl{\m{n}{n}}\,\m{lp2}{\Bigg(}\m{z1}{z} \m{m2}{-}\,\frac{\m{z2v}{z^2}}{\m{d2}{2}}\m{rp2}{\Bigg)}
\morphstep
% Beat 2 (Click): Pre-open slots inside parentheses
\hl{\m{n}{n}}\,\m{lp2}{\Bigg(}\phantom{n}\,\m{z1}{z} \m{m2}{-}\,\frac{\phantom{n}\,\m{z2v}{z^2}}{\m{d2}{2}}\m{rp2}{\Bigg)}
\morphauto
% Beat 3 (Auto): Clones glide/arc from m{n} into open slots
\m{lp2}{\Bigg(}\m{n__1}{n}\,\m{z1}{z} \m{m2}{-}\,\frac{\m{n__2}{n}\,\m{z2v}{z^2}}{\m{d2}{2}}\m{rp2}{\Bigg)}
\morphauto
% Beat 4 (Auto): Drop parentheses and re-center
\m{n__1}{n}\,\m{z1}{z} \m{m2}{-}\,\frac{\m{n__2}{n}\,\m{z2v}{z^2}}{\m{d2}{2}}
```

---

### Recipe 5: Factoring & Merging Duplicate Symbols (`\mathrlap` + `\arc`)
*Used in: `s3ba`, `s6n_conv`*
When two copies of the same symbol (e.g., $\tilde{x}^2$ and $\tilde{x}^2$, or $e^{A}$ and $e^{B}$, or two identical denominators $2\sigma_X^2\sigma_Y^2$) combine into one:
- Overlap both surviving tokens at the exact same position using `\mathrlap{...}` so both glide into the same spot.
- Wrap moving copies in `\arc{...}` so they hop cleanly over neighboring terms.
- On the next stage, drop the redundant `\mathrlap` copy (the engine's `isMergedOverlap()` removes it silently with zero exit drop!).

```tex
% Merging two common denominators 2\sigma_X^2\sigma_Y^2:
\dfrac{\m{m1}{-}\m{ny1}{\sigma_Y^2}\,\m{nx1}{\tilde{x}}^{\m{sq1}{2}} \m{m2}{-} \m{ny2}{\sigma_X^2}\,\m{nx2}{(\tilde{z}-\tilde{x})}^{\m{sq2}{2}}}{\mathrlap{\m{d2b}{2}\m{dxb}{\sigma_X^2}\m{dyb}{\sigma_Y^2}}\m{d2a}{2}\m{dxa}{\sigma_X^2}\m{dya}{\sigma_Y^2}}

% Factoring out \tilde{x}^2 with arcs:
\m{lpx}{\big(}\m{ny1}{\sigma_Y^2}\,\phantom{\tilde{x}^2} \m{s2}{+} \m{ny2__3}{\sigma_X^2}\phantom{\tilde{x}^2}\m{rpx}{\big)}\mathrlap{\arc{\m{nx1}{\tilde{x}}^{\m{sq1}{2}}}}\arc{\m{vu2}{\tilde{x}^2}}
```

---

### Recipe 6: Reordering / Swapping Terms (Commutativity & Fubini)
*Used in: `s6m`, `s6n_conv`*
1. Click 1: Highlight all moving elements (`\hl{\m{intz}{...}}`, `\hl{\m{intx}{...}}`, `\hl{\m{dx}{...}}`, `\hl{\m{dz}{...}}`).
2. Click 2: Place the exact same `\m{key}` tokens in their new positions. Wrap any term that jumps over a wide block in `\arc{...}`.

---

### Recipe 7: Pull-Down / Pull-Up 2-Row Workspace (`aligned` / `gathered`)
*Used in: `s3b0v`, `s6n_conv`, `s3ba`, `s3ba0`*
When a sub-expression needs multi-step side algebra without cluttering the main equation:
1. Always reserve Row 2 from stage 0 using `\\[14pt]` (or `\\[28pt]`) and `&\vphantom{...}` so Row 1 never jumps vertically.
2. Highlight (`\hl{...}`) or box (`\bbox{...}`) the target on Row 1.
3. Pull the sub-expression down onto Row 2 (either keeping Row 1 visible or hiding Row 1 with an empty `\vphantom` row during deep algebra).
4. Simplify on Row 2, then substitute the result back into Row 1 and clear Row 2 back to `&\vphantom{...}`.

```tex
\begin{aligned}
  \m{var}{\operatorname{Var}(X)} \m{eq}{=} &\,\hl{\m{E}{\mathbf{E}}\m{lb}{\big[}\m{x2}{X^2} \m{min}{-} \m{two}{2}\m{mu}{\mu}\m{x}{X}\m{rb}{\big]}} \m{plus}{+} \m{mu2}{\mu^2} \\[28pt]
  &\vphantom{\mathbf{E}\big[}
\end{aligned}
\morphstep
\begin{aligned}
  \m{var}{\operatorname{Var}(X)} \m{eq}{=} &\,\hl{\m{E}{\mathbf{E}}\m{lb}{\big[}\m{x2}{X^2} \m{min}{-} \m{two}{2}\m{mu}{\mu}\m{x}{X}\m{rb}{\big]}} \m{plus}{+} \m{mu2}{\mu^2} \\[28pt]
  &\,\m{Es1}{\mathbf{E}}\m{lbs1}{[}\m{x2s}{X^2}\m{rbs1}{]} \m{mins}{-} \m{Es2}{\mathbf{E}}\m{lbs2}{[}\m{twos}{2}\m{mus}{\mu}\m{xs}{X}\m{rbs2}{]}
\end{aligned}
```

---

### Recipe 8: Applying an Operator to Both Sides (`\ln`, `\exp`, `\frac{d}{dz}`, `\lim`)
*Used in: `s9m`, `s3c2m`, `s17m2`*
For wide wrapper operators like `\exp\{\cdot\}`:
1. Pre-open space with `\phantom{\exp\!\Big\{} ... \phantom{\Big\}}` → `\morphauto`.
2. Drop in `\m{expL}{\exp\!\Big\{} ... \m{expLr}{\Big\}}` and `\m{expR}{\exp\!\Big\{} ... \m{expRr}{\Big\}}`.
3. If an inverse pair cancels (e.g., $\exp\{\ln(\cdot)\}$), highlight *only the outer wrapper and inner inverse* while leaving the surviving core unhighlighted:
   `\hl{\m{expL}{\exp\!\Big\{}\m{lnL}{\ln\!\big(}}\m{lhs}{\varphi_{Z_n}(t)}\hl{\m{lnLr}{\big)}\m{expLr}{\Big\}}}`
4. Next click: remove the highlighted inverse tokens so `\m{lhs}{\varphi_{Z_n}(t)}` stays rock-steady.

---

### Recipe 9: Sequential Vanishing / Limit Terms (`\to 0`)
*Used in: `s16m`, `s17m2`*
When multiple terms vanish under $n \to \infty$ (or $\mathbf{E}[Y]=0$), remove them **one term per highlight-delete pair** so the viewer sees the order of each vanishing term ($O(n^{-1/2})$, $O(n^{-1})$, $o(1/n)$) before it disappears.

---

### Recipe 10: Zero-Jump Final Result Boxing (`\fcolorbox` → `\morphauto` → `\boxed`)
*Used in: `s3c`, `s3c2m`, `s3ba0`, `s3ba0c`, `s3ba`, `s3ba_ind_pf`, `s6n_conv`, `s6n_cf`*
Wrapping an equation directly in `\boxed{...}` adds padding that shifts tokens slightly. Instead, morph into a transparent `\fcolorbox` first, then `\morphauto` into `\boxed`:

```tex
\fcolorbox{transparent}{transparent}{$\displaystyle \vphantom{\sum_x}\m{pz}{p_{X+Y}(z)} \mathrel{\m{eq}{=}} \m{conv}{(p_X * p_Y)(z)}$}
\morphauto
\boxed{\vphantom{\sum_x}\m{pz}{p_{X+Y}(z)} \mathrel{\m{eq}{=}} \m{conv}{(p_X * p_Y)(z)}}
```

> **Note:** Inside `\fcolorbox` / `\boxed`, wrap `=` in `\mathrel{\m{eq}{=}}` and `+`/`-` in `\mathbin{\m{pl}{+}}` so KaTeX preserves proper relational/binary operator spacing around `\htmlClass` spans.

---

## 5. Narration Script Style (`*-hint`)

The green callout box (`color=#065f46, bg=#ecfdf5, align=center`) acts as a **live stage-by-stage presenter cue** (automatically prefixed with `(k/N)` by the engine):

1. **Length:** Keep each stage to **1 concise sentence** (10–22 words), optionally with a bold prefix (`\textbf{Step 2 — CF Definition:}`, `\textbf{Next — Independence:}`, `\textbf{Result:}`).
2. **Tense & Pairing:**
   - **On a `\hl` (spotlight) stage:** State the rule or upcoming action in imperative/future tone (*"Focus on $\prod_{k=1}^n$. Since $Y_1,\dots,Y_n$ are independent, the product moves outside $\mathbf{E}[\cdot]$."*, *"Next: apply independence to factor the joint density."*).
   - **On the transform stage:** Confirm the completed result in past/present-result tone (*"Independence factors the joint PDF: $f_{X,Y}(x,y) = f_X(x)f_Y(y)$."*, *"Cubic term vanishes."*).
   - **On the final stage:** Summarize with `\textbf{Result:}` and connect to the next slide (*"... — ready for Taylor expansion!"*).
3. **Rule for `\morphauto` Intermediate Stages:** Repeat the **exact same text** in `*-hint` across all `\morphauto` sub-beats of a single click so the green script box does not flicker or change text mid-animation.
4. **Sidecar (`*-eq2`) Sync:** Show `*-eq2` *only* on the exact stages where an external identity, substitution rule, or Big-O check is needed (e.g., `y = z - x \implies z = x + y, dz = dy` in `s6m`, or `\ln(1+z) = z - z^2/2 + \cdots` in `s17m1`), and use `\hide` on all other stages.

---

## 6. Anti-Jitter & QA Checklist (Before Finalizing Any Action Equation Slide)

Before finishing a generated Action Equation slide, verify every item:

- [ ] **Stage Count Parity:** `*-eq`, `*-eq2` (if present), and `*-hint` have the exact same number of stages.
- [ ] **Vertical Axis Lock:** Every row in `aligned`/`gathered` starts with `\vphantom{...}` matching the tallest fraction/integral/exponent on the slide.
- [ ] **Constant Row Count:** Multi-row derivations keep the same number of rows (using `&\vphantom{...}` for empty rows) and the same `\\[Npt]` spacing on every stage.
- [ ] **No Accidental Key Collisions:** Two tokens in the same stage never share the same `\m{key}`; unrelated replacements always use a fresh key.
- [ ] **Pre-Widened Expansions & Held Shrinks:** Large width changes use `\phantom` + `\mathclap`/`\mathrlap` + `\morphauto`.
- [ ] **Arc Over Obstacles:** Tokens gliding across other terms (distribution, factoring, reordering) are wrapped in `\arc{...}`.
- [ ] **Stable `\morphauto` Hints:** `*-hint` text is duplicated verbatim across `\morphauto` sub-stages.
- [ ] **Zero-Jump Final Box:** Final boxed results use `\fcolorbox{transparent}{transparent}{$\displaystyle ...$}` → `\morphauto` → `\boxed{...}` with `\mathrel` / `\mathbin` around operators.
- [ ] **KaTeX-Only Macros:** No unsupported TeXLive macros; only standard KaTeX + TeXPres morph macros (`\morphstep`, `\morphauto`, `\m`, `\hl`, `\arc`, `\bbox`, `\hide`).
