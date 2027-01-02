import React, { useId, useMemo, useState } from 'react';
import katex from 'katex';

interface CharacteristicFunctionExplorerProps {
  scale: number;
}

type StageId = 1 | 2 | 3 | 4 | 5;
type BaseDist = 'uniform' | 'blocks' | 'exponential';

interface Complex {
  re: number;
  im: number;
}

function sinc(x: number): number {
  return Math.abs(x) < 1e-8 ? 1 : Math.sin(x) / x;
}

function complexPow(z: Complex, n: number): Complex {
  const r = Math.hypot(z.re, z.im);
  const theta = Math.atan2(z.im, z.re);
  const rn = Math.pow(r, n);
  return {
    re: rn * Math.cos(n * theta),
    im: rn * Math.sin(n * theta),
  };
}

/** Standardized CF (mean 0, variance 1) for Stage 5 CLT demonstration */
function evalStandardizedCF(base: BaseDist, u: number): Complex {
  if (base === 'uniform') {
    const a = Math.sqrt(3);
    return { re: sinc(a * u), im: 0 };
  }
  if (base === 'blocks') {
    // Two blocks on [-2,-1] U [1,2] have mean 0, var = 7/3
    const sigma = Math.sqrt(7 / 3);
    const s = u / sigma;
    return { re: Math.cos(1.5 * s) * sinc(0.5 * s), im: 0 };
  }
  // Exponential(1) shifted by -1: Y = X - 1 -> phi_Y(u) = e^{-iu} / (1 - iu)
  const denom = 1 + u * u;
  const invRe = 1 / denom;
  const invIm = u / denom;
  const expRe = Math.cos(-u);
  const expIm = Math.sin(-u);
  return {
    re: expRe * invRe - expIm * invIm,
    im: expRe * invIm + expIm * invRe,
  };
}

function evalStagePDF(stage: StageId, base: BaseDist, x: number): number {
  const effective: BaseDist | 'gaussian' =
    stage === 1
      ? 'uniform'
      : stage === 2
      ? 'blocks'
      : stage === 3
      ? 'exponential'
      : stage === 4
      ? 'gaussian'
      : base;

  if (effective === 'uniform') {
    const a = Math.sqrt(3);
    return Math.abs(x) <= a ? 1 / (2 * a) : 0;
  }
  if (effective === 'blocks') {
    return (x >= -2 && x <= -1) || (x >= 1 && x <= 2) ? 0.5 : 0;
  }
  if (effective === 'exponential') {
    return x >= 0 ? Math.exp(-x) : 0;
  }
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

function evalStageCF(stage: StageId, base: BaseDist, n: number, t: number): Complex {
  if (stage === 1) {
    const a = Math.sqrt(3);
    return { re: sinc(a * t), im: 0 };
  }
  if (stage === 2) {
    return { re: Math.cos(1.5 * t) * sinc(0.5 * t), im: 0 };
  }
  if (stage === 3) {
    // Exp(1): 1 / (1 - it) = 1/(1+t^2) + i*t/(1+t^2)
    const d = 1 + t * t;
    return { re: 1 / d, im: t / d };
  }
  if (stage === 4) {
    return { re: Math.exp(-0.5 * t * t), im: 0 };
  }
  // Stage 5: [phi_Y(t / sqrt(n))]^n
  const single = evalStandardizedCF(base, t / Math.sqrt(n));
  return complexPow(single, n);
}

interface StageMeta {
  id: StageId;
  shortLabel: string;
  pdfLabel: string;
  cfLabel: string;
  pdfLatex: string;
  cfLatex: string;
  objective: string;
  hasImag: boolean;
}

const STAGES: StageMeta[] = [
  {
    id: 1,
    shortLabel: '1. Uniform',
    pdfLabel: 'Uniform PDF',
    cfLabel: 'Sinc',
    pdfLatex: 'f_X(x) = \\tfrac{1}{2a}\\,\\mathbf{1}_{[-a,a]}(x)',
    cfLatex: '\\varphi(t) = \\frac{\\sin(at)}{at} = \\operatorname{sinc}(at)',
    objective: 'Understand the Fourier transform of a simple box PDF produces a sinc wave.',
    hasImag: false,
  },
  {
    id: 2,
    shortLabel: '2. Two Blocks',
    pdfLabel: 'Two Uniform Blocks',
    cfLabel: 'Oscillatory',
    pdfLatex: 'f_X(x) = \\tfrac{1}{2}\\,\\mathbf{1}_{[-2,-1]\\cup[1,2]}(x)',
    cfLatex: '\\varphi(t) = \\cos\\!\\left(\\tfrac{3}{2}t\\right)\\operatorname{sinc}\\!\\left(\\tfrac{t}{2}\\right)',
    objective: 'Understand symmetry (purely real CF) and interference / frequency structure.',
    hasImag: false,
  },
  {
    id: 3,
    shortLabel: '3. Exponential',
    pdfLabel: 'Exponential PDF',
    cfLabel: 'Complex Rational',
    pdfLatex: 'f_X(x) = e^{-x}\\,\\mathbf{1}_{[0,\\infty)}(x)',
    cfLatex: '\\varphi(t) = \\frac{1}{1 - it} = \\frac{1}{1+t^2} + i\\frac{t}{1+t^2}',
    objective: 'Understand asymmetry: a skewed PDF creates a non-zero imaginary part Im φ(t).',
    hasImag: true,
  },
  {
    id: 4,
    shortLabel: '4. Gaussian',
    pdfLabel: 'Gaussian N(0, 1)',
    cfLabel: 'Gaussian',
    pdfLatex: '\\phi(x) = \\frac{1}{\\sqrt{2\\pi}}\\,e^{-x^2/2}',
    cfLatex: '\\varphi(t) = e^{-t^2/2} \\;\\Rightarrow\\; \\ln\\varphi(t) = -\\tfrac{t^2}{2}',
    objective: 'Gaussian → Gaussian! Taking the logarithm turns it into a pure parabola ln φ(t) = −t²/2.',
    hasImag: false,
  },
  {
    id: 5,
    shortLabel: '5. CLT: φ(t/√n)ⁿ',
    pdfLabel: 'Base PDF (standardized)',
    cfLabel: 'CLT Convergence',
    pdfLatex: 'Z_n = \\frac{1}{\\sqrt{n}}\\sum_{k=1}^{n} Y_k',
    cfLatex: '\\varphi_{Z_n}(t) = \\left[\\varphi_Y\\!\\left(\\frac{t}{\\sqrt{n}}\\right)\\right]^n \\longrightarrow e^{-t^2/2}',
    objective: 'Demonstrate CLT: raise any standardized CF to the n-th power and watch it collapse onto the Gaussian.',
    hasImag: true,
  },
];

function renderKatexInline(latex: string): string {
  try {
    return katex.renderToString(latex, { displayMode: false, throwOnError: false });
  } catch {
    return latex;
  }
}

export const CharacteristicFunctionExplorer: React.FC<CharacteristicFunctionExplorerProps> = ({
  scale,
}) => {
  const radioName = useId();
  const [stage, setStage] = useState<StageId>(1);
  const [baseDist, setBaseDist] = useState<BaseDist>('uniform');
  const [nValue, setNValue] = useState<number>(4);
  const [meanShift, setMeanShift] = useState<number>(0);

  const meta = STAGES[stage - 1];

  const {
    pdfPath,
    pdfFillPath,
    cfRePath,
    cfImPath,
    gaussRefPath,
    pdfGridX,
    pdfGridY,
    cfGridT,
    cfGridY,
    cfZeroY,
  } = useMemo(() => {
    const W = 320;
    const H = 175;
    const padL = 32;
    const padR = 12;
    const padT = 14;
    const padB = 22;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    // Left plot: PDF x in [-4, 4]
    const xMin = -4;
    const xMax = 4;
    const isExp = stage === 3 || (stage === 5 && baseDist === 'exponential');
    const yPdfMax = isExp ? 1.15 : 0.65;
    const mapX = (x: number) => padL + ((x - xMin) / (xMax - xMin)) * plotW;
    const mapPdfY = (y: number) => padT + plotH - (y / yPdfMax) * plotH;

    const pdfPts: string[] = [];
    const steps = 400;
    for (let i = 0; i <= steps; i++) {
      const x = xMin + (i / steps) * (xMax - xMin);
      const y = evalStagePDF(stage, baseDist, x - meanShift);
      pdfPts.push(`${mapX(x).toFixed(1)},${mapPdfY(y).toFixed(1)}`);
    }
    const baseY = mapPdfY(0).toFixed(1);
    const pdfLine = `M ${pdfPts.join(' L ')}`;
    const pdfFill = `M ${mapX(xMin).toFixed(1)},${baseY} L ${pdfPts.join(' L ')} L ${mapX(xMax).toFixed(1)},${baseY} Z`;

    const pdfGridX = [-3, -2, -1, 0, 1, 2, 3].map((v) => ({
      v,
      pos: mapX(v),
    }));
    const pdfYTicks = isExp ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.2, 0.4, 0.6];
    const pdfGridY = pdfYTicks.map((v) => ({
      v,
      pos: mapPdfY(v),
    }));

    // Right plot: CF t in [-8, 8], y in [-1.1, 1.15] (|phi(t)| <= 1 always, never clamped!)
    const tMin = -8;
    const tMax = 8;
    const yCfMin = -1.1;
    const yCfMax = 1.15;
    const mapT = (t: number) => padL + ((t - tMin) / (tMax - tMin)) * plotW;
    const mapCfY = (y: number) => padT + plotH - ((y - yCfMin) / (yCfMax - yCfMin)) * plotH;

    const rePts: string[] = [];
    const imPts: string[] = [];
    const gPts: string[] = [];

    for (let i = 0; i <= steps; i++) {
      const t = tMin + (i / steps) * (tMax - tMin);
      const baseVal = evalStageCF(stage, baseDist, nValue, t);
      const cosM = Math.cos(meanShift * t);
      const sinM = Math.sin(meanShift * t);
      const val: Complex = {
        re: baseVal.re * cosM - baseVal.im * sinM,
        im: baseVal.re * sinM + baseVal.im * cosM,
      };
      rePts.push(`${mapT(t).toFixed(1)},${mapCfY(val.re).toFixed(1)}`);
      imPts.push(`${mapT(t).toFixed(1)},${mapCfY(val.im).toFixed(1)}`);
      const g = Math.exp(-0.5 * t * t);
      gPts.push(`${mapT(t).toFixed(1)},${mapCfY(g).toFixed(1)}`);
    }

    const cfGridT = [-6, -4, -2, 0, 2, 4, 6].map((v) => ({
      v,
      pos: mapT(v),
    }));
    const cfGridY = [-1, -0.5, 0, 0.5, 1].map((v) => ({
      v,
      pos: mapCfY(v),
    }));

    return {
      pdfPath: pdfLine,
      pdfFillPath: pdfFill,
      cfRePath: `M ${rePts.join(' L ')}`,
      cfImPath: `M ${imPts.join(' L ')}`,
      gaussRefPath: `M ${gPts.join(' L ')}`,
      pdfGridX,
      pdfGridY,
      cfGridT,
      cfGridY,
      cfZeroY: mapCfY(0),
    };
  }, [stage, baseDist, nValue, meanShift]);

  const stopAll = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const hasMeanShift = Math.abs(meanShift) > 1e-6;
  const showImag = stage === 3 || (stage === 5 && baseDist === 'exponential') || hasMeanShift;
  const fontScale = Math.max(0.18, scale);
  const effectiveCfLatex = hasMeanShift ? `e^{i\\mu t}\\,${meta.cfLatex.replace(/^\\varphi(_\{Z_n\})?\(t\)\s*=\s*/, '')}` : meta.cfLatex;

  return (
    <div
      className="cf-widget"
      onClick={stopAll}
      onMouseDown={stopAll}
      style={{ fontSize: `${13 * fontScale}px` }}
    >
      {/* Radio Stage Switch Bar */}
      <div className="cf-radio-bar" role="radiogroup" aria-label="Characteristic Function Stages">
        {STAGES.map((s) => {
          const checked = stage === s.id;
          return (
            <label
              key={s.id}
              className={`cf-radio-pill ${checked ? 'active' : ''}`}
              style={{
                padding: `${5 * fontScale}px ${10 * fontScale}px`,
                fontSize: `${12.5 * fontScale}px`,
              }}
            >
              <input
                type="radio"
                name={radioName}
                checked={checked}
                onChange={() => setStage(s.id)}
              />
              <span className="cf-radio-dot" />
              <span>{s.shortLabel}</span>
            </label>
          );
        })}
      </div>

      {/* Interactive Controls Bar: Mean shift slider + Stage 5 CLT controls */}
      <div
        className="cf-clt-controls"
        style={{
          padding: `${5 * fontScale}px ${10 * fontScale}px`,
          fontSize: `${12 * fontScale}px`,
        }}
      >
        <div className="cf-slider-group">
          <span className="cf-ctrl-label">
            Mean μ = <strong>{meanShift >= 0 ? `+${meanShift.toFixed(1)}` : meanShift.toFixed(1)}</strong>
          </span>
          <input
            type="range"
            min={-2.5}
            max={2.5}
            step={0.1}
            value={meanShift}
            onChange={(e) => setMeanShift(Number(e.target.value))}
          />
          {hasMeanShift && (
            <button
              type="button"
              className="cf-mini-btn"
              style={{
                padding: `${2 * fontScale}px ${6 * fontScale}px`,
                fontSize: `${11 * fontScale}px`,
              }}
              onClick={() => setMeanShift(0)}
            >
              Reset
            </button>
          )}
        </div>

        {stage === 5 && (
          <>
            <div className="cf-base-group">
              <span className="cf-ctrl-label">Base PDF:</span>
              {(['uniform', 'blocks', 'exponential'] as BaseDist[]).map((b) => (
                <button
                  key={b}
                  type="button"
                  className={`cf-mini-btn ${baseDist === b ? 'active' : ''}`}
                  style={{
                    padding: `${2.5 * fontScale}px ${8 * fontScale}px`,
                    fontSize: `${11.5 * fontScale}px`,
                  }}
                  onClick={() => setBaseDist(b)}
                >
                  {b === 'uniform' ? 'Uniform' : b === 'blocks' ? 'Two Blocks' : 'Exponential'}
                </button>
              ))}
            </div>

            <div className="cf-slider-group">
              <span className="cf-ctrl-label">
                n = <strong>{nValue}</strong>
              </span>
              <input
                type="range"
                min={1}
                max={40}
                step={1}
                value={nValue}
                onChange={(e) => setNValue(Number(e.target.value))}
              />
            </div>
          </>
        )}
      </div>

      {/* Dual Interactive Graphs */}
      <div className="cf-charts-grid">
        {/* Left: PDF */}
        <div className="cf-chart-card">
          <div className="cf-chart-title" style={{ fontSize: `${12.5 * fontScale}px` }}>
            <span>PDF: {meta.pdfLabel}</span>
            <span
              className="cf-inline-eq"
              dangerouslySetInnerHTML={{ __html: renderKatexInline(meta.pdfLatex) }}
            />
          </div>
          <svg viewBox="0 0 320 175" className="cf-svg" preserveAspectRatio="xMidYMid meet">
            {/* Vertical grid lines */}
            {pdfGridX.map((g) => (
              <line
                key={`gx-${g.v}`}
                x1={g.pos}
                y1="14"
                x2={g.pos}
                y2="153"
                stroke={g.v === 0 ? '#94a3b8' : '#e2e8f0'}
                strokeWidth={g.v === 0 ? 1.1 : 0.9}
                strokeDasharray={g.v === 0 ? '3 3' : undefined}
              />
            ))}
            {/* Horizontal grid lines */}
            {pdfGridY.map((g) => (
              <g key={`gy-${g.v}`}>
                <line
                  x1="32"
                  y1={g.pos}
                  x2="308"
                  y2={g.pos}
                  stroke={g.v === 0 ? '#64748b' : '#e2e8f0'}
                  strokeWidth={g.v === 0 ? 1.2 : 0.9}
                />
                <text x="27" y={g.pos + 3} fill="#64748b" fontSize="8.5" textAnchor="end">
                  {g.v}
                </text>
              </g>
            ))}
            {/* X ticks */}
            <g fill="#64748b" fontSize="9" textAnchor="middle">
              {pdfGridX
                .filter((g) => g.v % 2 === 0 || g.v === -3 || g.v === 3)
                .map((g) => (
                  <text key={`tx-${g.v}`} x={g.pos} y="166">
                    {g.v}
                  </text>
                ))}
              <text x="305" y="166" fontStyle="italic">x</text>
            </g>
            {/* PDF curve */}
            <path d={pdfFillPath} fill="rgba(37, 99, 235, 0.14)" />
            <path d={pdfPath} fill="none" stroke="#2563eb" strokeWidth="2.3" strokeLinejoin="round" />
          </svg>
        </div>

        {/* Right: Characteristic Function */}
        <div className="cf-chart-card">
          <div className="cf-chart-title" style={{ fontSize: `${12.5 * fontScale}px` }}>
            <span>CF: {meta.cfLabel}</span>
            <span
              className="cf-inline-eq"
              dangerouslySetInnerHTML={{
                __html: renderKatexInline(
                  hasMeanShift ? `\\varphi(t) = ${effectiveCfLatex}` : meta.cfLatex
                ),
              }}
            />
          </div>
          <svg viewBox="0 0 320 175" className="cf-svg" preserveAspectRatio="xMidYMid meet">
            {/* Vertical grid lines */}
            {cfGridT.map((g) => (
              <line
                key={`gt-${g.v}`}
                x1={g.pos}
                y1="14"
                x2={g.pos}
                y2="153"
                stroke={g.v === 0 ? '#94a3b8' : '#e2e8f0'}
                strokeWidth={g.v === 0 ? 1.1 : 0.9}
                strokeDasharray={g.v === 0 ? '3 3' : undefined}
              />
            ))}
            {/* Horizontal grid lines */}
            {cfGridY.map((g) => (
              <g key={`gcy-${g.v}`}>
                <line
                  x1="32"
                  y1={g.pos}
                  x2="308"
                  y2={g.pos}
                  stroke={g.v === 0 ? '#64748b' : '#e2e8f0'}
                  strokeWidth={g.v === 0 ? 1.2 : 0.9}
                />
                <text x="27" y={g.pos + 3} fill="#64748b" fontSize="8.5" textAnchor="end">
                  {g.v}
                </text>
              </g>
            ))}
            {/* T ticks */}
            <g fill="#64748b" fontSize="9" textAnchor="middle">
              {cfGridT
                .filter((g) => g.v % 2 === 0)
                .map((g) => (
                  <text key={`tt-${g.v}`} x={g.pos} y="166">
                    {g.v}
                  </text>
                ))}
              <text x="305" y="166" fontStyle="italic">t</text>
            </g>

            {/* Zero axis highlight */}
            <line x1="32" y1={cfZeroY} x2="308" y2={cfZeroY} stroke="#64748b" strokeWidth="1.2" />

            {/* Stage 5 target Gaussian reference */}
            {stage === 5 && (
              <path
                d={gaussRefPath}
                fill="none"
                stroke="#059669"
                strokeWidth="2"
                strokeDasharray="5 4"
              />
            )}

            {/* Imaginary part (Stages 3 & 5 Exponential) */}
            {showImag && (
              <path d={cfImPath} fill="none" stroke="#e11d48" strokeWidth="2" strokeDasharray="4 2" />
            )}

            {/* Real part */}
            <path d={cfRePath} fill="none" stroke="#2563eb" strokeWidth="2.3" />

            {/* Compact legend */}
            <g fontSize="9" fill="#334155">
              <line x1="36" y1="22" x2="50" y2="22" stroke="#2563eb" strokeWidth="2.3" />
              <text x="54" y="25">Re φ(t)</text>
              {showImag && (
                <>
                  <line x1="100" y1="22" x2="114" y2="22" stroke="#e11d48" strokeWidth="2" strokeDasharray="4 2" />
                  <text x="118" y="25">Im φ(t)</text>
                </>
              )}
              {stage === 5 && (
                <>
                  <line x1="212" y1="22" x2="226" y2="22" stroke="#059669" strokeWidth="2" strokeDasharray="5 3" />
                  <text x="230" y="25">e^(-t²/2)</text>
                </>
              )}
            </g>
          </svg>
        </div>
      </div>

      {/* Teaching Objective Footer */}
      <div
        className="cf-objective-bar"
        style={{
          padding: `${7 * fontScale}px ${12 * fontScale}px`,
          fontSize: `${13.5 * fontScale}px`,
        }}
      >
        <strong>Teaching Objective:</strong> {meta.objective}
      </div>
    </div>
  );
};
