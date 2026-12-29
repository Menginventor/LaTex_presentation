# LaTeX Presentation Studio

A PowerPoint-style presentation editor and player powered by custom `.tex` slide files and KaTeX, split cleanly into two parts:

- **`engine/`** — The web studio, `.tex` parser/serializer, PowerPoint-style drag/resize canvas, animation queue engine, and fullscreen presenter mode.
- **`content/`** — Your presentation deck (`content/presentation.tex`) and image assets (`content/assets/`).

Runs locally with direct disk saving **and** builds into a pure static web bundle ready for **GitHub Pages**.

## Quick Start (Local Web Server)

```bash
cd engine
npm install
npm run dev
```

Open the local URL shown in the terminal (default: `http://localhost:5173`).

- **Visual Editing**: Drag and resize Text, Equation, and Image elements on the 16:9 canvas.
- **Bidirectional `.tex` Sync**: Switch between **Visual**, **Split**, and **`.tex`** views at any time.
- **Animation Queue**: Select any element and click **+ Fade In** or **+ Fade Out**, reorder steps, choose `On Click`, `With Prev`, or `After Prev`, and test the queue right inside the editor.
- **Save to Disk**: Press `Ctrl+S` (or click **Save**) to write directly back to `content/presentation.tex`. Uploading an image saves it into `content/assets/`.
- **Present**: Click **Present** to enter fullscreen presentation mode (`Space` / `Right Arrow` / click to advance animations and slides, `Left Arrow` to step back, `Esc` to exit).

## Content Format (`content/presentation.tex`)

```latex
\title{My Presentation}
\theme{dark}

\begin{slide}[id=s1, title={Intro}, bg=#0f172a]
  \text[id=el1, x=8, y=20, w=84, h=16, size=44, bold=true, align=center, color=#f8fafc]{
    Hello \LaTeX with inline $E = mc^2$
  }
  \eq[id=el2, x=18, y=52, w=64, h=20, size=34, color=#38bdf8]{
    i\hbar \frac{\partial}{\partial t}\Psi(\mathbf{r}, t) = \hat{H}\Psi(\mathbf{r}, t)
  }
  \img[id=el3, x=10, y=25, w=40, h=45]{assets/wave-diagram.svg}

  \begin{animations}
    \anim[id=a1, target=el2, effect=fade-in, trigger=on-click, duration=500]
    \anim[id=a2, target=el2, effect=fade-out, trigger=on-click, duration=450]
  \end{animations}
\end{slide}
```

## Deploying to GitHub Pages (Static Web)

1. Build locally to test the static output:
   ```bash
   cd engine
   npm run build
   npm run preview
   ```
   The build automatically copies `content/` into `engine/dist/content/` with relative paths (`base: './'`).
2. Or push to `main` on GitHub and enable **Settings → Pages → Source: GitHub Actions** — the included `.github/workflows/deploy.yml` builds and publishes `engine/dist` automatically.
