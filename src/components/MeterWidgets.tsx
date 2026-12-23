import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../dsp/audioEngine';
import { clamp } from '../dsp/biquad';
import { createAdaptiveFrameLoop } from '../dsp/frameScheduler';

export const MiniRackMeter: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ rmsL: -70, rmsR: -70, pkL: -70, pkR: -70, corr: 1, clipHold: 0 });

  useEffect(() => {
    const draw = (): boolean => {
      const c = canvasRef.current;
      let keepAnimating = false;
      if (c) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = c.clientWidth || 240;
        const h = c.clientHeight || 56;
        if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
          c.width = Math.round(w * dpr);
          c.height = Math.round(h * dpr);
        }
        const ctx = c.getContext('2d');
        if (ctx) {
          const m = audioEngine.getMeterFrame();
          const s = stateRef.current;
          s.rmsL = m.rmsDbL > s.rmsL ? s.rmsL * 0.4 + m.rmsDbL * 0.6 : s.rmsL * 0.88 + m.rmsDbL * 0.12;
          s.rmsR = m.rmsDbR > s.rmsR ? s.rmsR * 0.4 + m.rmsDbR * 0.6 : s.rmsR * 0.88 + m.rmsDbR * 0.12;
          s.pkL = m.peakDbL > s.pkL ? m.peakDbL : Math.max(-70, s.pkL - 0.35);
          s.pkR = m.peakDbR > s.pkR ? m.peakDbR : Math.max(-70, s.pkR - 0.35);
          s.corr = s.corr * 0.88 + m.correlation * 0.12;
          if (m.clipped) s.clipHold = 60;
          else if (s.clipHold > 0) s.clipHold--;
          keepAnimating =
            m.activeSource !== 'idle' ||
            s.clipHold > 0 ||
            s.rmsL > -68.5 ||
            s.rmsR > -68.5 ||
            s.pkL > -69.5 ||
            s.pkR > -69.5;

          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, w, h);

          const toNorm = (db: number) => clamp((db + 60) / 60, 0, 1);
          const barX = 16;
          const barW = w - 20;

          const drawBar = (y: number, label: string, rms: number, pk: number) => {
            ctx.font = '700 9.5px "JetBrains Mono", monospace';
            ctx.fillStyle = '#39404d';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, 0, y + 5);

            ctx.fillStyle = '#e0e3e9';
            ctx.fillRect(barX, y, barW, 10);

            const nRms = toNorm(rms);
            const segs = 36;
            const segW = (barW - segs) / segs;
            for (let i = 0; i < segs; i++) {
              const t = i / (segs - 1);
              if (t > nRms) {
                ctx.fillStyle = 'rgba(17,20,26,0.06)';
              } else if (t > 0.9) {
                ctx.fillStyle = '#cf4223';
              } else if (t > 0.72) {
                ctx.fillStyle = '#14171c';
              } else {
                ctx.fillStyle = '#1c58d0';
              }
              ctx.fillRect(barX + i * (segW + 1), y + 1, segW, 8);
            }

            const nPk = toNorm(pk);
            if (nPk > 0.02) {
              ctx.fillStyle = pk > -1.5 ? '#cf4223' : '#14171c';
              ctx.fillRect(barX + nPk * (barW - 2), y, 2, 10);
            }
          };

          drawBar(2, 'L', s.rmsL, s.pkL);
          drawBar(16, 'R', s.rmsR, s.pkR);

          ctx.font = '500 8.5px "JetBrains Mono", monospace';
          ctx.fillStyle = '#5d6675';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          [-60, -36, -18, -6, 0].forEach((db) => {
            ctx.fillText(String(db), barX + toNorm(db) * barW, 29);
          });

          const cy = 46;
          ctx.fillStyle = '#dfe2e8';
          ctx.fillRect(barX, cy, barW, 6);
          ctx.fillStyle = 'rgba(17,20,26,0.28)';
          ctx.fillRect(barX + barW / 2 - 0.5, cy - 1, 1, 8);
          const cx = barX + ((s.corr + 1) / 2) * barW;
          ctx.fillStyle = s.corr < 0 ? '#cf4223' : s.corr > 0.25 ? '#1d7648' : '#14171c';
          ctx.beginPath();
          ctx.roundRect(cx - 5, cy, 10, 6, 3);
          ctx.fill();

          ctx.font = '700 9px "JetBrains Mono", monospace';
          ctx.fillStyle = '#39404d';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText('φ', 2, cy + 3);

          if (s.clipHold > 0) {
            ctx.fillStyle = '#cf4223';
            ctx.fillText('CLIP', w - 28, 33);
          }

          ctx.restore();
        }
      }
      return keepAnimating;
    };
    const loop = createAdaptiveFrameLoop({
      draw,
      shouldWake: () => audioEngine.getMeterFrame().activeSource !== 'idle'
    });
    return () => loop.dispose();
  }, []);

  return <canvas ref={canvasRef} style={{ width: '100%', height: 56, display: 'block' }} />;
};

/* Nagra-inspired porcelain-ivory Swiss galvanometer VU dial */
export const AnalogVuMeter: React.FC<{ channel: 'L' | 'R' }> = ({ channel }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const needleRef = useRef(-21.5);
  const pkRef = useRef(0);

  useEffect(() => {
    const draw = (): boolean => {
      const c = canvasRef.current;
      let keepAnimating = false;
      if (c) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = c.clientWidth || 380;
        const h = c.clientHeight || 190;
        if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
          c.width = Math.round(w * dpr);
          c.height = Math.round(h * dpr);
        }
        const ctx = c.getContext('2d');
        if (ctx) {
          const m = audioEngine.getMeterFrame();
          const rawDb = channel === 'L' ? m.rmsDbL : m.rmsDbR;
          const pkDb = channel === 'L' ? m.peakDbL : m.peakDbR;
          const vuDb = clamp(rawDb + 14, -21.5, 3.5);
          const coeff = vuDb > needleRef.current ? 0.16 : 0.085;
          needleRef.current += (vuDb - needleRef.current) * coeff;
          if (pkDb > -1.2) pkRef.current = 40;
          else if (pkRef.current > 0) pkRef.current--;
          keepAnimating = m.activeSource !== 'idle' || pkRef.current > 0 || Math.abs(needleRef.current - vuDb) > 0.08;

          ctx.save();
          ctx.scale(dpr, dpr);

          // Matte porcelain dial face
          const bg = ctx.createRadialGradient(w / 2, h * 0.2, 16, w / 2, h * 0.65, w * 0.78);
          bg.addColorStop(0, '#fcfbf8');
          bg.addColorStop(0.75, '#f4f2ec');
          bg.addColorStop(1, '#e8e5dd');
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.roundRect(0, 0, w, h, 8);
          ctx.fill();

          const pivotX = w / 2;
          const radius = Math.min(w * 0.54, h * 0.96);
          const pivotY = h * 0.72 + radius * 0.44;

          const vuToAngle = (vu: number) => {
            if (vu <= -20.5) return -48 * (Math.PI / 180) - Math.PI / 2;
            const t = clamp((vu + 20) / 23, 0, 1);
            const curved = Math.pow(t, 1.35);
            return (-44 + curved * 88) * (Math.PI / 180) - Math.PI / 2;
          };

          const aMin = vuToAngle(-20);
          const aZero = vuToAngle(0);
          const aMax = vuToAngle(3);

          ctx.lineWidth = 2;
          ctx.strokeStyle = '#14171c';
          ctx.beginPath();
          ctx.arc(pivotX, pivotY, radius, aMin, aZero);
          ctx.stroke();

          ctx.lineWidth = 3.8;
          ctx.strokeStyle = '#cf4223';
          ctx.beginPath();
          ctx.arc(pivotX, pivotY, radius, aZero, aMax);
          ctx.stroke();

          const marks = [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3];
          const labelMarks = w < 380 ? [-20, -10, -5, -3, 0, 3] : [-20, -10, -7, -5, -3, -1, 0, 1, 2, 3];
          ctx.font = w < 380 ? '600 9.5px "JetBrains Mono", monospace' : '600 10.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          marks.forEach((v) => {
            const a = vuToAngle(v);
            const isRed = v > 0;
            const major = [-20, -10, -5, -3, 0, 3].includes(v);
            const r0 = radius - (major ? 10 : 6);
            const r1 = radius + 2;
            ctx.strokeStyle = isRed ? '#cf4223' : '#14171c';
            ctx.lineWidth = major ? 1.5 : 0.9;
            ctx.beginPath();
            ctx.moveTo(pivotX + Math.cos(a) * r0, pivotY + Math.sin(a) * r0);
            ctx.lineTo(pivotX + Math.cos(a) * r1, pivotY + Math.sin(a) * r1);
            ctx.stroke();

            if (labelMarks.includes(v)) {
              const rl = radius - 20;
              ctx.fillStyle = isRed ? '#cf4223' : '#14171c';
              ctx.fillText(v > 0 ? `+${v}` : String(v), pivotX + Math.cos(a) * rl, pivotY + Math.sin(a) * rl);
            }
          });

          // Channel stamp & VU glyph
          ctx.font = '700 12px "JetBrains Mono", monospace';
          ctx.fillStyle = '#39404d';
          ctx.textAlign = 'left';
          ctx.fillText(channel, 16, 22);

          ctx.font = '700 16px "JetBrains Mono", monospace';
          ctx.fillStyle = '#14171c';
          ctx.textAlign = 'center';
          ctx.fillText('VU', w / 2, Math.min(h - 24, pivotY - radius * 0.44));

          // Peak LED
          ctx.beginPath();
          ctx.arc(w - 20, 20, 4, 0, Math.PI * 2);
          ctx.fillStyle = pkRef.current > 0 ? '#cf4223' : 'rgba(17,20,26,0.14)';
          ctx.fill();
          if (pkRef.current > 0) {
            ctx.shadowColor = '#cf4223';
            ctx.shadowBlur = 10;
            ctx.fill();
            ctx.shadowBlur = 0;
          }

          // Razor-thin hairline needle
          const na = vuToAngle(needleRef.current);
          const nx = pivotX + Math.cos(na) * (radius + 6);
          const ny = pivotY + Math.sin(na) * (radius + 6);
          ctx.strokeStyle = 'rgba(17,20,26,0.16)';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(pivotX + 2, pivotY + 2);
          ctx.lineTo(nx + 2, ny + 2);
          ctx.stroke();

          ctx.strokeStyle = needleRef.current > 0.2 ? '#cf4223' : '#14171c';
          ctx.lineWidth = 1.65;
          ctx.beginPath();
          ctx.moveTo(pivotX, pivotY);
          ctx.lineTo(nx, ny);
          ctx.stroke();

          // Recessed bezel hairline
          ctx.strokeStyle = 'rgba(17,20,26,0.18)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(0.5, 0.5, w - 1, h - 1, 8);
          ctx.stroke();

          ctx.restore();
        }
      }
      return keepAnimating;
    };
    const loop = createAdaptiveFrameLoop({
      draw,
      shouldWake: () => audioEngine.getMeterFrame().activeSource !== 'idle'
    });
    return () => loop.dispose();
  }, [channel]);

  return <canvas ref={canvasRef} style={{ width: '100%', height: 185, display: 'block' }} />;
};

export const RtaSpectrumCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const binsRef = useRef(new Float32Array(2048));
  const smoothRef = useRef(new Float32Array(96).fill(-96));
  const peakRef = useRef(new Float32Array(96).fill(-96));

  useEffect(() => {
    const draw = (): boolean => {
      const c = canvasRef.current;
      let keepAnimating = false;
      if (c) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = c.clientWidth || 640;
        const h = c.clientHeight || 224;
        if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
          c.width = Math.round(w * dpr);
          c.height = Math.round(h * dpr);
        }
        const ctx = c.getContext('2d');
        if (ctx) {
          const rta = audioEngine.getSpectrumDb(binsRef.current);
          const sm = smoothRef.current;
          const pk = peakRef.current;
          const bins = binsRef.current;
          const nyq = rta.sampleRate / 2;

          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.fillStyle = '#fafbfc';
          ctx.fillRect(0, 0, w, h);

          const pad = { l: 34, r: 12, t: 12, b: 22 };
          const pw = w - pad.l - pad.r;
          const ph = h - pad.t - pad.b;

          ctx.strokeStyle = 'rgba(17,20,26,0.08)';
          ctx.font = '500 9.5px "JetBrains Mono", monospace';
          ctx.fillStyle = '#5d6675';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          [-90, -72, -54, -36, -18, 0].forEach((db) => {
            const y = pad.t + ((0 - db) / 96) * ph;
            ctx.beginPath();
            ctx.moveTo(pad.l, y);
            ctx.lineTo(w - pad.r, y);
            ctx.stroke();
            ctx.fillText(String(db), pad.l - 5, y);
          });

          const count = sm.length;
          const bw = pw / count - 1;
          for (let i = 0; i < count; i++) {
            const f0 = 20 * Math.pow(1000, i / count);
            const f1 = 20 * Math.pow(1000, (i + 1) / count);
            let val = -96;
            if (rta.active) {
              const i0 = clamp(Math.floor((f0 / nyq) * bins.length), 1, bins.length - 1);
              const i1 = clamp(Math.ceil((f1 / nyq) * bins.length), i0, bins.length - 1);
              let maxB = -120;
              for (let k = i0; k <= i1; k++) {
                if (bins[k] > maxB) maxB = bins[k];
              }
              val = maxB;
            }
            sm[i] = val > sm[i] ? sm[i] * 0.38 + val * 0.62 : sm[i] * 0.85 + val * 0.15;
            pk[i] = sm[i] > pk[i] ? sm[i] : Math.max(-96, pk[i] - 0.18);
            if (rta.active || sm[i] > -95.2 || pk[i] > -95.2) keepAnimating = true;

            const x = pad.l + (i / count) * pw;
            const norm = clamp((sm[i] + 96) / 96, 0, 1);
            const bh = norm * ph;
            ctx.fillStyle = f0 < 250 ? '#171a20' : '#1c58d0';
            ctx.globalAlpha = 0.82;
            ctx.fillRect(x, pad.t + ph - bh, Math.max(1.5, bw), bh);
            ctx.globalAlpha = 1;

            const pNorm = clamp((pk[i] + 96) / 96, 0, 1);
            if (pNorm > 0.02) {
              ctx.fillStyle = '#cf4223';
              ctx.fillRect(x, pad.t + ph - pNorm * ph, Math.max(1.5, bw), 1.5);
            }
          }

          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = '#5d6675';
          [20, 50, 100, 250, 500, 1000, 2000, 4000, 10000, 20000].forEach((f) => {
            const x = pad.l + (Math.log10(f / 20) / 3) * pw;
            ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x, h - 16);
          });

          ctx.strokeStyle = 'rgba(17,20,26,0.14)';
          ctx.strokeRect(pad.l + 0.5, pad.t + 0.5, pw - 1, ph - 1);

          ctx.restore();
        }
      }
      return keepAnimating;
    };
    const loop = createAdaptiveFrameLoop({
      draw,
      shouldWake: () => audioEngine.getMeterFrame().activeSource !== 'idle'
    });
    return () => loop.dispose();
  }, []);

  return <canvas ref={canvasRef} style={{ width: '100%', height: 224, display: 'block', borderRadius: 6 }} />;
};

export const VectorscopeCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bufL = useRef(new Float32Array(1024));
  const bufR = useRef(new Float32Array(1024));

  useEffect(() => {
    let settledFrames = 0;
    const draw = (): boolean => {
      const c = canvasRef.current;
      let keepAnimating = false;
      if (c) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = c.clientWidth || 260;
        const h = c.clientHeight || 224;
        if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
          c.width = Math.round(w * dpr);
          c.height = Math.round(h * dpr);
        }
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.fillStyle = 'rgba(250, 251, 252, 0.34)';
          ctx.fillRect(0, 0, w, h);

          const cx = w / 2;
          const cy = h / 2;
          const r = Math.min(w, h) * 0.4;

          ctx.strokeStyle = 'rgba(17,20,26,0.12)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
          ctx.moveTo(cx, cy - r);
          ctx.lineTo(cx, cy + r);
          ctx.moveTo(cx - r, cy);
          ctx.lineTo(cx + r, cy);
          ctx.moveTo(cx - r * 0.707, cy - r * 0.707);
          ctx.lineTo(cx + r * 0.707, cy + r * 0.707);
          ctx.moveTo(cx + r * 0.707, cy - r * 0.707);
          ctx.lineTo(cx - r * 0.707, cy + r * 0.707);
          ctx.stroke();

          ctx.font = '700 9.5px "JetBrains Mono", monospace';
          ctx.fillStyle = '#39404d';
          ctx.textAlign = 'center';
          ctx.fillText('M', cx, cy - r - 7);
          ctx.fillText('L', cx - r * 0.78, cy - r * 0.78);
          ctx.fillText('R', cx + r * 0.78, cy - r * 0.78);
          ctx.fillText('S', cx + r + 10, cy + 3);

          const active = audioEngine.getStereoTimeDomain(bufL.current, bufR.current);
          if (active) {
            settledFrames = 0;
            keepAnimating = true;
            ctx.fillStyle = 'rgba(20, 23, 28, 0.72)';
            const L = bufL.current;
            const R = bufR.current;
            for (let i = 0; i < L.length; i += 2) {
              const mid = (L[i] + R[i]) * 0.707;
              const side = (R[i] - L[i]) * 0.707;
              const x = cx + clamp(side * 1.45, -1, 1) * r;
              const y = cy - clamp(mid * 1.45, -1, 1) * r;
              ctx.fillRect(x, y, 1.6, 1.6);
            }
          } else if (settledFrames < 10) {
            settledFrames++;
            keepAnimating = true;
          }

          ctx.restore();
        }
      }
      return keepAnimating;
    };
    const loop = createAdaptiveFrameLoop({
      draw,
      shouldWake: () => audioEngine.getMeterFrame().activeSource !== 'idle'
    });
    return () => loop.dispose();
  }, []);

  return <canvas ref={canvasRef} style={{ width: '100%', height: 224, display: 'block', borderRadius: 6, background: '#fafbfc', border: '1px solid rgba(17,20,26,0.12)' }} />;
};
