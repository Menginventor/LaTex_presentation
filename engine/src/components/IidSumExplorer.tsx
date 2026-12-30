import React, { useId, useMemo, useState } from 'react';
import katex from 'katex';

interface IidSumExplorerProps {
  scale: number;
}

export type SumMode = 'raw' | 'centered' | 'standardized';
export type DistKind = 'uniform' | 'blocks' | 'exp' | 'normal';

export interface DistSpec {
  id: DistKind;
  label: string;
  mu: number;
  sigma: number;
}

export const DIST_SPECS: Record<DistKind, DistSpec> = {
  uniform: { id: 'uniform', label: 'Uniform', mu: 1.5, sigma: 0.6 },
  blocks: { id: 'blocks', label: 'Two Blocks', mu: 1.5, sigma: 1.0 },
  exp: { id: 'exp', label: 'Exp', mu: 1.0, sigma: 1.0 },
  normal: { id: 'normal', label: 'Normal', mu: 1.5, sigma: 0.8 },
};

function renderKatexInline(latex: string): string {
  try {
    return katex.renderToString(latex, { displayMode: false, throwOnError: false });
  } catch {
    return latex;
  }
}

function logFact(n: number): number {
  let s = 0;
  for (let k = 2; k <= n; k++) s += Math.log(k);
  return s;
}

/** Exact Irwin-Hall PDF for sum of n i.i.d. Uniform[0, 1] */
function irwinHallPdf(n: number, u: number): number {
  if (u < 0 || u > n) return 0;
  if (n === 1) return 1;
  if (n <= 12) {
    let sum = 0;
    let binom = 1;
    const fact = Math.exp(logFact(n - 1));
    const maxK = Math.floor(u);
    for (let k = 0; k <= maxK; k++) {
      if (k > 0) binom = (binom * (n - k + 1)) / k;
      const sign = k % 2 === 0 ? 1 : -1;
      sum += sign * binom * Math.pow(u - k, n - 1);
    }
    return Math.max(0, sum / fact);
  }
  const mean = n / 2;
  const sd = Math.sqrt(n / 12);
  const z = (u - mean) / sd;
  return Math.exp(-0.5 * z * z) / (sd * Math.sqrt(2 * Math.PI));
}

/**
 * Exact PDF of sum of n i.i.d. standardized variables U_i (mean 0, var 1):
 * W_n = U_1 + ... + U_n  (has mean 0, variance n).
 */
export function evalStandardizedUnitSumPdf(dist: DistKind, n: number, w: number): number {
  if (dist === 'exp') {
    // U_i = Exp(1) - 1 => sum W_n = Gamma(n, 1) - n
    const s = w + n;
    if (s <= 0) return n === 1 && s === 0 ? 1 : 0;
    return Math.exp((n - 1) * Math.log(s) - s - logFact(n - 1));
  }
  if (dist === 'uniform') {
    // U_i = sqrt(12)*(V_i - 0.5), V_i ~ Unif[0,1]
    const scale = Math.sqrt(12);
    const vSum = w / scale + 0.5 * n;
    return irwinHallPdf(n, vSum) / scale;
  }
  if (dist === 'blocks') {
    // Base B_i on [-2,-1] U [1,2] has mean 0, var = 7/3.
    // B_i = (V_i - 2) + 3*Bern(0.5) => sum = (IH_n - 2n) + 3*Bin(n, 0.5)
    const sigma0 = Math.sqrt(7 / 3);
    const bSum = w * sigma0;
    if (n <= 12) {
      let total = 0;
      let binom = 1;
      const pow2 = Math.pow(2, -n);
      for (let k = 0; k <= n; k++) {
        if (k > 0) binom = (binom * (n - k + 1)) / k;
        const ih = irwinHallPdf(n, bSum + 2 * n - 3 * k);
        if (ih > 0) total += binom * pow2 * ih;
      }
      return total * sigma0;
    }
    const sd = Math.sqrt(n);
    const z = w / sd;
    return Math.exp(-0.5 * z * z) / (sd * Math.sqrt(2 * Math.PI));
  }
  // Normal(0, 1)
  const sd = Math.sqrt(n);
  const z = w / sd;
  return Math.exp(-0.5 * z * z) / (sd * Math.sqrt(2 * Math.PI));
}

/** PDF of transformed sum for custom (mu, sigma) */
export function evalTransformedSumPdf(
  dist: DistKind,
  mode: SumMode,
  n: number,
  x: number,
  customMu?: number,
  customSigma?: number
): number {
  const mu = customMu ?? DIST_SPECS[dist].mu;
  const sigma = customSigma ?? DIST_SPECS[dist].sigma;
  if (mode === 'raw') {
    // S_n = n*mu + sigma * W_n
    return evalStandardizedUnitSumPdf(dist, n, (x - n * mu) / sigma) / sigma;
  }
  if (mode === 'centered') {
    // S_n - n*mu = sigma * W_n
    return evalStandardizedUnitSumPdf(dist, n, x / sigma) / sigma;
  }
  // Standardized: Z_n = W_n / sqrt(n)
  const s = Math.sqrt(n);
  return evalStandardizedUnitSumPdf(dist, n, x * s) * s;
}

export const IidSumExplorer: React.FC<IidSumExplorerProps> = ({ scale }) => {
  const modeRadioName = useId();
  const [dist, setDist] = useState<DistKind>('blocks');
  const [mode, setMode] = useState<SumMode>('raw');
  const [nValue, setNValue] = useState<number>(1);
  const [mu, setMu] = useState<number>(1.5);
  const [sigma, setSigma] = useState<number>(1.0);

  const spec = DIST_SPECS[dist];
  const variance = sigma * sigma;
  const currentMean = mode === 'raw' ? nValue * mu : 0;
  const currentVar = mode === 'standardized' ? 1 : nValue * variance;

  const {
    curvePath,
    curveFill,
    gaussPath,
    pdfGridX,
    pdfGridY,
    meanLineX,
    meanPath,
    varPath,
    mvGridN,
    mvGridY,
    curNPos,
    curMeanY,
    curVarY,
  } = useMemo(() => {
    const W = 320;
    const H = 175;
    const padL = 34;
    const padR = 12;
    const padT = 14;
    const padB = 22;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    // Left chart: PDF — auto-scale x & y cleanly so curve never clips or flattens
    const rawMin = Math.min(-4, Math.floor(20 * Math.min(0, mu) - 3 * Math.sqrt(20) * sigma));
    const rawMax = Math.max(20, Math.ceil(20 * Math.max(0, mu) + 3 * Math.sqrt(20) * sigma));
    const xMin = mode === 'raw' ? rawMin : mode === 'centered' ? -18 : -4.5;
    const xMax = mode === 'raw' ? rawMax : mode === 'centered' ? 18 : 4.5;

    const steps = 400;
    const samples: { x: number; y: number }[] = [];
    let rawPeak = mode === 'standardized' ? 0.42 : 0.35;
    for (let i = 0; i <= steps; i++) {
      const x = xMin + (i / steps) * (xMax - xMin);
      const y = evalTransformedSumPdf(dist, mode, nValue, x, mu, sigma);
      if (y > rawPeak) rawPeak = y;
      samples.push({ x, y });
    }
    const yMax = Math.ceil(rawPeak * 1.15 * 10) / 10;

    const mapX = (x: number) => padL + ((x - xMin) / (xMax - xMin)) * plotW;
    const mapY = (y: number) => padT + plotH - (y / yMax) * plotH;

    const pts: string[] = [];
    const gPts: string[] = [];
    for (const { x, y } of samples) {
      pts.push(`${mapX(x).toFixed(1)},${mapY(y).toFixed(1)}`);
      if (mode === 'standardized') {
        const gy = Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
        gPts.push(`${mapX(x).toFixed(1)},${mapY(gy).toFixed(1)}`);
      }
    }

    const baseY = mapY(0).toFixed(1);
    const xTicks =
      mode === 'raw'
        ? [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(xMin + f * (xMax - xMin)))
        : mode === 'centered'
        ? [-15, -10, -5, 0, 5, 10, 15]
        : [-4, -2, 0, 2, 4];

    const yStep = yMax > 1.2 ? 0.5 : yMax > 0.7 ? 0.25 : 0.2;
    const yTicks: number[] = [];
    for (let v = 0; v <= yMax + 1e-6; v += yStep) {
      yTicks.push(Number(v.toFixed(2)));
    }

    // Right chart: Mean & Variance vs n (n = 1..20)
    const maxN = 20;
    const minMeanVal = mode === 'raw' && mu < 0 ? maxN * mu : 0;
    const maxMeanVal = mode === 'raw' && mu > 0 ? maxN * mu : 0;
    const maxVarVal = mode === 'standardized' ? 1.5 : maxN * variance;
    const mvMinY = minMeanVal < 0 ? Math.floor((minMeanVal * 1.12) / 5) * 5 : 0;
    const mvMaxY = Math.max(2, Math.ceil((Math.max(maxMeanVal, maxVarVal) * 1.12) / 5) * 5);

    const mapN = (k: number) => padL + ((k - 1) / (maxN - 1)) * plotW;
    const mapMvY = (v: number) => padT + plotH - ((v - mvMinY) / (mvMaxY - mvMinY)) * plotH;

    const mPts: string[] = [];
    const vPts: string[] = [];
    for (let k = 1; k <= maxN; k++) {
      const mk = mode === 'raw' ? k * mu : 0;
      const vk = mode === 'standardized' ? 1 : k * variance;
      mPts.push(`${mapN(k).toFixed(1)},${mapMvY(mk).toFixed(1)}`);
      vPts.push(`${mapN(k).toFixed(1)},${mapMvY(vk).toFixed(1)}`);
    }

    const mvYTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(mvMinY + f * (mvMaxY - mvMinY)));
    if (!mvYTicks.includes(0) && mvMinY < 0 && mvMaxY > 0) mvYTicks.push(0);

    return {
      curvePath: `M ${pts.join(' L ')}`,
      curveFill: `M ${mapX(xMin).toFixed(1)},${baseY} L ${pts.join(' L ')} L ${mapX(xMax).toFixed(1)},${baseY} Z`,
      gaussPath: gPts.length > 0 ? `M ${gPts.join(' L ')}` : '',
      pdfGridX: xTicks.map((v) => ({ v, pos: mapX(v) })),
      pdfGridY: yTicks.map((v) => ({ v, pos: mapY(v) })),
      meanLineX: currentMean >= xMin && currentMean <= xMax ? mapX(currentMean) : null,
      meanPath: `M ${mPts.join(' L ')}`,
      varPath: `M ${vPts.join(' L ')}`,
      mvGridN: [1, 5, 10, 15, 20].map((v) => ({ v, pos: mapN(v) })),
      mvGridY: [...new Set(mvYTicks)].sort((a, b) => a - b).map((v) => ({ v, pos: mapMvY(v) })),
      curNPos: mapN(nValue),
      curMeanY: mapMvY(currentMean),
      curVarY: mapMvY(currentVar),
    };
  }, [dist, mode, nValue, mu, sigma, variance, currentMean, currentVar]);

  const stopAll = (e: React.SyntheticEvent) => e.stopPropagation();
  const fontScale = Math.max(0.18, scale);

  const formulaLatex =
    mode === 'raw'
      ? 'S_n = \\sum_{i=1}^{n} X_i'
      : mode === 'centered'
      ? 'S_n - n\\mu'
      : 'Z_n = \\frac{S_n - n\\mu}{\\sigma\\sqrt{n}}';

  const takeaway =
    mode === 'raw'
      ? 'Raw sum drifts by nμ and spreads with Var = nσ² — try dragging μ and σ sliders to see how fast it runs away!'
      : mode === 'centered'
      ? 'Centering locks Mean = 0 for any μ, but Var = nσ² still grows linearly with n and σ²!'
      : 'Centering (−nμ) and rescaling (÷ σ√n) locks Mean = 0 and Var = 1 for ANY μ and σ, converging to N(0, 1)!';

  return (
    <div
      className="cf-widget"
      onClick={stopAll}
      onMouseDown={stopAll}
      style={{ fontSize: `${13 * fontScale}px` }}
    >
      {/* Mode Radio Bar */}
      <div className="cf-radio-bar" role="radiogroup" aria-label="Normalization Mode">
        {(
          [
            { id: 'raw', label: '1. Raw Sum: Sₙ' },
            { id: 'centered', label: '2. Centered: Sₙ − nμ' },
            { id: 'standardized', label: '3. Standardized: (Sₙ − nμ)/(σ√n)' },
          ] as { id: SumMode; label: string }[]
        ).map((m) => {
          const checked = mode === m.id;
          return (
            <label
              key={m.id}
              className={`cf-radio-pill ${checked ? 'active' : ''}`}
              style={{
                padding: `${4 * fontScale}px ${10 * fontScale}px`,
                fontSize: `${12 * fontScale}px`,
              }}
            >
              <input
                type="radio"
                name={modeRadioName}
                checked={checked}
                onChange={() => setMode(m.id)}
              />
              <span className="cf-radio-dot" />
              <span>{m.label}</span>
            </label>
          );
        })}
      </div>

      {/* Distribution selector + n, mu, sigma sliders */}
      <div
        className="cf-clt-controls"
        style={{
          padding: `${4.5 * fontScale}px ${10 * fontScale}px`,
          fontSize: `${11 * fontScale}px`,
          flexWrap: 'wrap',
        }}
      >
        <div className="cf-base-group">
          <span className="cf-ctrl-label">Xᵢ:</span>
          {(['uniform', 'blocks', 'exp', 'normal'] as DistKind[]).map((d) => (
            <button
              key={d}
              type="button"
              className={`cf-mini-btn ${dist === d ? 'active' : ''}`}
              style={{
                padding: `${2 * fontScale}px ${6.5 * fontScale}px`,
                fontSize: `${10.5 * fontScale}px`,
              }}
              onClick={() => setDist(d)}
            >
              {DIST_SPECS[d].label}
            </button>
          ))}
        </div>

        <div className="cf-slider-group">
          <span className="cf-ctrl-label">
            n=<strong>{nValue}</strong>
          </span>
          <input
            type="range"
            min={1}
            max={20}
            step={1}
            value={nValue}
            style={{ width: `${72 * fontScale}px` }}
            onChange={(e) => setNValue(Number(e.target.value))}
          />
        </div>

        <div className="cf-slider-group">
          <span className="cf-ctrl-label">
            μ=<strong>{mu.toFixed(1)}</strong>
          </span>
          <input
            type="range"
            min={-1.5}
            max={2.5}
            step={0.1}
            value={mu}
            style={{ width: `${72 * fontScale}px` }}
            onChange={(e) => setMu(Number(e.target.value))}
          />
        </div>

        <div className="cf-slider-group">
          <span className="cf-ctrl-label">
            σ²=<strong>{variance.toFixed(2)}</strong>
          </span>
          <input
            type="range"
            min={0.4}
            max={1.8}
            step={0.1}
            value={sigma}
            style={{ width: `${72 * fontScale}px` }}
            onChange={(e) => setSigma(Number(e.target.value))}
          />
        </div>
      </div>

      {/* Dual Charts: Left = PDF, Right = Mean & Variance vs n */}
      <div className="cf-charts-grid">
        {/* Left: PDF */}
        <div className="cf-chart-card">
          <div className="cf-chart-title" style={{ fontSize: `${11.5 * fontScale}px` }}>
            <span>
              PDF: {spec.label} (μ={mu.toFixed(1)}, σ²={variance.toFixed(2)})
            </span>
            <span
              className="cf-inline-eq"
              dangerouslySetInnerHTML={{ __html: renderKatexInline(formulaLatex) }}
            />
          </div>
          <svg viewBox="0 0 320 175" className="cf-svg" preserveAspectRatio="xMidYMid meet">
            {pdfGridX.map((g, i) => (
              <g key={`gx-${i}`}>
                <line
                  x1={g.pos}
                  y1="14"
                  x2={g.pos}
                  y2="153"
                  stroke={g.v === 0 ? '#94a3b8' : '#e2e8f0'}
                  strokeWidth={g.v === 0 ? 1.1 : 0.9}
                  strokeDasharray={g.v === 0 ? '3 3' : undefined}
                />
                <text x={g.pos} y="166" fill="#64748b" fontSize="8.5" textAnchor="middle">
                  {g.v}
                </text>
              </g>
            ))}
            {pdfGridY.map((g, i) => (
              <g key={`gy-${i}`}>
                <line
                  x1="34"
                  y1={g.pos}
                  x2="308"
                  y2={g.pos}
                  stroke={g.v === 0 ? '#64748b' : '#e2e8f0'}
                  strokeWidth={g.v === 0 ? 1.2 : 0.9}
                />
                <text x="29" y={g.pos + 3} fill="#64748b" fontSize="8.5" textAnchor="end">
                  {g.v}
                </text>
              </g>
            ))}
            {meanLineX !== null && (
              <line
                x1={meanLineX}
                y1="14"
                x2={meanLineX}
                y2="153"
                stroke="#d97706"
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />
            )}
            {mode === 'standardized' && gaussPath && (
              <path
                d={gaussPath}
                fill="none"
                stroke="#059669"
                strokeWidth="2"
                strokeDasharray="5 4"
              />
            )}
            <path d={curveFill} fill="rgba(37, 99, 235, 0.14)" />
            <path d={curvePath} fill="none" stroke="#2563eb" strokeWidth="2.3" strokeLinejoin="round" />

            <g fontSize="8.5" fill="#334155">
              <line x1="38" y1="22" x2="52" y2="22" stroke="#2563eb" strokeWidth="2.3" />
              <text x="56" y="25">PDF (n={nValue})</text>
              {mode === 'standardized' && (
                <>
                  <line x1="124" y1="22" x2="138" y2="22" stroke="#059669" strokeWidth="2" strokeDasharray="5 3" />
                  <text x="142" y="25">N(0,1)</text>
                </>
              )}
            </g>
          </svg>
        </div>

        {/* Right: Mean & Variance vs n */}
        <div className="cf-chart-card">
          <div className="cf-chart-title" style={{ fontSize: `${11.5 * fontScale}px` }}>
            <span>Mean &amp; Variance vs n</span>
            <span style={{ color: '#475569', fontWeight: 600 }}>
              μₙ={currentMean.toFixed(1)}, σₙ²={currentVar.toFixed(2)}
            </span>
          </div>
          <svg viewBox="0 0 320 175" className="cf-svg" preserveAspectRatio="xMidYMid meet">
            {mvGridN.map((g) => (
              <g key={`gn-${g.v}`}>
                <line x1={g.pos} y1="14" x2={g.pos} y2="153" stroke="#e2e8f0" strokeWidth="0.9" />
                <text x={g.pos} y="166" fill="#64748b" fontSize="8.5" textAnchor="middle">
                  {g.v}
                </text>
              </g>
            ))}
            {mvGridY.map((g, idx) => (
              <g key={`gmv-${idx}`}>
                <line
                  x1="34"
                  y1={g.pos}
                  x2="308"
                  y2={g.pos}
                  stroke={g.v === 0 ? '#64748b' : '#e2e8f0'}
                  strokeWidth={g.v === 0 ? 1.2 : 0.9}
                />
                <text x="29" y={g.pos + 3} fill="#64748b" fontSize="8.5" textAnchor="end">
                  {g.v}
                </text>
              </g>
            ))}
            <text x="305" y="166" fill="#64748b" fontSize="9" fontStyle="italic" textAnchor="end">
              n
            </text>

            {/* Current n vertical cursor */}
            <line
              x1={curNPos}
              y1="14"
              x2={curNPos}
              y2="153"
              stroke="#94a3b8"
              strokeWidth="1.2"
              strokeDasharray="3 3"
            />

            {/* Mean curve (amber) */}
            <path d={meanPath} fill="none" stroke="#d97706" strokeWidth="2.3" />
            {/* Variance curve (rose) */}
            <path d={varPath} fill="none" stroke="#e11d48" strokeWidth="2.3" />

            {/* Active n dots */}
            <circle cx={curNPos} cy={curMeanY} r="4" fill="#d97706" stroke="#ffffff" strokeWidth="1.5" />
            <circle cx={curNPos} cy={curVarY} r="4" fill="#e11d48" stroke="#ffffff" strokeWidth="1.5" />

            {/* Legend */}
            <g fontSize="8.5" fill="#334155">
              <line x1="38" y1="22" x2="52" y2="22" stroke="#d97706" strokeWidth="2.3" />
              <text x="56" y="25">Mean</text>
              <line x1="94" y1="22" x2="108" y2="22" stroke="#e11d48" strokeWidth="2.3" />
              <text x="112" y="25">Variance (σ²)</text>
            </g>
          </svg>
        </div>
      </div>

      {/* Takeaway Footer */}
      <div
        className="cf-objective-bar"
        style={{
          padding: `${6 * fontScale}px ${12 * fontScale}px`,
          fontSize: `${12.5 * fontScale}px`,
          background: mode === 'standardized' ? '#ecfdf5' : '#fffbeb',
          borderColor: mode === 'standardized' ? '#a7f3d0' : '#fde68a',
          color: mode === 'standardized' ? '#065f46' : '#92400e',
        }}
      >
        <strong>Key Observation:</strong> {takeaway}
      </div>
    </div>
  );
};
