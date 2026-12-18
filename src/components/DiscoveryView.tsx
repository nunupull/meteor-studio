import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  Pause,
  Play,
  PlusCircle,
  Radio,
  RotateCcw,
  ShieldAlert,
  SkipBack,
  SkipForward,
  Square,
  Trophy
} from 'lucide-react';
import { BLIND_DIMENSIONS, createFlatChain, synthesizeDiscoveryResult } from '../data/presets';
import { audioEngine } from '../dsp/audioEngine';
import { clamp, cloneChain, computeMatchedExtraGain } from '../dsp/biquad';
import type { DiscoveryResult, DspChain, EloEntry, OutputRouteMode, Preset, SystemMediaInfo, TrackItem } from '../types/audio';

export interface AuditionOverride {
  label: string;
  chain: DspChain;
  extraGainDb: number;
}

interface DiscoveryViewProps {
  presets: Preset[];
  tracks: TrackItem[];
  currentTrackId: string | null;
  systemMedia: SystemMediaInfo;
  routeMode: OutputRouteMode;
  apoReady: boolean;
  isPlaying: boolean;
  bypassed: boolean;
  sampleRate: number;
  eloRatings: Record<string, EloEntry>;
  history: DiscoveryResult[];
  onAuditionChange: (override: AuditionOverride | null) => void;
  onPlayTrack: (track: TrackItem, useCue?: boolean) => void;
  onTogglePlay: () => void;
  onMediaControl: (action: 'toggle' | 'play' | 'pause' | 'next' | 'prev') => void;
  onSwitchRoute: (mode: OutputRouteMode) => void;
  onToggleBypass: () => void;
  onSaveDiscoveryPreset: (result: DiscoveryResult) => void;
  onApplyPreset: (preset: Preset) => void;
  onUpdateElo: (next: Record<string, EloEntry>) => void;
  onAddNotchFilter: (freq: number, gainDb: number, q: number) => void;
  onNotify: (msg: string, kind?: 'ok' | 'warn' | 'danger') => void;
}

type LabTab = 'dna' | 'tournament' | 'sweep';
type DimId = 'subBass' | 'warmth' | 'vocal' | 'treble' | 'stage';

const CYCLE_MS = 4000;

const DIMENSION_TRACK_ID: Record<DimId, string> = {
  subBass: 'builtin_electronic',
  warmth: 'builtin_piano',
  vocal: 'builtin_vocal',
  treble: 'builtin_strings',
  stage: 'builtin_jazz'
};

const DIMENSION_CUES: Record<DimId, string[]> = {
  subBass: ['13mm 动圈', '底鼓', '贝斯'],
  warmth: ['140–280 Hz', '钢琴共鸣', '厚度'],
  vocal: ['2× 动铁', '女声质感', '口型'],
  treble: ['4× 平板', '小提琴', '空气感'],
  stage: ['BS2B', '头中效应', '近场聚合']
};

const DIMENSION_SHORT: Record<DimId, string> = {
  subBass: '次低频',
  warmth: '暖度',
  vocal: '人声',
  treble: '高频',
  stage: '声场'
};

const DIMENSION_GENRE: Record<DimId, string> = {
  subBass: '电子',
  warmth: '钢琴',
  vocal: '女声',
  treble: '弦乐',
  stage: '爵士'
};

const EqBars: React.FC = () => (
  <span className="eq-bars" aria-hidden="true">
    <span />
    <span />
    <span />
  </span>
);

const RadarChart: React.FC<{ dims: DiscoveryResult['dimensions'] }> = ({ dims }) => {
  const axes = [
    { key: 'subBass', label: '次低频', val: (dims.subBass + 1) / 2 },
    { key: 'warmth', label: '暖度', val: (dims.warmth + 1) / 2 },
    { key: 'vocal', label: '人声', val: (dims.vocal + 1) / 2 },
    { key: 'treble', label: '高频', val: (dims.treble + 1) / 2 },
    { key: 'stage', label: '声场', val: dims.stage }
  ];
  const cx = 145;
  const cy = 128;
  const maxR = 86;
  const pt = (i: number, r: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  };
  const poly = axes.map((ax, i) => pt(i, Math.max(0.12, ax.val) * maxR).map((v) => v.toFixed(1)).join(',')).join(' ');

  return (
    <svg viewBox="0 0 290 256" style={{ width: '100%', maxWidth: 280, height: 'auto' }}>
      {[0.25, 0.5, 0.75, 1].map((lvl) => (
        <polygon
          key={lvl}
          points={axes.map((_, i) => pt(i, lvl * maxR).map((v) => v.toFixed(1)).join(',')).join(' ')}
          fill="none"
          stroke={lvl === 0.5 ? 'rgba(17,20,26,0.28)' : 'rgba(17,20,26,0.1)'}
          strokeDasharray={lvl === 0.5 ? '3 3' : undefined}
        />
      ))}
      {axes.map((ax, i) => {
        const [x1, y1] = pt(i, maxR);
        const [lx, ly] = pt(i, maxR + 20);
        return (
          <g key={ax.key}>
            <line x1={cx} y1={cy} x2={x1} y2={y1} stroke="rgba(17,20,26,0.12)" />
            <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" fill="#14171c" fontSize="12" fontWeight="600">
              {ax.label}
            </text>
          </g>
        );
      })}
      <polygon points={poly} fill="rgba(28,88,208,0.12)" stroke="#1c58d0" strokeWidth="2.2" />
      {axes.map((ax, i) => {
        const [x, y] = pt(i, Math.max(0.12, ax.val) * maxR);
        return <circle key={ax.key} cx={x} cy={y} r={4.2} fill="#cf4223" stroke="#ffffff" strokeWidth={1.6} />;
      })}
    </svg>
  );
};

export const DiscoveryView: React.FC<DiscoveryViewProps> = ({
  presets,
  tracks,
  currentTrackId,
  systemMedia,
  routeMode,
  apoReady,
  isPlaying,
  bypassed,
  sampleRate,
  eloRatings,
  history,
  onAuditionChange,
  onPlayTrack,
  onTogglePlay,
  onMediaControl,
  onSwitchRoute,
  onToggleBypass,
  onSaveDiscoveryPreset,
  onApplyPreset,
  onUpdateElo,
  onAddNotchFilter,
  onNotify
}) => {
  const [tab, setTab] = useState<LabTab>('dna');
  const [matchLoudness, setMatchLoudness] = useState(true);
  const [autoSwitchTrack, setAutoSwitchTrack] = useState(true);
  const [autoCycle, setAutoCycle] = useState(true);

  // 1. 5-Dim Adaptive Blind DNA Test
  const [dnaRunning, setDnaRunning] = useState(false);
  const [dnaStepIdx, setDnaStepIdx] = useState(0);
  const [dnaRound, setDnaRound] = useState<0 | 1>(0);
  const [dnaLean, setDnaLean] = useState(0);
  const [dnaFlipped, setDnaFlipped] = useState(false);
  const [dnaActiveSide, setDnaActiveSide] = useState<'A' | 'B'>('A');
  const [dnaScores, setDnaScores] = useState<DiscoveryResult['dimensions']>({ subBass: 0, warmth: 0, vocal: 0, treble: 0, stage: 0 });
  const [dnaAccumChain, setDnaAccumChain] = useState<DspChain>(() => createFlatChain());
  const [dnaResult, setDnaResult] = useState<DiscoveryResult | null>(history[0] ?? null);

  // 2. Elo Tournament + Optional ABX
  const [poolIds, setPoolIds] = useState<string[]>(() =>
    presets
      .filter((p) => ['meteor-stock', 'sony-mellow-vocal', 'sony-mellow-pure', 'autoeq-sr-stock', 'meteor-refined', 'sub-bass-unlock', 'warm-analog', 'intimate-vocal'].includes(p.id))
      .map((p) => p.id)
  );
  const [matchPair, setMatchPair] = useState<{ left: Preset; right: Preset; xIsLeft: boolean } | null>(null);
  const [tourSide, setTourSide] = useState<'A' | 'B' | 'X'>('A');
  const [abxEnabled, setAbxEnabled] = useState(false);
  const [abxStats, setAbxStats] = useState({ correct: 0, total: 0, lastReveal: '' });
  const [matchReveal, setMatchReveal] = useState<string | null>(null);
  const [matchesPlayed, setMatchesPlayed] = useState(0);

  // 3. Ear-Canal Resonance Sweeper
  const [genMode, setGenMode] = useState<'off' | 'sine' | 'pink' | 'narrow'>('off');
  const [genFreq, setGenFreq] = useState(7400);
  const [genGainDb, setGenGainDb] = useState(-30);
  const [autoSweep, setAutoSweep] = useState(false);
  const [notchGain, setNotchGain] = useState(-2.5);
  const [notchQ, setNotchQ] = useState(5.5);
  const [markedPeaks, setMarkedPeaks] = useState<number[]>([]);
  const sweepDirRef = useRef(1);

  const currentDnaDef = BLIND_DIMENSIONS[dnaStepIdx];
  const dnaPair = useMemo(() => {
    if (!dnaRunning || !currentDnaDef) return null;
    return currentDnaDef.buildPair(dnaAccumChain, dnaRound, dnaLean);
  }, [dnaRunning, currentDnaDef, dnaAccumChain, dnaRound, dnaLean]);

  const useInternalAudio = routeMode === 'internal' || !apoReady;
  const effectivePlaying = useInternalAudio
    ? isPlaying
    : systemMedia.active
      ? systemMedia.status === 'Playing'
      : true;

  const findDimensionTrack = (dimId: DimId): TrackItem | null => {
    const exactId = DIMENSION_TRACK_ID[dimId];
    return (
      tracks.find((t) => t.id === exactId) ||
      tracks.find((t) => t.bestFor?.includes(dimId)) ||
      tracks[0] ||
      null
    );
  };

  const switchToDimensionTrack = (dimId: DimId, force: boolean, announce = false) => {
    if (!useInternalAudio) {
      if (systemMedia.active && systemMedia.status !== 'Playing') {
        onMediaControl('play');
      }
      return;
    }
    if (tracks.length === 0) return;
    if (routeMode === 'apo' && !apoReady) onSwitchRoute('internal');
    const target = findDimensionTrack(dimId);
    if (!target) return;
    if (force || autoSwitchTrack) {
      onPlayTrack(target, true);
      if (announce) onNotify(`${DIMENSION_SHORT[dimId]} → ${target.name}`, 'ok');
    } else if (!isPlaying) {
      const cur = tracks.find((t) => t.id === currentTrackId) || target;
      onPlayTrack(cur, true);
    }
  };

  // Sync DNA blind audition with TRUE preamp-inclusive loudness matching
  useEffect(() => {
    if (tab !== 'dna' || !dnaRunning || !dnaPair) return;
    const candA = dnaFlipped ? dnaPair.high : dnaPair.low;
    const candB = dnaFlipped ? dnaPair.low : dnaPair.high;
    const idx = dnaActiveSide === 'A' ? 0 : 1;
    const matched = computeMatchedExtraGain([{ chain: candA }, { chain: candB }], idx, sampleRate, 72);
    onAuditionChange({
      label: `盲测 ${dnaActiveSide}`,
      chain: idx === 0 ? candA : candB,
      extraGainDb: matchLoudness ? matched.extraDb : 0
    });
  }, [tab, dnaRunning, dnaPair, dnaFlipped, dnaActiveSide, matchLoudness, sampleRate, onAuditionChange]);

  // Sync Tournament blind audition with TRUE preamp-inclusive loudness matching
  useEffect(() => {
    if (tab !== 'tournament' || !matchPair) return;
    const pickLeft = tourSide === 'A' || (tourSide === 'X' && matchPair.xIsLeft);
    const idx = pickLeft ? 0 : 1;
    const matched = computeMatchedExtraGain([{ chain: matchPair.left.chain }, { chain: matchPair.right.chain }], idx, sampleRate, 72);
    onAuditionChange({
      label: `锦标赛 ${tourSide}`,
      chain: pickLeft ? matchPair.left.chain : matchPair.right.chain,
      extraGainDb: matchLoudness ? matched.extraDb : 0
    });
  }, [tab, matchPair, tourSide, matchLoudness, sampleRate, onAuditionChange]);

  // Auto-alternate A <-> B every 4s while playing so users immediately hear the contrast
  const dnaCycling = tab === 'dna' && dnaRunning && autoCycle && effectivePlaying;
  useEffect(() => {
    if (!dnaCycling) return;
    const id = window.setTimeout(() => {
      setDnaActiveSide((s) => (s === 'A' ? 'B' : 'A'));
    }, CYCLE_MS);
    return () => window.clearTimeout(id);
  }, [dnaCycling, dnaActiveSide, dnaStepIdx, dnaRound]);

  const tourCycling = tab === 'tournament' && Boolean(matchPair) && autoCycle && !abxEnabled && effectivePlaying;
  useEffect(() => {
    if (!tourCycling) return;
    const id = window.setTimeout(() => {
      setTourSide((s) => (s === 'A' ? 'B' : 'A'));
    }, CYCLE_MS);
    return () => window.clearTimeout(id);
  }, [tourCycling, tourSide, matchPair]);

  // Clear audition & generator when leaving tab/component
  useEffect(() => {
    if (tab !== 'dna' && tab !== 'tournament') onAuditionChange(null);
    if (tab === 'dna' && !dnaRunning) onAuditionChange(null);
    if (tab === 'tournament' && !matchPair) onAuditionChange(null);
    if (tab !== 'sweep') {
      setAutoSweep(false);
      setGenMode('off');
      audioEngine.setGenerator({ mode: 'off', freq: genFreq, gainDb: genGainDb });
    }
  }, [tab, dnaRunning, matchPair, onAuditionChange]);

  useEffect(() => {
    return () => {
      onAuditionChange(null);
      audioEngine.setGenerator({ mode: 'off', freq: 7400, gainDb: -32 });
    };
  }, [onAuditionChange]);

  // Manual keyboard shortcuts A / B (hand control to user immediately)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (tab === 'dna' && dnaRunning) {
        if (e.key === 'a' || e.key === 'A' || e.key === '1') { setAutoCycle(false); setDnaActiveSide('A'); }
        if (e.key === 'b' || e.key === 'B' || e.key === '2') { setAutoCycle(false); setDnaActiveSide('B'); }
      } else if (tab === 'tournament' && matchPair) {
        if (e.key === 'a' || e.key === 'A' || e.key === '1') { setAutoCycle(false); setTourSide('A'); }
        if (e.key === 'b' || e.key === 'B' || e.key === '2') { setAutoCycle(false); setTourSide('B'); }
        if (abxEnabled && (e.key === 'x' || e.key === 'X' || e.key === '3')) { setAutoCycle(false); setTourSide('X'); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, dnaRunning, matchPair, abxEnabled]);

  useEffect(() => {
    if (tab === 'sweep') {
      audioEngine.setGenerator({ mode: genMode, freq: genFreq, gainDb: genGainDb });
    }
  }, [tab, genMode, genFreq, genGainDb]);

  useEffect(() => {
    if (!autoSweep || genMode === 'off') return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setGenFreq((prev) => {
        const logF = Math.log10(clamp(prev, 4000, 11500));
        const speed = 0.048 * sweepDirRef.current;
        let nextLog = logF + speed * dt;
        if (nextLog >= Math.log10(11500)) {
          nextLog = Math.log10(11500);
          sweepDirRef.current = -1;
        } else if (nextLog <= Math.log10(4000)) {
          nextLog = Math.log10(4000);
          sweepDirRef.current = 1;
        }
        return Math.round(Math.pow(10, nextLog));
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [autoSweep, genMode]);

  const startDnaTest = () => {
    setDnaRunning(true);
    setDnaStepIdx(0);
    setDnaRound(0);
    setDnaLean(0);
    setDnaFlipped(Math.random() > 0.5);
    setDnaActiveSide('A');
    setAutoCycle(true);
    setDnaScores({ subBass: 0, warmth: 0, vocal: 0, treble: 0, stage: 0 });
    const base = createFlatChain();
    base.bands = [];
    setDnaAccumChain(base);
    setDnaResult(null);
    switchToDimensionTrack('subBass', true, true);
  };

  const voteDna = (choice: 'A' | 'B' | 'tie') => {
    if (!dnaPair || !currentDnaDef) return;
    let chosenVal: number;
    if (choice === 'tie') {
      chosenVal = (dnaPair.lowVal + dnaPair.highVal) / 2;
    } else {
      const pickedHigh = (choice === 'A' && dnaFlipped) || (choice === 'B' && !dnaFlipped);
      chosenVal = pickedHigh ? dnaPair.highVal : dnaPair.lowVal;
    }

    if (dnaRound === 0) {
      setDnaLean(chosenVal);
      setDnaRound(1);
      setDnaFlipped(Math.random() > 0.5);
      setDnaActiveSide('A');
      setAutoCycle(true);
      return;
    }

    const nextScores = { ...dnaScores, [currentDnaDef.id]: +chosenVal.toFixed(2) };
    setDnaScores(nextScores);
    const tempRes = synthesizeDiscoveryResult(nextScores);
    setDnaAccumChain(cloneChain(tempRes.chain));

    if (dnaStepIdx + 1 < BLIND_DIMENSIONS.length) {
      const nextIdx = dnaStepIdx + 1;
      const nextDim = BLIND_DIMENSIONS[nextIdx];
      setDnaStepIdx(nextIdx);
      setDnaRound(0);
      setDnaLean(0);
      setDnaFlipped(Math.random() > 0.5);
      setDnaActiveSide('A');
      setAutoCycle(true);
      switchToDimensionTrack(nextDim.id, false, true);
    } else {
      const finalRes = synthesizeDiscoveryResult(nextScores);
      setDnaResult(finalRes);
      setDnaRunning(false);
      onAuditionChange(null);
      onNotify('盲测完成，已合成专属调音', 'ok');
    }
  };

  const drawNextMatch = (ids = poolIds, ensurePlay = false) => {
    const candidates = presets.filter((p) => ids.includes(p.id));
    if (candidates.length < 2) {
      onNotify('至少选择 2 套方案', 'warn');
      return;
    }
    const sorted = [...candidates].sort((a, b) => {
      const ea = eloRatings[a.id];
      const eb = eloRatings[b.id];
      const ga = ea ? ea.wins + ea.losses + ea.ties : 0;
      const gb = eb ? eb.wins + eb.losses + eb.ties : 0;
      return ga - gb + (Math.random() - 0.5) * 1.6;
    });
    setMatchPair({ left: sorted[0], right: sorted[1], xIsLeft: Math.random() > 0.5 });
    setTourSide('A');
    setMatchReveal(null);
    if (ensurePlay) {
      if (!useInternalAudio) {
        if (systemMedia.active && systemMedia.status !== 'Playing') onMediaControl('play');
      } else if (!isPlaying && tracks.length > 0) {
        if (routeMode === 'apo' && !apoReady) onSwitchRoute('internal');
        const cur = tracks.find((t) => t.id === currentTrackId) || tracks[0];
        onPlayTrack(cur, true);
      }
    }
  };

  const voteTournament = (scoreA: number) => {
    if (!matchPair) return;
    const K = 28;
    const rA = eloRatings[matchPair.left.id] || { presetId: matchPair.left.id, rating: 1500, wins: 0, losses: 0, ties: 0 };
    const rB = eloRatings[matchPair.right.id] || { presetId: matchPair.right.id, rating: 1500, wins: 0, losses: 0, ties: 0 };
    const expA = 1 / (1 + Math.pow(10, (rB.rating - rA.rating) / 400));
    const nextA: EloEntry = {
      ...rA,
      rating: Math.round(rA.rating + K * (scoreA - expA)),
      wins: rA.wins + (scoreA > 0.5 ? 1 : 0),
      losses: rA.losses + (scoreA < 0.5 ? 1 : 0),
      ties: rA.ties + (scoreA === 0.5 ? 1 : 0)
    };
    const nextB: EloEntry = {
      ...rB,
      rating: Math.round(rB.rating + K * (1 - scoreA - (1 - expA))),
      wins: rB.wins + (scoreA < 0.5 ? 1 : 0),
      losses: rB.losses + (scoreA > 0.5 ? 1 : 0),
      ties: rB.ties + (scoreA === 0.5 ? 1 : 0)
    };
    onUpdateElo({ ...eloRatings, [matchPair.left.id]: nextA, [matchPair.right.id]: nextB });
    setMatchesPlayed((n) => n + 1);
    setMatchReveal(`α ${matchPair.left.name} (${nextA.rating - rA.rating >= 0 ? '+' : ''}${nextA.rating - rA.rating})  /  β ${matchPair.right.name} (${nextB.rating - rB.rating >= 0 ? '+' : ''}${nextB.rating - rB.rating})`);
    drawNextMatch(poolIds, false);
  };

  const guessAbx = (guessLeft: boolean) => {
    if (!matchPair) return;
    const ok = guessLeft === matchPair.xIsLeft;
    setAbxStats((s) => ({
      correct: s.correct + (ok ? 1 : 0),
      total: s.total + 1,
      lastReveal: ok ? '命中' : `X = ${matchPair.xIsLeft ? 'α' : 'β'}`
    }));
    setMatchPair({ ...matchPair, xIsLeft: Math.random() > 0.5 });
  };

  const leaderboard = useMemo(() => {
    return presets
      .filter((p) => poolIds.includes(p.id) || eloRatings[p.id])
      .map((p) => ({
        preset: p,
        elo: eloRatings[p.id] || { presetId: p.id, rating: 1500, wins: 0, losses: 0, ties: 0 }
      }))
      .sort((a, b) => b.elo.rating - a.elo.rating);
  }, [presets, poolIds, eloRatings]);

  const freqSliderNorm = (Math.log10(clamp(genFreq, 20, 18000)) - Math.log10(20)) / (Math.log10(18000) - Math.log10(20));

  return (
    <div className="scroll-view">
      <div className="hero-header">
        <div className="eq-toolbar-group">
          <h2 className="hero-title">寻音盲测</h2>
          <div className="seg" style={{ marginLeft: 8 }}>
            <button className={`seg-btn ${tab === 'dna' ? 'active-ink' : ''}`} onClick={() => setTab('dna')}>
              偏好盲测
            </button>
            <button className={`seg-btn ${tab === 'tournament' ? 'active-optic' : ''}`} onClick={() => setTab('tournament')}>
              Elo 锦标赛
            </button>
            <button className={`seg-btn ${tab === 'sweep' ? 'active-ink' : ''}`} onClick={() => setTab('sweep')}>
              共振扫频
            </button>
          </div>
        </div>

        {tab !== 'sweep' && (
          <div className="eq-toolbar-group" style={{ gap: 14 }}>
            <div className="toggle-row" onClick={() => setAutoCycle((v) => !v)}>
              <span>自动交替 A↔B</span>
              <span className={`switch signal ${autoCycle ? 'on' : ''}`} />
            </div>
            {tab === 'dna' && useInternalAudio && (
              <div className="toggle-row" onClick={() => setAutoSwitchTrack((v) => !v)}>
                <span>自动切歌</span>
                <span className={`switch ${autoSwitchTrack ? 'on' : ''}`} />
              </div>
            )}
            <div className="toggle-row" onClick={() => setMatchLoudness((v) => !v)}>
              <span>响度匹配</span>
              <span className={`switch optic ${matchLoudness ? 'on' : ''}`} />
            </div>
          </div>
        )}
      </div>

      {tab !== 'sweep' && routeMode === 'apo' && !apoReady && (
        <div className="check-item warn" style={{ marginBottom: 14 }}>
          <ShieldAlert size={16} color="var(--warn)" style={{ flexShrink: 0 }} />
          <div style={{ fontSize: 12.5, fontWeight: 500, flex: 1 }}>
            未挂载 Equalizer APO，点击开始将自动切换至内置试听引擎
          </div>
        </div>
      )}

      {tab !== 'sweep' && !useInternalAudio && (
        <div
          className="panel"
          style={{
            padding: '10px 14px',
            marginBottom: 14,
            display: 'flex',
            alignItems: 'center',
            gap: 10
          }}
        >
          <button
            className="btn btn-sm btn-primary btn-icon"
            onClick={() => onMediaControl('toggle')}
            disabled={!systemMedia.active}
            title={systemMedia.status === 'Playing' ? '暂停' : '播放'}
          >
            {systemMedia.status === 'Playing' ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" style={{ marginLeft: 1 }} />}
          </button>
          <button className="btn btn-sm btn-ghost btn-icon" onClick={() => onMediaControl('prev')} disabled={!systemMedia.active}>
            <SkipBack size={13} />
          </button>
          <button className="btn btn-sm btn-ghost btn-icon" onClick={() => onMediaControl('next')} disabled={!systemMedia.active}>
            <SkipForward size={13} />
          </button>

          <span className={`tag ${systemMedia.status === 'Playing' ? 'signal' : 'optic'}`} style={{ gap: 5 }}>
            {systemMedia.status === 'Playing' ? <EqBars /> : <Radio size={11} />}
            {systemMedia.active ? systemMedia.appName : '全局跟随'}
          </span>

          <div style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {systemMedia.active && systemMedia.title
              ? `${systemMedia.title}${systemMedia.artist ? ` — ${systemMedia.artist}` : ''}`
              : '在浏览器 / B站 / 网易云 / QQ音乐播放任意歌曲即可实时盲测'}
          </div>

          <button className="btn btn-sm" onClick={() => onSwitchRoute('internal')}>
            换内置曲
          </button>
        </div>
      )}

      {tab !== 'sweep' && useInternalAudio && tracks.length > 0 && (
        <div
          className="panel"
          style={{
            padding: '8px 12px',
            marginBottom: 14,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap'
          }}
        >
          <button className="btn btn-sm btn-primary btn-icon" onClick={onTogglePlay} title={isPlaying ? '暂停' : '播放'}>
            {isPlaying ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" style={{ marginLeft: 1 }} />}
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', flex: 1 }}>
            {tracks.slice(0, 6).map((t) => {
              const active = t.id === currentTrackId;
              return (
                <button
                  key={t.id}
                  className={`btn btn-sm ${active ? 'btn-optic-soft' : ''}`}
                  onClick={() => {
                    if (routeMode === 'apo' && !apoReady) onSwitchRoute('internal');
                    onPlayTrack(t, true);
                  }}
                  title={t.license ? `${t.name} · ${t.artist} (${t.license})` : t.name}
                  style={{ gap: 6 }}
                >
                  {active && isPlaying && <EqBars />}
                  {t.genre ? `${t.genre} · ` : ''}{t.name}
                </button>
              );
            })}
          </div>
          {apoReady && (
            <button className="btn btn-sm btn-optic" onClick={() => onSwitchRoute('apo')}>
              <Radio size={12} /> 跟随{systemMedia.active ? systemMedia.appName : '网页歌曲'}
            </button>
          )}
        </div>
      )}

      {/* ==================== TAB 1: 5-DIM DNA BLIND TEST ==================== */}
      {tab === 'dna' && (
        <div className="panel" style={{ padding: 26 }}>
          {!dnaRunning && !dnaResult && (
            <div style={{ textAlign: 'center', padding: '26px 12px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22 }}>
              <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em' }}>找出最适合你的 Meteor 调音</div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                {BLIND_DIMENSIONS.map((d, i) => (
                  <React.Fragment key={d.id}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        padding: '8px 14px',
                        borderRadius: 99,
                        background: 'var(--bg-optic)',
                        border: '1px solid var(--line-med)',
                        fontSize: 12.5,
                        fontWeight: 600
                      }}
                    >
                      <span className="mono" style={{ color: 'var(--signal)', fontSize: 11 }}>{i + 1}</span>
                      <span>{DIMENSION_SHORT[d.id]}</span>
                      {useInternalAudio && <span className="tag" style={{ fontSize: 10, padding: '0 6px' }}>{DIMENSION_GENRE[d.id]}</span>}
                    </div>
                    {i < BLIND_DIMENSIONS.length - 1 && <ArrowRight size={14} color="var(--text-muted)" />}
                  </React.Fragment>
                ))}
              </div>

              <button className="btn btn-primary btn-lg" onClick={startDnaTest}>
                <Play size={14} fill="currentColor" /> 开始 10 轮盲测
              </button>
            </div>
          )}

          {dnaRunning && currentDnaDef && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {BLIND_DIMENSIONS.map((d, idx) => (
                    <span
                      key={d.id}
                      className={`tag ${idx === dnaStepIdx ? 'ink' : idx < dnaStepIdx ? 'ok' : ''}`}
                    >
                      {DIMENSION_SHORT[d.id]}
                    </span>
                  ))}
                </div>
                <span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                  {dnaStepIdx * 2 + dnaRound + 1} / {BLIND_DIMENSIONS.length * 2}
                </span>
              </div>
              <div className="progress-bar" style={{ marginBottom: 22 }}>
                <div className="progress-fill" style={{ width: `${((dnaStepIdx * 2 + dnaRound) / (BLIND_DIMENSIONS.length * 2)) * 100}%` }} />
              </div>

              <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                <div style={{ fontSize: 21, fontWeight: 700 }}>{currentDnaDef.title}</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {(DIMENSION_CUES[currentDnaDef.id] || []).map((c) => (
                    <span key={c} className="tag">{c}</span>
                  ))}
                </div>
              </div>

              <div className="blind-stage">
                <div
                  className={`blind-card ${dnaActiveSide === 'A' ? 'active-a' : ''}`}
                  onClick={() => { setAutoCycle(false); setDnaActiveSide('A'); }}
                >
                  <span className="keycap">A</span>
                  {dnaActiveSide === 'A' && effectivePlaying ? (
                    <span style={{ color: 'var(--signal)' }}><EqBars /></span>
                  ) : (
                    <div className="blind-led" />
                  )}
                  <div className="blind-letter" style={{ color: dnaActiveSide === 'A' ? 'var(--signal)' : 'var(--text-primary)' }}>A</div>
                  {dnaCycling && dnaActiveSide === 'A' && (
                    <div
                      key={`sw-a-${dnaStepIdx}-${dnaRound}`}
                      className="blind-sweep"
                      style={{ background: 'var(--signal)', animationDuration: `${CYCLE_MS}ms` }}
                    />
                  )}
                </div>

                <div
                  className={`blind-card ${dnaActiveSide === 'B' ? 'active-b' : ''}`}
                  onClick={() => { setAutoCycle(false); setDnaActiveSide('B'); }}
                >
                  <span className="keycap">B</span>
                  {dnaActiveSide === 'B' && effectivePlaying ? (
                    <span style={{ color: 'var(--optic)' }}><EqBars /></span>
                  ) : (
                    <div className="blind-led" />
                  )}
                  <div className="blind-letter" style={{ color: dnaActiveSide === 'B' ? 'var(--optic)' : 'var(--text-primary)' }}>B</div>
                  {dnaCycling && dnaActiveSide === 'B' && (
                    <div
                      key={`sw-b-${dnaStepIdx}-${dnaRound}`}
                      className="blind-sweep"
                      style={{ background: 'var(--optic)', animationDuration: `${CYCLE_MS}ms` }}
                    />
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
                <button className="btn btn-signal btn-lg" onClick={() => voteDna('A')}>
                  <CheckCircle2 size={15} /> 选择 A
                </button>
                <button className="btn btn-lg" onClick={() => voteDna('tie')}>
                  折中
                </button>
                <button className="btn btn-optic btn-lg" onClick={() => voteDna('B')}>
                  <CheckCircle2 size={15} /> 选择 B
                </button>
                <button className="btn btn-ghost btn-lg" onClick={() => { setDnaRunning(false); onAuditionChange(null); }}>
                  退出
                </button>
              </div>
            </div>
          )}

          {!dnaRunning && dnaResult && (
            <div style={{ display: 'grid', gridTemplateColumns: '290px minmax(0, 1fr)', gap: 28, alignItems: 'center' }}>
              <div style={{ display: 'grid', placeItems: 'center', background: 'var(--bg-optic)', borderRadius: 12, padding: 14, border: '1px solid var(--line-med)' }}>
                <RadarChart dims={dnaResult.dimensions} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ fontSize: 20, fontWeight: 700 }}>{dnaResult.presetName}</div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
                  {BLIND_DIMENSIONS.map((d) => {
                    const raw = dnaResult.dimensions[d.id];
                    const pct = Math.round(raw * 100);
                    return (
                      <div key={d.id} className="stat-tile-inset">
                        <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>{DIMENSION_SHORT[d.id]}</span>
                        <span className="mono" style={{ fontSize: 17, fontWeight: 700, color: raw >= 0 ? 'var(--signal)' : 'var(--optic)' }}>
                          {d.id === 'stage' ? `${pct}%` : `${pct > 0 ? '+' : ''}${pct}%`}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button className="btn btn-primary btn-lg" onClick={() => onSaveDiscoveryPreset(dnaResult)}>
                    <CheckCircle2 size={15} /> 保存并应用
                  </button>
                  <button className="btn btn-lg" onClick={startDnaTest}>
                    <RotateCcw size={14} /> 重测
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: ELO TOURNAMENT ==================== */}
      {tab === 'tournament' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.35fr) minmax(270px, 0.9fr)', gap: 14 }}>
          <div className="panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div className="panel-title">
                <Trophy size={15} color="var(--signal)" /> 对决
                <span className="tag mono">{matchesPlayed}</span>
              </div>
              <div className="toggle-row" onClick={() => setAbxEnabled((v) => !v)}>
                <span>ABX 验证</span>
                <span className={`switch ${abxEnabled ? 'on' : ''}`} />
              </div>
            </div>

            {!matchPair ? (
              <div style={{ textAlign: 'center', padding: '24px 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center', maxWidth: 560 }}>
                  {presets.map((p) => {
                    const checked = poolIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        className={`btn btn-sm ${checked ? 'btn-primary' : ''}`}
                        onClick={() => setPoolIds((ids) => (checked ? ids.filter((x) => x !== p.id) : [...ids, p.id]))}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>
                <button className="btn btn-primary btn-lg" onClick={() => drawNextMatch(poolIds, true)}>
                  <Play size={14} fill="currentColor" /> 开始 ({poolIds.length})
                </button>
              </div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: abxEnabled ? '1fr 1fr 1fr' : '1fr 1fr', gap: 12 }}>
                  <div
                    className={`blind-card ${tourSide === 'A' ? 'active-a' : ''}`}
                    style={{ height: 150 }}
                    onClick={() => { setAutoCycle(false); setTourSide('A'); }}
                  >
                    <span className="keycap">A</span>
                    {tourSide === 'A' && effectivePlaying ? <span style={{ color: 'var(--signal)' }}><EqBars /></span> : <div className="blind-led" />}
                    <div className="blind-letter" style={{ fontSize: 44, color: tourSide === 'A' ? 'var(--signal)' : 'var(--text-primary)' }}>α</div>
                    {tourCycling && tourSide === 'A' && (
                      <div key={`ts-a-${matchesPlayed}`} className="blind-sweep" style={{ background: 'var(--signal)', animationDuration: `${CYCLE_MS}ms` }} />
                    )}
                  </div>
                  <div
                    className={`blind-card ${tourSide === 'B' ? 'active-b' : ''}`}
                    style={{ height: 150 }}
                    onClick={() => { setAutoCycle(false); setTourSide('B'); }}
                  >
                    <span className="keycap">B</span>
                    {tourSide === 'B' && effectivePlaying ? <span style={{ color: 'var(--optic)' }}><EqBars /></span> : <div className="blind-led" />}
                    <div className="blind-letter" style={{ fontSize: 44, color: tourSide === 'B' ? 'var(--optic)' : 'var(--text-primary)' }}>β</div>
                    {tourCycling && tourSide === 'B' && (
                      <div key={`ts-b-${matchesPlayed}`} className="blind-sweep" style={{ background: 'var(--optic)', animationDuration: `${CYCLE_MS}ms` }} />
                    )}
                  </div>
                  {abxEnabled && (
                    <div
                      className={`blind-card ${tourSide === 'X' ? 'active-x' : ''}`}
                      style={{ height: 150 }}
                      onClick={() => { setAutoCycle(false); setTourSide('X'); }}
                    >
                      <span className="keycap">X</span>
                      {tourSide === 'X' && effectivePlaying ? <EqBars /> : <div className="blind-led" />}
                      <div className="blind-letter" style={{ fontSize: 44 }}>X</div>
                    </div>
                  )}
                </div>

                {abxEnabled && (
                  <div className="check-item" style={{ justifyContent: 'space-between' }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span>ABX</span>
                      <span className="mono">{abxStats.correct} / {abxStats.total}</span>
                      {abxStats.lastReveal && <span className="tag signal">{abxStats.lastReveal}</span>}
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-sm btn-signal" onClick={() => guessAbx(true)}>X = α</button>
                      <button className="btn btn-sm btn-optic" onClick={() => guessAbx(false)}>X = β</button>
                    </div>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(68px, 1fr))', gap: 6 }}>
                  <button className="btn btn-signal" style={{ fontSize: 11.5, padding: '0 6px' }} onClick={() => voteTournament(1)}>α 胜</button>
                  <button className="btn" style={{ fontSize: 11.5, padding: '0 6px' }} onClick={() => voteTournament(0.72)}>略偏 α</button>
                  <button className="btn" style={{ fontSize: 11.5, padding: '0 6px' }} onClick={() => voteTournament(0.5)}>平</button>
                  <button className="btn" style={{ fontSize: 11.5, padding: '0 6px' }} onClick={() => voteTournament(0.28)}>略偏 β</button>
                  <button className="btn btn-optic" style={{ fontSize: 11.5, padding: '0 6px' }} onClick={() => voteTournament(0)}>β 胜</button>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button className="btn btn-sm btn-ghost" onClick={() => setMatchReveal(`α = ${matchPair.left.name}  /  β = ${matchPair.right.name}`)}>
                    <Eye size={12} /> 揭晓
                  </button>
                  <button className="btn btn-sm" onClick={() => { setMatchPair(null); onAuditionChange(null); }}>
                    调整名单
                  </button>
                </div>
              </>
            )}

            {matchReveal && (
              <div className="mono" style={{ fontSize: 11.5, fontWeight: 600, background: 'var(--bg-optic)', padding: '9px 12px', borderRadius: 7, border: '1px solid var(--line-med)' }}>
                {matchReveal}
              </div>
            )}
          </div>

          <div className="panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="panel-title">Elo 排行</span>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  onUpdateElo({});
                  setMatchesPlayed(0);
                  onNotify('已重置排行', 'ok');
                }}
              >
                <RotateCcw size={11} /> 重置
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 420, overflowY: 'auto' }}>
              {leaderboard.map((row, idx) => (
                <div
                  key={row.preset.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 7,
                    background: idx === 0 && row.elo.wins > 0 ? '#fdf6f4' : 'var(--bg-optic)',
                    border: `1px solid ${idx === 0 && row.elo.wins > 0 ? 'rgba(207,66,35,0.34)' : 'var(--line-subtle)'}`
                  }}
                >
                  <span className="mono" style={{ width: 22, fontWeight: 700, color: idx === 0 ? 'var(--signal)' : 'var(--text-secondary)' }}>
                    {idx + 1}
                  </span>
                  <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {row.preset.name}
                  </div>
                  <span className="mono" style={{ fontWeight: 700, fontSize: 13 }}>
                    {row.elo.rating}
                  </span>
                  <button className="btn btn-sm" style={{ height: 23, padding: '0 8px' }} onClick={() => onApplyPreset(row.preset)}>
                    应用
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: EAR-CANAL RESONANCE SWEEPER ==================== */}
      {tab === 'sweep' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.55fr) 280px', gap: 14 }}>
          <div className="panel" style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 18, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ whiteSpace: 'nowrap' }}>
                <span className="mono" style={{ fontSize: 44, fontWeight: 700, color: genMode === 'off' ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                  {genFreq >= 1000 ? (genFreq / 1000).toFixed(2) : genFreq}
                </span>
                <span className="mono" style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-secondary)', marginLeft: 6 }}>
                  {genFreq >= 1000 ? 'kHz' : 'Hz'}
                </span>
              </div>
              <div className="seg" style={{ flexWrap: 'wrap' }}>
                <button className={`seg-btn ${genMode === 'off' ? 'active-ink' : ''}`} onClick={() => { setGenMode('off'); setAutoSweep(false); }}>
                  <Square size={10} style={{ marginRight: 4 }} /> 停
                </button>
                <button className={`seg-btn ${genMode === 'sine' ? 'active-signal' : ''}`} onClick={() => setGenMode('sine')}>
                  正弦
                </button>
                <button className={`seg-btn ${genMode === 'narrow' ? 'active-optic' : ''}`} onClick={() => setGenMode('narrow')}>
                  窄带
                </button>
                <button className={`seg-btn ${genMode === 'pink' ? 'active-optic' : ''}`} onClick={() => setGenMode('pink')}>
                  粉红
                </button>
              </div>
            </div>

            <div>
              <input
                type="range"
                className="slider signal"
                min={0}
                max={1}
                step={0.001}
                value={freqSliderNorm}
                onChange={(e) => {
                  setAutoSweep(false);
                  const f = 20 * Math.pow(18000 / 20, Number(e.target.value));
                  setGenFreq(Math.round(f));
                }}
              />
              <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, fontWeight: 500, color: 'var(--text-secondary)', marginTop: 8 }}>
                {[20, 60, 200, 1000, 3000, 6000, 8000, 12000, 18000].map((f) => (
                  <span key={f} style={{ cursor: 'pointer' }} onClick={() => setGenFreq(f)}>
                    {f >= 1000 ? `${f / 1000}k` : f}
                  </span>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                className={`btn btn-sm ${autoSweep ? 'btn-optic' : 'btn-primary'}`}
                onClick={() => {
                  if (genMode === 'off') setGenMode('sine');
                  if (genFreq < 4000 || genFreq > 11500) setGenFreq(4000);
                  setAutoSweep((v) => !v);
                }}
              >
                {autoSweep ? '暂停扫频' : '自动扫频 4k–11.5k'}
              </button>
              {[6000, 7000, 7500, 8000, 8800, 9600].map((f) => (
                <button key={f} className={`btn btn-sm ${Math.abs(genFreq - f) < 60 ? 'btn-optic-soft' : ''}`} onClick={() => setGenFreq(f)}>
                  {(f / 1000).toFixed(1)}k
                </button>
              ))}
              <button className={`btn btn-sm ${bypassed ? 'btn-signal' : ''}`} style={{ marginLeft: 'auto' }} onClick={onToggleBypass}>
                {bypassed ? 'EQ 已直通' : 'EQ 生效'}
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>电平</span>
              <input
                type="range"
                className="slider optic"
                min={-48}
                max={-14}
                step={1}
                value={genGainDb}
                onChange={(e) => setGenGainDb(Number(e.target.value))}
              />
              <span className="mono" style={{ minWidth: 74, textAlign: 'right', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>{genGainDb} dBFS</span>
            </div>
          </div>

          <div className="panel" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="rack-label">
              <span>陷波滤波器</span>
              <span className="mono" style={{ color: 'var(--signal)' }}>{genFreq} Hz</span>
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 500, marginBottom: 6 }}>
                <span>深度</span>
                <span className="mono">{notchGain.toFixed(1)} dB</span>
              </div>
              <input type="range" className="slider signal" min={-8} max={-0.5} step={0.1} value={notchGain} onChange={(e) => setNotchGain(Number(e.target.value))} />
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 500, marginBottom: 6 }}>
                <span>Q</span>
                <span className="mono">{notchQ.toFixed(1)}</span>
              </div>
              <input type="range" className="slider optic" min={2.0} max={10.0} step={0.1} value={notchQ} onChange={(e) => setNotchQ(Number(e.target.value))} />
            </div>

            <button
              className="btn btn-primary btn-lg"
              onClick={() => {
                onAddNotchFilter(genFreq, notchGain, notchQ);
                setMarkedPeaks((p) => [...p, genFreq]);
              }}
            >
              <PlusCircle size={15} /> 添加陷波
            </button>

            {markedPeaks.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {markedPeaks.map((f, i) => (
                  <span key={`${f}-${i}`} className="tag signal mono">{f} Hz</span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
