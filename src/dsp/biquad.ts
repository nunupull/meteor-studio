import type { CrossfeedMode, DspChain, EqBand, FilterType, PlugMode } from '../types/audio';

export interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export const MAX_USER_PEQ_BANDS = 20;
export const MAX_WORKLET_STAGES = 32;

export interface WorkletConfigPayload {
  type: 'config';
  stages: BiquadCoeffs[];
  preamp: number;
  crossfeed: CrossfeedMode;
  warmth: number;
}

export const PLUG_SPECS: Record<PlugMode, { label: string; short: string; vrms: number; noiseUv: number }> = {
  bal44_hi: { label: '4.4 mm 平衡 · 高增益', short: '4.4 BAL', vrms: 4.0, noiseUv: 1.5 },
  bal44_lo: { label: '4.4 mm 平衡 · 低增益参考', short: '4.4 LO', vrms: 2.8, noiseUv: 1.4 },
  se35_hi: { label: '3.5 mm 单端 · 高增益', short: '3.5 SE', vrms: 2.0, noiseUv: 1.2 },
  se35_lo: { label: '3.5 mm 单端 · 低增益参考', short: '3.5 LO', vrms: 1.4, noiseUv: 1.1 }
};

export const CROSSFEED_SPECS: Record<CrossfeedMode, { label: string; short: string; fcut: number; feedDb: number; desc: string }> = {
  off: { label: '关闭 (直通)', short: 'OFF', fcut: 700, feedDb: 0, desc: '保持原始双声道极高分离度' },
  subtle: { label: '微距自然', short: 'SUBTLE', fcut: 720, feedDb: 6.5, desc: '轻度缓解极端硬声像，保留原味' },
  cmoy: { label: 'Chu Moy 经典', short: 'CMOY', fcut: 700, feedDb: 6.0, desc: '经典 BS2B 耳机近场监听声场' },
  meier: { label: 'Jan Meier 厅堂', short: 'MEIER', fcut: 650, feedDb: 9.5, desc: '最自然温和的音箱级交叉馈送' }
};

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export function linearToDb(lin: number): number {
  return 20 * Math.log10(Math.max(1e-7, lin));
}

/**
 * RBJ Audio EQ Cookbook coefficients in IEEE-754 64-bit floating point.
 * Uses direct Q parameterization for LSC/HSC to match Equalizer APO & AutoEq 1:1.
 */
export function calcBiquad(type: FilterType, freq: number, gainDb: number, q: number, sampleRate: number): BiquadCoeffs {
  const nyq = sampleRate * 0.492;
  const fc = clamp(freq, 10, nyq);
  const Q = clamp(q, 0.15, 24);
  const w0 = (2 * Math.PI * fc) / sampleRate;
  const cosw0 = Math.cos(w0);
  const sinw0 = Math.sin(w0);
  const alpha = sinw0 / (2 * Q);
  const A = Math.pow(10, gainDb / 40);

  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;

  if (type === 'PK') {
    if (Math.abs(gainDb) < 1e-4) return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
    b0 = 1 + alpha * A;
    b1 = -2 * cosw0;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosw0;
    a2 = 1 - alpha / A;
  } else if (type === 'LSC') {
    if (Math.abs(gainDb) < 1e-4) return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) - (A - 1) * cosw0 + twoSqrtAAlpha);
    b1 = 2 * A * ((A - 1) - (A + 1) * cosw0);
    b2 = A * ((A + 1) - (A - 1) * cosw0 - twoSqrtAAlpha);
    a0 = (A + 1) + (A - 1) * cosw0 + twoSqrtAAlpha;
    a1 = -2 * ((A - 1) + (A + 1) * cosw0);
    a2 = (A + 1) + (A - 1) * cosw0 - twoSqrtAAlpha;
  } else if (type === 'HSC') {
    if (Math.abs(gainDb) < 1e-4) return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) + (A - 1) * cosw0 + twoSqrtAAlpha);
    b1 = -2 * A * ((A - 1) + (A + 1) * cosw0);
    b2 = A * ((A + 1) + (A - 1) * cosw0 - twoSqrtAAlpha);
    a0 = (A + 1) - (A - 1) * cosw0 + twoSqrtAAlpha;
    a1 = 2 * ((A - 1) - (A + 1) * cosw0);
    a2 = (A + 1) - (A - 1) * cosw0 - twoSqrtAAlpha;
  } else if (type === 'LP') {
    b0 = (1 - cosw0) / 2;
    b1 = 1 - cosw0;
    b2 = (1 - cosw0) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cosw0;
    a2 = 1 - alpha;
  } else if (type === 'HP') {
    b0 = (1 + cosw0) / 2;
    b1 = -(1 + cosw0);
    b2 = (1 + cosw0) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cosw0;
    a2 = 1 - alpha;
  }

  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

/**
 * Expands the user's PEQ bands + macro tonal controls (sub-bass, spectral tilt,
 * ISO-226 dynamic loudness compensation) into one canonical list of filters.
 * Used identically by the 64-bit AudioWorklet, FR graph, and Equalizer APO export.
 */
export function buildEffectiveBands(chain: DspChain, listeningSpl = 72): EqBand[] {
  const out: EqBand[] = chain.bands.filter((b) => b.enabled && (b.type === 'LP' || b.type === 'HP' || Math.abs(b.gain) >= 0.05));

  if (Math.abs(chain.subBassDb) >= 0.05) {
    out.push({
      id: '__macro_sub',
      enabled: true,
      type: 'LSC',
      freq: 78,
      gain: clamp(chain.subBassDb, -6, 6),
      q: 0.71,
      label: '13mm 动圈次低频宏'
    });
  }

  if (Math.abs(chain.tiltDb) >= 0.05) {
    const t = clamp(chain.tiltDb, -3, 3);
    out.push({
      id: '__macro_tilt_lo',
      enabled: true,
      type: 'LSC',
      freq: 650,
      gain: +(-t * 1.15).toFixed(2),
      q: 0.42,
      label: '频谱倾斜（低频）'
    });
    out.push({
      id: '__macro_tilt_hi',
      enabled: true,
      type: 'HSC',
      freq: 1400,
      gain: +(t * 1.15).toFixed(2),
      q: 0.42,
      label: '频谱倾斜（高频）'
    });
  }

  if (chain.loudness > 1) {
    // ISO-226 approximation: reference 80 dB SPL -> 0 boost; quieter -> more bass & gentle air
    const depth = clamp((80 - listeningSpl) / 28, 0.25, 1.0) * (chain.loudness / 100);
    out.push({
      id: '__macro_loud_sub',
      enabled: true,
      type: 'LSC',
      freq: 92,
      gain: +(depth * 5.2).toFixed(2),
      q: 0.62,
      label: '等响度低频补偿'
    });
    out.push({
      id: '__macro_loud_air',
      enabled: true,
      type: 'HSC',
      freq: 9500,
      gain: +(depth * 2.1).toFixed(2),
      q: 0.68,
      label: '等响度极高频补偿'
    });
  }

  return out.slice(0, MAX_WORKLET_STAGES);
}

export function buildWorkletConfigPayload(
  chain: DspChain,
  opts: { sampleRate: number; bypassed?: boolean; extraGainDb?: number; listeningSpl?: number }
): WorkletConfigPayload {
  const extraGainDb = opts.extraGainDb ?? 0;
  if (opts.bypassed) {
    return {
      type: 'config',
      stages: [],
      preamp: dbToLinear(extraGainDb),
      crossfeed: 'off',
      warmth: 0
    };
  }
  const sr = opts.sampleRate;
  const listeningSpl = opts.listeningSpl ?? 72;
  const effectiveBands = buildEffectiveBands(chain, listeningSpl);
  const stages = effectiveBands.map((b) => calcBiquad(b.type, b.freq, b.gain, b.q, sr));
  const preampDb = computeEffectivePreampDb(chain, sr, listeningSpl) + extraGainDb;
  return {
    type: 'config',
    stages,
    preamp: dbToLinear(preampDb),
    crossfeed: chain.crossfeed,
    warmth: chain.warmth / 100
  };
}

export function evalBiquadMagSq(c: BiquadCoeffs, w: number): number {
  const cos1 = Math.cos(w);
  const sin1 = Math.sin(w);
  const cos2 = cos1 * cos1 - sin1 * sin1;
  const sin2 = 2 * sin1 * cos1;
  const numRe = c.b0 + c.b1 * cos1 + c.b2 * cos2;
  const numIm = -(c.b1 * sin1 + c.b2 * sin2);
  const denRe = 1 + c.a1 * cos1 + c.a2 * cos2;
  const denIm = -(c.a1 * sin1 + c.a2 * sin2);
  const den = denRe * denRe + denIm * denIm;
  return den < 1e-18 ? 1 : (numRe * numRe + numIm * numIm) / den;
}

export function computeSingleBandResponseDb(band: EqBand, freqs: number[], sampleRate = 96000): number[] {
  if (!band.enabled) return freqs.map(() => 0);
  const sr = Math.max(48000, sampleRate);
  const c = calcBiquad(band.type, band.freq, band.gain, band.q, sr);
  const k = (2 * Math.PI) / sr;
  return freqs.map((f) => 10 * Math.log10(Math.max(1e-12, evalBiquadMagSq(c, f * k))));
}

export function computeBandsResponseDb(bands: EqBand[], freqs: number[], sampleRate = 96000): number[] {
  const sr = Math.max(48000, sampleRate);
  const coeffs = bands.filter((b) => b.enabled).map((b) => calcBiquad(b.type, b.freq, b.gain, b.q, sr));
  if (coeffs.length === 0) return freqs.map(() => 0);
  const k = (2 * Math.PI) / sr;
  return freqs.map((f) => {
    const w = f * k;
    let magSq = 1;
    for (let i = 0; i < coeffs.length; i++) {
      magSq *= evalBiquadMagSq(coeffs[i], w);
    }
    return 10 * Math.log10(Math.max(1e-12, magSq));
  });
}

const SCAN_FREQS_300: number[] = Array.from({ length: 300 }, (_, i) => 20 * Math.pow(1000, i / 299));

export function computeChainPeakDb(chain: DspChain, sampleRate = 96000, listeningSpl = 72): number {
  const bands = buildEffectiveBands(chain, listeningSpl);
  const resp = computeBandsResponseDb(bands, SCAN_FREQS_300, sampleRate);
  let maxDb = 0;
  for (let i = 0; i < resp.length; i++) {
    if (resp[i] > maxDb) maxDb = resp[i];
  }
  return maxDb;
}

export function computeEffectivePreampDb(chain: DspChain, sampleRate = 96000, listeningSpl = 72): number {
  const guard = chain.limiterGuard ? 1.5 : 0.2;
  if (!chain.autoPreamp) {
    return chain.limiterGuard ? Math.min(chain.preampDb, -1.5) : chain.preampDb;
  }
  const peak = computeChainPeakDb(chain, sampleRate, listeningSpl);
  return -Math.ceil((peak + guard) * 10) / 10;
}

/**
 * IEC 61672 A-weighting magnitude squared (relative to 1 kHz), combined with
 * pink-noise spectral density to estimate perceived loudness shift of an EQ curve.
 */
function aWeightLinearSq(f: number): number {
  const f2 = f * f;
  const c1 = 12194 * 12194;
  const c2 = 20.6 * 20.6;
  const c3 = 107.7 * 107.7;
  const c4 = 737.9 * 737.9;
  const num = c1 * f2 * f2;
  const den = (f2 + c2) * Math.sqrt((f2 + c3) * (f2 + c4)) * (f2 + c1);
  const ra = num / den;
  return (ra / 0.7943) ** 2;
}

const LOUD_FREQS: number[] = Array.from({ length: 120 }, (_, i) => 25 * Math.pow(640, i / 119));
const LOUD_WEIGHTS: number[] = LOUD_FREQS.map((f) => aWeightLinearSq(f));
const LOUD_WEIGHT_SUM: number = LOUD_WEIGHTS.reduce((a, b) => a + b, 0);

export function computePerceivedLoudnessShiftDb(chain: DspChain, sampleRate = 96000, listeningSpl = 72): number {
  const bands = buildEffectiveBands(chain, listeningSpl);
  const resp = computeBandsResponseDb(bands, LOUD_FREQS, sampleRate);
  let weightedEnergy = 0;
  for (let i = 0; i < resp.length; i++) {
    // Log-spaced grid already integrates 1/f (pink noise) energy uniformly per bin
    weightedEnergy += LOUD_WEIGHTS[i] * Math.pow(10, resp[i] / 10);
  }
  return 10 * Math.log10(Math.max(1e-9, weightedEnergy / LOUD_WEIGHT_SUM));
}

/**
 * Computes true attenuation-only extra gain (always <= 0 dB) so multiple
 * candidates (including their own effective preamp!) play at identical
 * A-weighted perceived loudness with zero clipping risk.
 */
export function computeMatchedExtraGain(
  candidates: { chain: DspChain; bypassed?: boolean }[],
  activeIndex: number,
  sampleRate = 96000,
  listeningSpl = 72
): { extraDb: number; spreadDb: number; trueLoudnesses: number[] } {
  const trueLoudnesses = candidates.map((c) => {
    if (c.bypassed) return 0;
    const pre = computeEffectivePreampDb(c.chain, sampleRate, listeningSpl);
    const shift = computePerceivedLoudnessShiftDb(c.chain, sampleRate, listeningSpl);
    return pre + shift;
  });
  const minL = Math.min(...trueLoudnesses);
  const maxL = Math.max(...trueLoudnesses);
  const cur = trueLoudnesses[clamp(activeIndex, 0, trueLoudnesses.length - 1)] ?? minL;
  return {
    extraDb: +(minL - cur).toFixed(2),
    spreadDb: +(maxL - minL).toFixed(2),
    trueLoudnesses
  };
}

export function computeWinVolDb(winVolumePct: number): number {
  const volLin = clamp(winVolumePct / 100, 0.0001, 1);
  return winVolumePct <= 0 ? -96 : 20 * Math.log10(Math.pow(volLin, 1.85));
}

export function computeSplMetrics(params: {
  plug: PlugMode;
  winVolumePct: number;
  preampDb: number;
  sensitivityDbVrms: number;
  impedanceOhm: number;
  referenceLufs: number;
}) {
  const spec = PLUG_SPECS[params.plug];
  const winVolDb = computeWinVolDb(params.winVolumePct);
  const totalGainDb = winVolDb + params.preampDb;
  const vrms = spec.vrms * dbToLinear(totalGainDb);
  const peakSpl = params.sensitivityDbVrms + 20 * Math.log10(Math.max(1e-6, vrms));
  const rmsSpl = peakSpl + params.referenceLufs;
  const powerMw = ((vrms * vrms) / Math.max(1, params.impedanceOhm)) * 1000;
  const currentMa = (vrms / Math.max(1, params.impedanceOhm)) * 1000;

  // NIOSH 85 dBA = 8h, 3 dB exchange rate
  let safeHours: number | null = null;
  if (rmsSpl >= 82) {
    safeHours = 8 / Math.pow(2, (rmsSpl - 85) / 3);
  }

  let zone: 'quiet' | 'ideal' | 'loud' | 'danger' = 'ideal';
  if (rmsSpl < 62) zone = 'quiet';
  else if (rmsSpl <= 78) zone = 'ideal';
  else if (rmsSpl <= 85) zone = 'loud';
  else zone = 'danger';

  return {
    vrms,
    maxVrms: spec.vrms,
    winVolDb,
    peakSpl,
    rmsSpl,
    powerMw,
    currentMa,
    safeHours,
    zone
  };
}

function formatApoFreq(freq: number): string {
  const rounded = Math.round(freq * 100) / 100;
  if (Number.isInteger(rounded)) return rounded.toFixed(0);
  return rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function formatApoGain(gain: number): string {
  const rounded = Math.round(gain * 100) / 100;
  if (Math.abs(rounded * 10 - Math.round(rounded * 10)) < 1e-6) {
    return rounded.toFixed(1);
  }
  return rounded.toFixed(2);
}

function formatApoQ(q: number): string {
  const rounded = Math.round(q * 10000) / 10000;
  if (Math.abs(rounded * 100 - Math.round(rounded * 100)) < 1e-6) {
    return rounded.toFixed(2);
  }
  return rounded.toFixed(4).replace(/0+$/, '');
}

export function formatEqualizerApo(
  chain: DspChain,
  opts: {
    devicePattern?: string;
    profileName?: string;
    bypassed?: boolean;
    extraGainDb?: number;
    listeningSpl?: number;
    sampleRate?: number;
  } = {}
): string {
  const dev = opts.devicePattern?.trim() || 'MOONDROP Moonriver2 Ti';
  const name = opts.profileName || 'Custom Tuning';
  const ts = new Date().toLocaleString('zh-CN', { hour12: false });

  if (opts.bypassed) {
    return [
      `# METEOR // TI — Bypassed / Anti-Double-EQ (${ts})`,
      `# 设备限定：${dev}`,
      `Device: ${dev}`,
      `Preamp: 0.0 dB`,
      ''
    ].join('\n');
  }

  const listeningSpl = opts.listeningSpl ?? 72;
  const sr = opts.sampleRate ?? 96000;
  const preamp = computeEffectivePreampDb(chain, sr, listeningSpl) + (opts.extraGainDb ?? 0);
  const bands = buildEffectiveBands(chain, listeningSpl);
  const lines: string[] = [
    `# ============================================================`,
    `# METEOR // TI — Moondrop Meteor × Moonriver 2:TI`,
    `# Profile: ${name}`,
    `# Updated: ${ts}`,
    `# ============================================================`,
    `Device: ${dev}`,
    `Preamp: ${preamp.toFixed(1)} dB`
  ];

  bands.forEach((b, idx) => {
    const fc = formatApoFreq(b.freq);
    const qStr = formatApoQ(b.q);
    const comment = b.label ? ` # ${b.label}` : '';
    if (b.type === 'LP' || b.type === 'HP') {
      lines.push(`Filter ${idx + 1}: ON ${b.type} Fc ${fc} Hz Q ${qStr}${comment}`);
    } else {
      lines.push(`Filter ${idx + 1}: ON ${b.type} Fc ${fc} Hz Gain ${formatApoGain(b.gain)} dB Q ${qStr}${comment}`);
    }
  });

  if (chain.crossfeed !== 'off') {
    const cf = CROSSFEED_SPECS[chain.crossfeed];
    const feedLin = chain.crossfeed === 'cmoy' ? 0.42 : chain.crossfeed === 'meier' ? 0.30 : 0.18;
    const directLin = 1 / (1 + feedLin * 0.55);
    const shelfGain = chain.crossfeed === 'cmoy' ? 3.0 : chain.crossfeed === 'meier' ? 2.1 : 1.3;
    lines.push('');
    lines.push(`# BS2B Crossfeed (${cf.label})`);
    lines.push(`Copy: CF_L=L CF_R=R`);
    lines.push(`Channel: CF_L CF_R`);
    lines.push(`Filter: ON LP Fc ${cf.fcut} Hz Q 0.71`);
    lines.push(`Channel: L R`);
    lines.push(`Filter: ON HSC Fc ${Math.round(cf.fcut * 1.1)} Hz Gain ${shelfGain.toFixed(1)} dB Q 0.71`);
    lines.push(`Copy: L=${directLin.toFixed(3)}*L+${feedLin.toFixed(3)}*CF_R R=${directLin.toFixed(3)}*R+${feedLin.toFixed(3)}*CF_L`);
    lines.push(`Channel: all`);
  }

  lines.push('');
  return lines.join('\n');
}

export function formatWaveletGraphicEq(chain: DspChain, listeningSpl = 72): string {
  const freqs = Array.from({ length: 127 }, (_, i) => +(20 * Math.pow(1000, i / 126)).toFixed(1));
  const bands = buildEffectiveBands(chain, listeningSpl);
  const resp = computeBandsResponseDb(bands, freqs, 96000);
  const pairs = freqs.map((f, i) => `${f} ${resp[i].toFixed(1)}`);
  return `GraphicEQ: ${pairs.join('; ')}`;
}

export function formatPowerampJson(chain: DspChain, name: string, listeningSpl = 72): string {
  const preamp = computeEffectivePreampDb(chain, 96000, listeningSpl);
  const bands = buildEffectiveBands(chain, listeningSpl);
  const typeMap: Record<FilterType, number> = { PK: 3, LSC: 4, HSC: 5, LP: 1, HP: 0 };
  const payload = [
    {
      name,
      preamp: +preamp.toFixed(2),
      parametric: true,
      bands: bands.map((b) => ({
        type: typeMap[b.type],
        channels: 0,
        frequency: Math.round(b.freq),
        q: +b.q.toFixed(2),
        gain: +b.gain.toFixed(2),
        color: 0
      }))
    }
  ];
  return JSON.stringify(payload, null, 2);
}

export function parseParametricEq(text: string): { preampDb: number | null; bands: EqBand[] } {
  const lines = text.split(/\r?\n/);
  let preampDb: number | null = null;
  const bands: EqBand[] = [];
  for (const raw of lines) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    if (/^(Copy|Channel)\s*:/i.test(line)) break;
    const pm = line.match(/^Preamp\s*:\s*([+-]?\d+(?:\.\d+)?)\s*dB/i);
    if (pm) {
      preampDb = parseFloat(pm[1]);
      continue;
    }
    const fm = line.match(/^Filter\s*\d*\s*:\s*(ON|OFF)\s+(PK|LSC|HSC|LS|HS|LP|HP)\s+Fc\s+(\d+(?:\.\d+)?)\s*Hz(?:\s+Gain\s+([+-]?\d+(?:\.\d+)?)\s*dB)?(?:\s+Q\s+(\d+(?:\.\d+)?))?/i);
    if (fm) {
      const enabled = fm[1].toUpperCase() === 'ON';
      let t = fm[2].toUpperCase();
      if (t === 'LS') t = 'LSC';
      if (t === 'HS') t = 'HSC';
      const freq = clamp(parseFloat(fm[3]), 20, 20000);
      const gain = fm[4] !== undefined ? clamp(parseFloat(fm[4]), -18, 18) : 0;
      const q = fm[5] !== undefined ? clamp(parseFloat(fm[5]), 0.25, 16) : 0.71;
      bands.push({
        id: `imp_${bands.length}_${Math.round(freq)}_${Math.random().toString(36).slice(2, 6)}`,
        enabled,
        type: t as FilterType,
        freq,
        gain,
        q
      });
    }
  }
  return { preampDb, bands };
}

export function parseFrCurve(text: string, targetFreqs: number[]): number[] | null {
  const pts: [number, number][] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('*') || line.startsWith('#')) continue;
    const parts = line.split(/[\s,;]+/);
    if (parts.length < 2) continue;
    const f = parseFloat(parts[0]);
    const g = parseFloat(parts[1]);
    if (Number.isFinite(f) && Number.isFinite(g) && f >= 5 && f <= 40000) {
      pts.push([f, g]);
    }
  }
  if (pts.length < 15) return null;
  pts.sort((a, b) => a[0] - b[0]);

  const interp = (f: number) => {
    if (f <= pts[0][0]) return pts[0][1];
    if (f >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
    let lo = 0;
    let hi = pts.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (pts[mid][0] <= f) lo = mid;
      else hi = mid;
    }
    const lf0 = Math.log(pts[lo][0]);
    const lf1 = Math.log(pts[hi][0]);
    const t = lf1 === lf0 ? 0 : (Math.log(f) - lf0) / (lf1 - lf0);
    return pts[lo][1] + t * (pts[hi][1] - pts[lo][1]);
  };
  const ref = interp(1000);
  return targetFreqs.map((f) => +(interp(f) - ref).toFixed(2));
}

export function cloneChain(chain: DspChain): DspChain {
  return {
    ...chain,
    bands: chain.bands.map((b) => ({ ...b }))
  };
}

export function validateUserBandLimit(bandCount: number): { ok: true } | { ok: false; message: string } {
  if (bandCount > MAX_USER_PEQ_BANDS) {
    return {
      ok: false,
      message: `自定义 PEQ 频段不能超过 ${MAX_USER_PEQ_BANDS} 段（当前 ${bandCount} 段），请先精简或合并频段。`
    };
  }
  return { ok: true };
}

export function tryAppendUserBand(
  chain: DspChain,
  band: EqBand
): { ok: true; chain: DspChain } | { ok: false; chain: DspChain; message: string } {
  if (chain.bands.length >= MAX_USER_PEQ_BANDS) {
    return {
      ok: false,
      chain,
      message: `自定义 PEQ 频段已达 ${MAX_USER_PEQ_BANDS} 段上限，请先删除或合并现有频段后再添加。`
    };
  }
  return {
    ok: true,
    chain: {
      ...chain,
      bands: [...chain.bands, band].sort((a, b) => a.freq - b.freq)
    }
  };
}
