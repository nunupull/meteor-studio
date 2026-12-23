import React, { useEffect, useRef, useState } from 'react';
import {
  buildEffectiveBands,
  clamp,
  computeBandsResponseDb,
  computeSingleBandResponseDb
} from '../dsp/biquad';
import { audioEngine } from '../dsp/audioEngine';
import { createAdaptiveFrameLoop, type AdaptiveFrameLoopHandle } from '../dsp/frameScheduler';
import type { CurveDataset, DspChain, EqBand } from '../types/audio';

export type GraphMode = 'overlay' | 'delta' | 'fr';

interface EqCanvasProps {
  chain: DspChain;
  bypassed: boolean;
  selectedBandId: string | null;
  freqs: number[];
  measurement: CurveDataset;
  target: CurveDataset | null;
  personalTarget?: number[] | null;
  graphMode: GraphMode;
  showRta: boolean;
  showTarget: boolean;
  sampleRate: number;
  listeningSpl: number;
  onSelectBand: (id: string | null) => void;
  onUpdateBand: (id: string, patch: Partial<EqBand>) => void;
  onAddBand: (freq: number, gain: number) => void;
}

const PAD = { left: 42, right: 16, top: 24, bottom: 26 };
const MIN_F = 20;
const MAX_F = 20000;
const LOG_MIN = Math.log10(MIN_F);
const LOG_MAX = Math.log10(MAX_F);

const GRID_FREQS = [20, 30, 50, 80, 100, 150, 200, 300, 500, 800, 1000, 1500, 2000, 3000, 5000, 8000, 10000, 15000, 20000];
const LABEL_FREQS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];

function formatFreq(f: number): string {
  if (f >= 1000) return `${(f / 1000).toFixed(f % 1000 === 0 ? 0 : 1)}k`;
  return `${Math.round(f)}`;
}

export const EqCanvas: React.FC<EqCanvasProps> = ({
  chain,
  bypassed,
  selectedBandId,
  freqs,
  measurement,
  target,
  personalTarget,
  graphMode,
  showRta,
  showTarget,
  sampleRate,
  listeningSpl,
  onSelectBand,
  onUpdateBand,
  onAddBand
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ w: 800, h: 320 });
  const [hoverId, setHoverId] = useState<string | null>(null);
  const dragRef = useRef<{ id: string } | null>(null);
  const rtaBufRef = useRef(new Float32Array(2048));
  const smoothRtaRef = useRef(new Float32Array(120).fill(-100));
  const loopRef = useRef<AdaptiveFrameLoopHandle | null>(null);

  const latestProps = useRef({
    chain, bypassed, selectedBandId, freqs, measurement, target, personalTarget,
    graphMode, showRta, showTarget, sampleRate, listeningSpl, hoverId, size
  });
  latestProps.current = {
    chain, bypassed, selectedBandId, freqs, measurement, target, personalTarget,
    graphMode, showRta, showTarget, sampleRate, listeningSpl, hoverId, size
  };

  useEffect(() => {
    loopRef.current?.triggerDraw();
  }, [chain, bypassed, selectedBandId, freqs, measurement, target, personalTarget, graphMode, showRta, showTarget, sampleRate, listeningSpl, hoverId, size]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 40 && r.height > 40) {
        setSize({ w: Math.round(r.width), h: Math.round(r.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const getYRange = (mode: GraphMode) => (mode === 'fr' ? { min: -14, max: 16 } : mode === 'overlay' ? { min: -13, max: 13 } : { min: -12, max: 12 });

  const freqToX = (f: number, w: number) => {
    const t = (Math.log10(clamp(f, MIN_F, MAX_F)) - LOG_MIN) / (LOG_MAX - LOG_MIN);
    return PAD.left + t * (w - PAD.left - PAD.right);
  };

  const xToFreq = (x: number, w: number) => {
    const t = clamp((x - PAD.left) / (w - PAD.left - PAD.right), 0, 1);
    return Math.pow(10, LOG_MIN + t * (LOG_MAX - LOG_MIN));
  };

  const dbToY = (db: number, h: number, minDb: number, maxDb: number) => {
    const t = (db - minDb) / (maxDb - minDb);
    return h - PAD.bottom - t * (h - PAD.top - PAD.bottom);
  };

  const yToDb = (y: number, h: number, minDb: number, maxDb: number) => {
    const t = (h - PAD.bottom - y) / (h - PAD.top - PAD.bottom);
    return clamp(minDb + t * (maxDb - minDb), minDb, maxDb);
  };

  const sampleCurveAt = (arr: number[], f: number, grid: number[]) => {
    if (arr.length === 0) return 0;
    if (f <= grid[0]) return arr[0];
    if (f >= grid[grid.length - 1]) return arr[arr.length - 1];
    let lo = 0;
    let hi = grid.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (grid[mid] <= f) lo = mid;
      else hi = mid;
    }
    const t = (Math.log(f) - Math.log(grid[lo])) / (Math.log(grid[hi]) - Math.log(grid[lo]));
    return arr[lo] + t * (arr[hi] - arr[lo]);
  };

  useEffect(() => {
    const render = (): boolean => {
      const canvas = canvasRef.current;
      if (!canvas) return false;
      const p = latestProps.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const { w, h } = p.size;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      let keepAnimating = false;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#fafbfc';
      ctx.fillRect(0, 0, w, h);

      const { min: minDb, max: maxDb } = getYRange(p.graphMode);
      const plotW = w - PAD.left - PAD.right;
      const plotH = h - PAD.top - PAD.bottom;

      // Subtle architectural driver zone bands
      const zones = [
        { f0: 20, f1: 250, label: '13mm 动圈', fill: 'rgba(17,20,26,0.024)' },
        { f0: 250, f1: 4000, label: '2× 动铁', fill: 'rgba(255,255,255,0)' },
        { f0: 4000, f1: 20000, label: '4× 平板', fill: 'rgba(28,88,208,0.022)' }
      ];
      ctx.font = '600 10px "Inter", "Microsoft YaHei UI", sans-serif';
      ctx.textAlign = 'center';
      zones.forEach((z) => {
        const x0 = freqToX(z.f0, w);
        const x1 = freqToX(z.f1, w);
        ctx.fillStyle = z.fill;
        ctx.fillRect(x0, PAD.top, x1 - x0, plotH);
        ctx.fillStyle = '#4b5563';
        ctx.fillText(z.label, (x0 + x1) / 2, 15);
      });

      // Vertical frequency grid
      GRID_FREQS.forEach((f) => {
        const x = Math.round(freqToX(f, w)) + 0.5;
        const major = f === 100 || f === 1000 || f === 10000;
        ctx.strokeStyle = major ? 'rgba(17,20,26,0.14)' : 'rgba(17,20,26,0.055)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, PAD.top);
        ctx.lineTo(x, h - PAD.bottom);
        ctx.stroke();
      });

      // Horizontal dB grid
      const stepDb = p.graphMode === 'fr' ? 4 : 3;
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let db = Math.ceil(minDb / stepDb) * stepDb; db <= maxDb; db += stepDb) {
        const y = Math.round(dbToY(db, h, minDb, maxDb)) + 0.5;
        ctx.strokeStyle = db === 0 ? 'rgba(17,20,26,0.28)' : 'rgba(17,20,26,0.06)';
        ctx.lineWidth = db === 0 ? 1.15 : 1;
        ctx.beginPath();
        ctx.moveTo(PAD.left, y);
        ctx.lineTo(w - PAD.right, y);
        ctx.stroke();
        ctx.fillStyle = db === 0 ? '#14171c' : '#5d6675';
        ctx.fillText(`${db > 0 ? '+' : ''}${db}`, PAD.left - 7, y);
      }

      // Frequency labels
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      LABEL_FREQS.forEach((f) => {
        ctx.fillStyle = f === 1000 ? '#14171c' : '#5d6675';
        ctx.fillText(formatFreq(f), freqToX(f, w), h - PAD.bottom + 7);
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(PAD.left, PAD.top, plotW, plotH);
      ctx.clip();

      // Live RTA Spectrum overlay
      if (p.showRta) {
        const rta = audioEngine.getSpectrumDb(rtaBufRef.current);
        const sm = smoothRtaRef.current;
        const bins = rtaBufRef.current;
        const nyq = rta.sampleRate / 2;
        ctx.beginPath();
        let anyVisible = false;
        for (let i = 0; i < sm.length; i++) {
          const f = 20 * Math.pow(1000, i / (sm.length - 1));
          let targetDb = -100;
          if (rta.active) {
            const idx = clamp(Math.round((f / nyq) * bins.length), 1, bins.length - 1);
            targetDb = bins[idx];
          }
          sm[i] = targetDb > sm[i] ? sm[i] * 0.45 + targetDb * 0.55 : sm[i] * 0.88 + targetDb * 0.12;
          if (sm[i] > -92) anyVisible = true;
          const x = freqToX(f, w);
          const norm = clamp((sm[i] + 92) / 74, 0, 1);
          const y = h - PAD.bottom - norm * plotH * 0.8;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        if (anyVisible) {
          keepAnimating = true;
          ctx.lineTo(w - PAD.right, h - PAD.bottom);
          ctx.lineTo(PAD.left, h - PAD.bottom);
          ctx.closePath();
          ctx.fillStyle = 'rgba(28, 88, 208, 0.09)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(28, 88, 208, 0.28)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        if (rta.active) keepAnimating = true;
      }

      const sr = Math.max(48000, p.sampleRate);
      const effective = buildEffectiveBands(p.chain, p.listeningSpl);
      const eqDb = computeBandsResponseDb(effective, p.freqs, sr);
      const rawFr = p.measurement.values;
      const postFr = rawFr.map((v, i) => v + (p.bypassed ? 0 : eqDb[i]));

      const strokeCurve = (vals: number[], color: string, lw: number, dash: number[] = [], alpha = 1) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.lineWidth = lw;
        ctx.setLineDash(dash);
        ctx.beginPath();
        for (let i = 0; i < p.freqs.length; i++) {
          const x = freqToX(p.freqs[i], w);
          const y = dbToY(vals[i], h, minDb, maxDb);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      };

      if (p.graphMode === 'delta') {
        if (p.showTarget && p.target) {
          const needed = p.target.values.map((tv, i) => tv - rawFr[i]);
          strokeCurve(needed, '#6b7280', 1.3, [4, 4], 0.7);
        }
      } else {
        strokeCurve(rawFr, '#94a3b8', 1.5, [], 0.75);
        if (p.showTarget && p.target) {
          strokeCurve(p.target.values, '#64748b', 1.35, [5, 4], 0.85);
        }
        if (p.personalTarget && p.personalTarget.length === p.freqs.length) {
          strokeCurve(p.personalTarget, '#1d7648', 1.5, [2, 3], 0.9);
        }
        strokeCurve(postFr, p.bypassed ? '#94a3b8' : '#14171c', 2.25);
      }

      // Highlight selected single band bell
      const activeBand = p.chain.bands.find((b) => b.id === (p.hoverId || p.selectedBandId));
      if (activeBand && activeBand.enabled && p.graphMode !== 'fr') {
        const single = computeSingleBandResponseDb(activeBand, p.freqs, sr);
        const zeroY = dbToY(0, h, minDb, maxDb);
        ctx.beginPath();
        for (let i = 0; i < p.freqs.length; i++) {
          const x = freqToX(p.freqs[i], w);
          const y = dbToY(single[i], h, minDb, maxDb);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineTo(w - PAD.right, zeroY);
        ctx.lineTo(PAD.left, zeroY);
        ctx.closePath();
        ctx.fillStyle = 'rgba(28, 88, 208, 0.11)';
        ctx.fill();
        strokeCurve(single, 'rgba(28, 88, 208, 0.55)', 1.1);
      }

      // EQ Delta curve
      if (p.graphMode !== 'fr') {
        const zeroY = dbToY(0, h, minDb, maxDb);
        ctx.beginPath();
        for (let i = 0; i < p.freqs.length; i++) {
          const x = freqToX(p.freqs[i], w);
          const y = dbToY(eqDb[i], h, minDb, maxDb);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineTo(w - PAD.right, zeroY);
        ctx.lineTo(PAD.left, zeroY);
        ctx.closePath();
        ctx.fillStyle = p.bypassed ? 'rgba(100,116,139,0.06)' : 'rgba(28, 88, 208, 0.08)';
        ctx.fill();
        strokeCurve(eqDb, p.bypassed ? '#94a3b8' : '#1c58d0', p.graphMode === 'delta' ? 2.4 : 1.9);
      }

      // Draggable filter nodes
      p.chain.bands.forEach((b, idx) => {
        const x = freqToX(b.freq, w);
        const yVal = p.graphMode === 'fr' ? sampleCurveAt(postFr, b.freq, p.freqs) : b.gain;
        const y = dbToY(yVal, h, minDb, maxDb);
        const isSel = b.id === p.selectedBandId;
        const isHov = b.id === p.hoverId;
        const r = isSel || isHov ? 8.8 : 6.8;

        if (isSel || isHov) {
          ctx.beginPath();
          ctx.arc(x, y, r + 4.5, 0, Math.PI * 2);
          ctx.fillStyle = isSel ? 'rgba(207, 66, 35, 0.14)' : 'rgba(28, 88, 208, 0.14)';
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = !b.enabled ? '#e5e7eb' : isSel ? '#cf4223' : '#ffffff';
        ctx.fill();
        ctx.lineWidth = isSel ? 2 : 1.8;
        ctx.strokeStyle = !b.enabled ? '#9ca3af' : isSel ? '#cf4223' : p.graphMode === 'fr' ? '#14171c' : '#1c58d0';
        ctx.stroke();

        ctx.font = '700 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = !b.enabled ? '#6b7280' : isSel ? '#ffffff' : '#14171c';
        ctx.fillText(String(idx + 1), x, y + 0.5);
      });

      // Hover / drag floating readout badge
      if (activeBand && (p.hoverId || dragRef.current)) {
        const x = freqToX(activeBand.freq, w);
        const yVal = p.graphMode === 'fr' ? sampleCurveAt(postFr, activeBand.freq, p.freqs) : activeBand.gain;
        const y = dbToY(yVal, h, minDb, maxDb);
        const txt = `${activeBand.type} · ${Math.round(activeBand.freq)} Hz · ${activeBand.gain >= 0 ? '+' : ''}${activeBand.gain.toFixed(1)} dB · Q ${activeBand.q.toFixed(2)}`;
        ctx.font = '600 10.5px "JetBrains Mono", monospace';
        const tw = ctx.measureText(txt).width + 16;
        const bx = clamp(x - tw / 2, PAD.left + 4, w - PAD.right - tw - 4);
        const by = y < PAD.top + 34 ? y + 14 : y - 34;
        ctx.fillStyle = '#171a20';
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 22, 6);
        ctx.fill();
        ctx.fillStyle = '#f8f9fa';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, bx + tw / 2, by + 11.5);
      }

      if (p.bypassed) {
        ctx.font = '700 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillStyle = '#bf2c2c';
        ctx.fillText('BYPASS', w - PAD.right - 8, PAD.top + 14);
      }

      ctx.restore();

      ctx.strokeStyle = 'rgba(17,20,26,0.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(PAD.left + 0.5, PAD.top + 0.5, plotW - 1, plotH - 1);

      ctx.restore();
      return keepAnimating;
    };
    const loop = createAdaptiveFrameLoop({
      draw: render,
      shouldWake: () => latestProps.current.showRta && audioEngine.getMeterFrame().activeSource !== 'idle'
    });
    loopRef.current = loop;
    return () => {
      loop.dispose();
      loopRef.current = null;
    };
  }, []);

  const hitTest = (mx: number, my: number): EqBand | null => {
    const { min: minDb, max: maxDb } = getYRange(graphMode);
    const effective = buildEffectiveBands(chain, listeningSpl);
    const eqDb = graphMode === 'fr' ? computeBandsResponseDb(effective, freqs, Math.max(48000, sampleRate)) : [];
    const postFr = graphMode === 'fr' ? measurement.values.map((v, i) => v + (bypassed ? 0 : eqDb[i])) : [];

    let best: EqBand | null = null;
    let bestDist = 15;
    for (const b of chain.bands) {
      const bx = freqToX(b.freq, size.w);
      const byVal = graphMode === 'fr' ? sampleCurveAt(postFr, b.freq, freqs) : b.gain;
      const by = dbToY(byVal, size.h, minDb, maxDb);
      const d = Math.hypot(mx - bx, my - by);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  };

  const getLocal = (e: React.MouseEvent | React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return;
    const { x, y } = getLocal(e);
    const hit = hitTest(x, y);
    if (hit) {
      onSelectBand(hit.id);
      dragRef.current = { id: hit.id };
      e.currentTarget.setPointerCapture(e.pointerId);
    } else {
      onSelectBand(null);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = getLocal(e);
    if (dragRef.current) {
      const band = chain.bands.find((b) => b.id === dragRef.current!.id);
      if (!band) return;
      const nextFreq = Math.round(xToFreq(x, size.w));
      const { min: minDb, max: maxDb } = getYRange(graphMode);
      let nextGain = band.gain;
      if (graphMode === 'fr') {
        const desiredFr = yToDb(y, size.h, minDb, maxDb);
        const raw = sampleCurveAt(measurement.values, nextFreq, freqs);
        nextGain = clamp(desiredFr - raw, -12, 12);
      } else {
        nextGain = clamp(yToDb(y, size.h, minDb, maxDb), -12, 12);
      }
      onUpdateBand(band.id, {
        freq: clamp(nextFreq, 20, 20000),
        gain: Math.round(nextGain * 10) / 10
      });
      return;
    }
    const hit = hitTest(x, y);
    setHoverId(hit ? hit.id : null);
  };

  const onPointerUp = () => { dragRef.current = null; };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const targetId = hoverId || selectedBandId;
    if (!targetId) return;
    const band = chain.bands.find((b) => b.id === targetId);
    if (!band) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    onUpdateBand(band.id, { q: Math.round(clamp(band.q * factor, 0.3, 14) * 100) / 100 });
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = getLocal(e);
    if (hitTest(x, y)) return;
    const { min: minDb, max: maxDb } = getYRange(graphMode);
    const freq = Math.round(xToFreq(x, size.w));
    const gain = graphMode === 'fr'
      ? Math.round(clamp(yToDb(y, size.h, minDb, maxDb) - sampleCurveAt(measurement.values, freq, freqs), -12, 12) * 10) / 10
      : Math.round(clamp(yToDb(y, size.h, minDb, maxDb), -12, 12) * 10) / 10;
    onAddBand(freq, gain);
  };

  const onContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const { x, y } = getLocal(e);
    const hit = hitTest(x, y);
    if (hit) onUpdateBand(hit.id, { enabled: !hit.enabled });
  };

  return (
    <div style={{ flex: 1, minHeight: 220, display: 'flex', flexDirection: 'column' }}>
      <div className="eq-canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          style={{ cursor: hoverId || dragRef.current ? 'grab' : 'crosshair' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={() => { if (!dragRef.current) setHoverId(null); }}
          onWheel={onWheel}
          onDoubleClick={onDoubleClick}
          onContextMenu={onContextMenu}
        />
      </div>
      <div className="eq-footer-bar">
        <div className="eq-legend">
          {graphMode !== 'fr' && (
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: '#1c58d0' }} />
              EQ
            </span>
          )}
          {graphMode !== 'delta' && (
            <>
              <span className="legend-item">
                <span className="legend-swatch" style={{ background: '#94a3b8' }} />
                {measurement.short}
              </span>
              <span className="legend-item">
                <span className="legend-swatch" style={{ background: '#14171c' }} />
                预计频响
              </span>
            </>
          )}
          {showTarget && target && (
            <span className="legend-item">
              <span className="legend-swatch dashed" style={{ borderColor: '#64748b' }} />
              {graphMode === 'delta' ? `${target.short} 差值` : target.short}
            </span>
          )}
          {graphMode !== 'delta' && personalTarget && (
            <span className="legend-item">
              <span className="legend-swatch dashed" style={{ borderColor: '#1d7648' }} />
              个人目标
            </span>
          )}
        </div>
        <span className="mono" style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-secondary)', whiteSpace: 'nowrap', flexShrink: 0 }}>IEC 60318-4</span>
      </div>
    </div>
  );
};
