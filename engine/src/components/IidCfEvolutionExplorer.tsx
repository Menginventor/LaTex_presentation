import React, { useId, useMemo, useState } from 'react';
import katex from 'katex';
import {
  DIST_SPECS,
  evalTransformedSumPdf,
  type DistKind,
  type SumMode,
} from './IidSumExplorer';

interface IidCfEvolutionExplorerProps {
  scale: number;
}

interface Complex {
  re: number;
  im: number;
}

function sinc(x: number): number {
  return Math.abs(x) < 1e-8 ? 1 : Math.sin(x) / x;
}

function cMul(a: Complex, b: Complex): Complex {
  return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
}

function cPow(z: Complex, n: number): Complex {
  const r = Math.hypot(z.re, z.im);
  const theta = Math.atan2(z.im, z.re);
  const rn = Math.pow(r, n);
  return { re: rn * Math.cos(n * theta), im: rn * Math.sin(n * theta) };
}

/** Exact Characteristic Function of standardized variable U (mean = 0, variance = 1) */
function evalUnitStandardizedCF(dist: DistKind, u: number): Complex {
  if (dist === 'uniform') {
    // Uniform[-sqrt(3), sqrt(3)] has mean 0, var 1
    return { re: sinc(Math.sqrt(3) * u), im: 0 };
  }
  if (dist === 'blocks') {
    // [-2,-1] U [1,2] has mean 0, var = 7/3; divide by sqrt(7/3) for var = 1
    const s = u / Math.sqrt(7 / 3);
    return { re: Math.cos(1.5 * s) * sinc(0.5 * s), im: 0 };
  }
  if (dist === 'exp') {
    // Exp(1) - 1 has mean 0, var 1: e^{-iu} / (1 - iu)
    const d = 1 + u * u;
    return cMul({ re: Math.cos(-u), im: Math.sin(-u) }, { re: 1 / d, im: u / d });
  }
  // Normal(0, 1)
  return { re: Math.exp(-0.5 * u * u), im: 0 };
}

function evalSumCF(
  dist: DistKind,
  mode: SumMode,
  n: number,
  t: number,
  mu: number,
  sigma: number
): Complex {
  if (mode === 'raw') {
    // X = mu + sigma * U  =>  phi_X(t) = e^{i*mu*t} * phi_U(sigma * t)
    const single = cMul(
      { re: Math.cos(mu * t), im: Math.sin(mu * t) },
      evalUnitStandardizedCF(dist, sigma * t)
    );
    return cPow(single, n);
  }
  if (mode === 'centered') {
    // X - mu = sigma * U  =>  phi_{X-mu}(t) = phi_U(sigma * t)
    return cPow(evalUnitStandardizedCF(dist, sigma * t), n);
  }
  // Standardized: Z_n = (1/sqrt(n)) * sum U_k  =>  [phi_U(t / sqrt(n))]^n -> e^{-t^2/2}
  return cPow(evalUnitStandardizedCF(dist, t / Math.sqrt(n)), n);
}

function renderKatexInline(latex: string): string {
  try {
    return katex.renderToString(latex, { displayMode: false, throwOnError: false });
  } catch {
    return latex;
  }
}

export const IidCfEvolutionExplorer: React.FC<IidCfEvolutionExplorerProps> = ({ scale }) => {
  const modeRadioName = useId();
  const [dist, setDist] = useState<DistKind>('blocks');
  const [mode, setMode] = useState<SumMode>('raw');
  const [nValue, setNValue] = useState<number>(1);
  const [mu, setMu] = useState<number>(1.5);

  const spec = DIST_SPECS[dist];
  const sigma = 1.0;
  const showImag = (mode === 'raw' && Math.abs(mu) > 1e-6) || dist === 'exp';

  const {
    pdfPath,
    pdfFill,
    pdfGaussPath,
    pdfGridX,
    pdfGridY,
    cfRePath,
    cfImPath,
    cfAbsPath,
    cfGaussPath,
    cfGridT,
    cfGridY,
  } = useMemo(() => {
    const W = 320;
    const H = 175;
    const padL = 34;
    const padR = 12;
    const padT = 14;
    const padB = 22;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const steps = 400;

    // Left: PDF — auto-scale yMax to actual peak so curve never clips or flattens
    const rawMin = Math.min(-4, Math.floor(nValue * Math.min(0, mu) - 3.5 * Math.sqrt(nValue) * sigma));
    const rawMax = Math.max(12, Math.ceil(nValue * Math.max(0, mu) + 3.5 * Math.sqrt(nValue) * sigma));
    const xMin = mode === 'raw' ? rawMin : mode === 'centered' ? -24 : -4.5;
    const xMax = mode === 'raw' ? rawMax : mode === 'centered' ? 24 : 4.5;

    const pdfSamples: { x: number; y: number }[] = [];
    let rawPeak = mode === 'standardized' ? 0.42 : 0.4;
    for (let i = 0; i <= steps; i++) {
      const x = xMin + (i / steps) * (xMax - xMin);
      const y = evalTransformedSumPdf(dist, mode, nValue, x, mu, sigma);
      if (y > rawPeak) rawPeak = y;
      pdfSamples.push({ x, y });
    }
    const yMax = Math.ceil(rawPeak * 1.15 * 10) / 10;

    const mapX = (x: number) => padL + ((x - xMin) / (xMax - xMin)) * plotW;
    const mapY = (y: number) => padT + plotH - (y / yMax) * plotH;

    const pPts: string[] = [];
    const pgPts: string[] = [];
    for (const { x, y } of pdfSamples) {
      pPts.push(`${mapX(x).toFixed(1)},${mapY(y).toFixed(1)}`);
      if (mode === 'standardized') {
        const gy = Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
        pgPts.push(`${mapX(x).toFixed(1)},${mapY(gy).toFixed(1)}`);
      }
    }
    const baseY = mapY(0).toFixed(1);
    const xTicks =
      mode === 'raw'
        ? [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(xMin + f * (xMax - xMin)))
        : mode === 'centered'
        ? [-20, -10, 0, 10, 20]
        : [-4, -2, 0, 2, 4];
    const yStep = yMax > 0.8 ? 0.25 : 0.2;
    const yTicks: number[] = [];
    for (let v = 0; v <= yMax + 1e-6; v += yStep) {
      yTicks.push(Number(v.toFixed(2)));
    }

    // Right: Characteristic Function vs n (|phi(t)| <= 1 always, no clamping!)
    const tMin = -6;
    const tMax = 6;
    const yCfMin = -1.1;
    const yCfMax = 1.15;
    const mapT = (t: number) => padL + ((t - tMin) / (tMax - tMin)) * plotW;
    const mapCfY = (y: number) => padT + plotH - ((y - yCfMin) / (yCfMax - yCfMin)) * plotH;

    const rePts: string[] = [];
    const imPts: string[] = [];
    const absPts: string[] = [];
    const cgPts: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = tMin + (i / steps) * (tMax - tMin);
      const val = evalSumCF(dist, mode, nValue, t, mu, sigma);
      const mag = Math.hypot(val.re, val.im);
      rePts.push(`${mapT(t).toFixed(1)},${mapCfY(val.re).toFixed(1)}`);
      imPts.push(`${mapT(t).toFixed(1)},${mapCfY(val.im).toFixed(1)}`);
      absPts.push(`${mapT(t).toFixed(1)},${mapCfY(mag).toFixed(1)}`);
      if (mode === 'standardized') {
        cgPts.push(`${mapT(t).toFixed(1)},${mapCfY(Math.exp(-0.5 * t * t)).toFixed(1)}`);
      }
    }

    return {
      pdfPath: `M ${pPts.join(' L ')}`,
      pdfFill: `M ${mapX(xMin).toFixed(1)},${baseY} L ${pPts.join(' L ')} L ${mapX(xMax).toFixed(1)},${baseY} Z`,
      pdfGaussPath: pgPts.length > 0 ? `M ${pgPts.join(' L ')}` : '',
      pdfGridX: xTicks.map((v) => ({ v, pos: mapX(v) })),
      pdfGridY: yTicks.map((v) => ({ v, pos: mapY(v) })),
      cfRePath: `M ${rePts.join(' L ')}`,
      cfImPath: `M ${imPts.join(' L ')}`,
      cfAbsPath: `M ${absPts.join(' L ')}`,
      cfGaussPath: cgPts.length > 0 ? `M ${cgPts.join(' L ')}` : '',
      cfGridT: [-6, -4, -2, 0, 2, 4, 6].map((v) => ({ v, pos: mapT(v) })),
      cfGridY: [-1, -0.5, 0, 0.5, 1].map((v) => ({ v, pos: mapCfY(v) })),
    };
  }, [dist, mode, nValue, mu, sigma]);

  const stopAll = (e: React.SyntheticEvent) => e.stopPropagation();
  const fontScale = Math.max(0.18, scale);

  const cfLatex =
    mode === 'raw'
      ? '\\varphi_{S_n}(t) = [\\varphi_X(t)]^n'
      : mode === 'centered'
      ? '\\varphi_{S_n - n\\mu}(t) = [\\varphi_{X-\\mu}(t)]^n'
      : '\\varphi_{Z_n}(t) = [\\varphi_Y(t/\\sqrt{n})]^n';

  const takeaway =
    mode === 'raw'
      ? 'Notice |φ(t)| (purple) is unchanged by mean shift nμ! The mean only spins the phase e^(inμt), making Re φ & Im φ oscillate inside |φ(t)|.'
      : mode === 'centered'
      ? 'Centered: phase spin stops, so Re φ matches the |φ(t)| envelope — which still collapses into a narrow spike as the PDF widens!'
      : 'Standardized: stretching frequency by √n stops the collapse — both Re φ and |φ(t)| lock onto the Gaussian e^(−t²/2)!';

  return (
    <div
      className="cf-widget"
      onClick={stopAll}
      onMouseDown={stopAll}
      style={{ fontSize: `${13 * fontScale}px` }}
    >
      {/* Mode Radio Bar */}
      <div className="cf-radio-bar" role="radiogroup" aria-label="CF Evolution Mode">
        {(
          [
            { id: 'raw', label: '1. Raw Sum: [φₓ(t)]ⁿ' },
            { id: 'centered', label: '2. Centered: [φₓ₋μ(t)]ⁿ' },
            { id: 'standardized', label: '3. Standardized: [φᵧ(t/√n)]ⁿ → e^(−t²/2)' },
          ] as { id: SumMode; label: string }[]
        ).map((m) => {
          const checked = mode === m.id;
          return (
            <label
              key={m.id}
              className={`cf-radio-pill ${checked ? 'active' : ''}`}
              style={{
                padding: `${4.5 * fontScale}px ${10 * fontScale}px`,
                fontSize: `${12.5 * fontScale}px`,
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

      {/* Distribution selector + n slider */}
      <div
        className="cf-clt-controls"
        style={{
          padding: `${5 * fontScale}px ${10 * fontScale}px`,
          fontSize: `${11.5 * fontScale}px`,
        }}
      >
        <div className="cf-base-group">
          <span className="cf-ctrl-label">i.i.d. Xᵢ:</span>
          {(['uniform', 'blocks', 'exp', 'normal'] as DistKind[]).map((d) => (
            <button
              key={d}
              type="button"
              className={`cf-mini-btn ${dist === d ? 'active' : ''}`}
              style={{
                padding: `${2.5 * fontScale}px ${7 * fontScale}px`,
                fontSize: `${11 * fontScale}px`,
              }}
              onClick={() => setDist(d)}
            >
              {d === 'uniform'
                ? 'Uniform'
                : d === 'blocks'
                ? 'Two Blocks'
                : d === 'exp'
                ? 'Exp(1)'
                : 'Normal'}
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
            max={50}
            step={1}
            value={nValue}
            style={{ width: `${90 * fontScale}px` }}
            onChange={(e) => setNValue(Number(e.target.value))}
          />
        </div>

        <div className="cf-slider-group">
          <span className="cf-ctrl-label">
            μ = <strong>{mu.toFixed(1)}</strong>
          </span>
          <input
            type="range"
            min={-2.0}
            max={2.5}
            step={0.1}
            value={mu}
            style={{ width: `${85 * fontScale}px` }}
            onChange={(e) => setMu(Number(e.target.value))}
          />
        </div>
      </div>

      {/* Dual Charts: Left = PDF, Right = CF vs n */}
      <div className="cf-charts-grid">
        {/* Left: PDF */}
        <div className="cf-chart-card">
          <div className="cf-chart-title" style={{ fontSize: `${12 * fontScale}px` }}>
            <span>PDF ({spec.label}, n={nValue})</span>
            <span style={{ color: '#64748b', fontWeight: 500 }}>Spatial domain</span>
          </div>
          <svg viewBox="0 0 320 175" className="cf-svg" preserveAspectRatio="xMidYMid meet">
            {pdfGridX.map((g) => (
              <g key={`gx-${g.v}`}>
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
            {pdfGridY.map((g) => (
              <g key={`gy-${g.v}`}>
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
            {mode === 'standardized' && pdfGaussPath && (
              <path
                d={pdfGaussPath}
                fill="none"
                stroke="#059669"
                strokeWidth="2"
                strokeDasharray="5 4"
              />
            )}
            <path d={pdfFill} fill="rgba(37, 99, 235, 0.14)" />
            <path d={pdfPath} fill="none" stroke="#2563eb" strokeWidth="2.3" strokeLinejoin="round" />
            <g fontSize="8.5" fill="#334155">
              <line x1="38" y1="22" x2="52" y2="22" stroke="#2563eb" strokeWidth="2.3" />
              <text x="56" y="25">PDF</text>
              {mode === 'standardized' && (
                <>
                  <line x1="88" y1="22" x2="102" y2="22" stroke="#059669" strokeWidth="2" strokeDasharray="5 3" />
                  <text x="106" y="25">N(0,1)</text>
                </>
              )}
            </g>
          </svg>
        </div>

        {/* Right: Characteristic Function vs n */}
        <div className="cf-chart-card">
          <div className="cf-chart-title" style={{ fontSize: `${12 * fontScale}px` }}>
            <span>CF Evolution</span>
            <span
              className="cf-inline-eq"
              dangerouslySetInnerHTML={{ __html: renderKatexInline(cfLatex) }}
            />
          </div>
          <svg viewBox="0 0 320 175" className="cf-svg" preserveAspectRatio="xMidYMid meet">
            {cfGridT.map((g) => (
              <g key={`gt-${g.v}`}>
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
            {cfGridY.map((g) => (
              <g key={`gcy-${g.v}`}>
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
            {mode === 'standardized' && cfGaussPath && (
              <path
                d={cfGaussPath}
                fill="none"
                stroke="#059669"
                strokeWidth="2"
                strokeDasharray="5 4"
              />
            )}
            {showImag && (
              <path d={cfImPath} fill="none" stroke="#e11d48" strokeWidth="1.6" strokeDasharray="4 2" opacity="0.85" />
            )}
            <path d={cfRePath} fill="none" stroke="#2563eb" strokeWidth="2.1" />
            <path d={cfAbsPath} fill="none" stroke="#7c3aed" strokeWidth="2.2" />
            <g fontSize="8.5" fill="#334155">
              <line x1="38" y1="22" x2="50" y2="22" stroke="#2563eb" strokeWidth="2.1" />
              <text x="53" y="25">Re φ</text>
              {showImag && (
                <>
                  <line x1="80" y1="22" x2="92" y2="22" stroke="#e11d48" strokeWidth="1.6" strokeDasharray="4 2" />
                  <text x="95" y="25">Im φ</text>
                </>
              )}
              <line x1={showImag ? 124 : 84} y1="22" x2={showImag ? 136 : 96} y2="22" stroke="#7c3aed" strokeWidth="2.2" />
              <text x={showImag ? 139 : 99} y="25">|φ(t)|</text>
              {mode === 'standardized' && (
                <>
                  <line x1="214" y1="22" x2="228" y2="22" stroke="#059669" strokeWidth="2" strokeDasharray="5 3" />
                  <text x="232" y="25">e^(-t²/2)</text>
                </>
              )}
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
        <strong>Fourier Dual Insight:</strong> {takeaway}
      </div>
    </div>
  );
};
