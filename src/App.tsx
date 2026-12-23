import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Cpu,
  Disc3,
  Layers,
  Minus,
  SlidersHorizontal,
  Sparkles,
  Square,
  X
} from 'lucide-react';
import {
  controlSystemMedia,
  getCachedHardware,
  getSystemMedia,
  loadPersistedState,
  openTextFile,
  readLocalCachedScan,
  savePersistedState,
  scanHardware,
  windowControls,
  writeApoConfig
} from './bridge/native';
import { ConsoleView } from './components/ConsoleView';
import { DiscoveryView, type AuditionOverride } from './components/DiscoveryView';
import { HardwareView } from './components/HardwareView';
import { MetersView } from './components/MetersView';
import { PresetsView } from './components/PresetsView';
import { TransportBar } from './components/TransportBar';
import curvesRaw from './data/curves.json';
import { BUILTIN_PRESETS, createFlatChain } from './data/presets';
import { BUILTIN_TRACKS } from './data/tracks';
import { audioEngine, type OutputDeviceOption } from './dsp/audioEngine';
import { createVisibilityAwareInterval } from './dsp/frameScheduler';
import {
  PLUG_SPECS,
  buildEffectiveBands,
  cloneChain,
  computeBandsResponseDb,
  computeEffectivePreampDb,
  computeMatchedExtraGain,
  computeSplMetrics,
  formatEqualizerApo,
  tryAppendUserBand
} from './dsp/biquad';
import {
  attemptSwitchRouteMode,
  evaluateApoReadiness,
  isApoReady,
  parseImportedFileText
} from './dsp/routeMode';
import type {
  CurveDataset,
  CurvesFile,
  DiscoveryResult,
  DspChain,
  EloEntry,
  HardwareScan,
  NavTab,
  OutputRouteMode,
  PersistedState,
  Preset,
  RigSettings,
  SlotId,
  SystemMediaInfo,
  TrackItem
} from './types/audio';

const curves = curvesRaw as CurvesFile;

const DEFAULT_RIG: RigSettings = {
  plug: 'bal44_hi',
  sensitivityDbVrms: 120,
  impedanceOhm: 18.5,
  referenceLufs: -14,
  winVolumePct: 10,
  measurementId: 'sr_stock',
  targetId: 'autoeq_ie',
  devicePattern: 'MOONDROP Moonriver2 Ti'
};

interface ToastState {
  msg: string;
  kind: 'ok' | 'warn' | 'danger';
  id: number;
}

export const App: React.FC = () => {
  const [nav, setNav] = useState<NavTab>('console');
  const [hydrated, setHydrated] = useState(false);

  const [slot, setSlot] = useState<SlotId>('A');
  const [slotA, setSlotA] = useState<DspChain>(() => cloneChain(BUILTIN_PRESETS.find((p) => p.id === 'meteor-refined')!.chain));
  const [slotB, setSlotB] = useState<DspChain>(() => cloneChain(BUILTIN_PRESETS[0].chain));
  const [bypassed, setBypassed] = useState(false);
  const [loudnessMatch, setLoudnessMatch] = useState(true);
  const [activePresetId, setActivePresetId] = useState<string | null>('meteor-refined');

  const [customPresets, setCustomPresets] = useState<Preset[]>([]);
  const [customMeasurements, setCustomMeasurements] = useState<Record<string, CurveDataset>>({});
  const [rig, setRig] = useState<RigSettings>(DEFAULT_RIG);
  const [routeMode, setRouteMode] = useState<OutputRouteMode>('internal');
  const [discoveryHistory, setDiscoveryHistory] = useState<DiscoveryResult[]>([]);
  const [personalTarget, setPersonalTarget] = useState<number[] | null>(null);
  const [eloRatings, setEloRatings] = useState<Record<string, EloEntry>>({});

  const [audition, setAudition] = useState<AuditionOverride | null>(null);

  // Hardware & APO (hydrate synchronously from cache so startup never flickers)
  const [hwScan, setHwScan] = useState<HardwareScan | null>(() => readLocalCachedScan());
  const [scanning, setScanning] = useState(false);
  const [apoSyncMsg, setApoSyncMsg] = useState('尚未同步 Equalizer APO');
  const [sampleRate, setSampleRate] = useState(48000);
  const [loopbackActive, setLoopbackActive] = useState(false);
  const [systemMedia, setSystemMedia] = useState<SystemMediaInfo>({
    active: false,
    appId: '',
    appName: '',
    title: '',
    artist: '',
    album: '',
    status: 'Stopped'
  });
  const autoPromotedApoRef = useRef(false);
  const routeSwitchSeqRef = useRef(0);
  const skipNextApoEffectWriteRef = useRef(false);

  // Transport & playlist (preloaded with bundled CC reference tracks)
  const [tracks, setTracks] = useState<TrackItem[]>(() => [...BUILTIN_TRACKS]);
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(BUILTIN_TRACKS[0]?.id ?? null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [volume, setVolume] = useState(0.85);
  const [outputDevices, setOutputDevices] = useState<OutputDeviceOption[]>([]);
  const [selectedSinkId, setSelectedSinkId] = useState('default');

  // UI overlays
  const [isMaximized, setIsMaximized] = useState(false);
  const [draggingFile, setDraggingFile] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveNote, setSaveNote] = useState('');
  const [saveTags, setSaveTags] = useState('自定义, 个人偏好');
  const [toast, setToast] = useState<ToastState | null>(null);

  const toastTimer = useRef<number | null>(null);
  const notify = useCallback((msg: string, kind: 'ok' | 'warn' | 'danger' = 'ok') => {
    setToast({ msg, kind, id: Date.now() });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  const allPresets = useMemo(() => [...BUILTIN_PRESETS, ...customPresets], [customPresets]);
  const allMeasurements = useMemo(
    () => [...Object.values(curves.measurements), ...Object.values(customMeasurements)],
    [customMeasurements]
  );
  const allTargets = useMemo(() => Object.values(curves.targets), []);

  const currentChain = slot === 'A' ? slotA : slotB;
  const setCurrentChain = useCallback(
    (next: DspChain) => {
      if (slot === 'A') setSlotA(next);
      else setSlotB(next);
      setActivePresetId(null);
    },
    [slot]
  );

  const activePresetName = useMemo(() => {
    if (audition) return `盲测中：${audition.label}`;
    if (!activePresetId) return `自定义微调（槽位 ${slot}）`;
    return allPresets.find((p) => p.id === activePresetId)?.name || '自定义方案';
  }, [audition, activePresetId, allPresets, slot]);

  // Refresh hardware telemetry
  const refreshHardware = useCallback(async () => {
    setScanning(true);
    try {
      const res = await scanHardware();
      setHwScan(res);
      if (res.device.format?.sampleRate) {
        setSampleRate(res.device.format.sampleRate);
      }
      const readiness = evaluateApoReadiness(res);
      setApoSyncMsg(readiness.statusMsg);
      if (!readiness.ready) {
        setRouteMode((prev) => {
          if (prev === 'apo') {
            notify(readiness.toastMsg, 'warn');
          }
          return 'internal';
        });
      }
      return res;
    } finally {
      setScanning(false);
    }
  }, [notify]);

  // Load output devices (auto-select Moonriver2 Ti when first detected)
  const refreshOutputs = useCallback(async () => {
    const list = await audioEngine.listOutputDevices();
    setOutputDevices(list);
    setSelectedSinkId((prev) => {
      if (prev !== 'default' && list.some((d) => d.deviceId === prev)) return prev;
      const mr = list.find((d) => d.isMoonriver);
      if (mr) {
        audioEngine.setSinkId(mr.deviceId);
        return mr.deviceId;
      }
      return 'default';
    });
  }, []);

  // Initial hydration
  useEffect(() => {
    windowControls.isMaximized().then(setIsMaximized);
    const unsubMax = windowControls.onMaximized(setIsMaximized);

    loadPersistedState().then((s) => {
      if (s && s.version === 1) {
        if (s.slotA) setSlotA(s.slotA);
        if (s.slotB) setSlotB(s.slotB);
        if (s.activePresetId !== undefined) setActivePresetId(s.activePresetId);
        if (Array.isArray(s.customPresets)) setCustomPresets(s.customPresets);
        if (s.customMeasurements) setCustomMeasurements(s.customMeasurements);
        if (s.rig) setRig({ ...DEFAULT_RIG, ...s.rig });
        if (typeof s.loudnessMatch === 'boolean') setLoudnessMatch(s.loudnessMatch);
        if (s.routeMode === 'internal') {
          autoPromotedApoRef.current = true;
          setRouteMode('internal');
        }
        if (Array.isArray(s.discoveryHistory)) setDiscoveryHistory(s.discoveryHistory);
        if (s.personalTarget) setPersonalTarget(s.personalTarget);
        if (s.eloRatings) setEloRatings(s.eloRatings);
      }
      setHydrated(true);
    });

    getCachedHardware().then((cached) => {
      if (cached) {
        setHwScan((prev) => prev || cached);
        if (cached.device.format?.sampleRate) setSampleRate(cached.device.format.sampleRate);
      }
    });

    refreshHardware();
    refreshOutputs();
    const onDevChange = () => {
      refreshOutputs();
      getCachedHardware().then((cached) => {
      if (cached) {
        setHwScan((prev) => prev || cached);
        if (cached.device.format?.sampleRate) setSampleRate(cached.device.format.sampleRate);
      }
    });

    refreshHardware();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', onDevChange);

    audioEngine.setPlaybackListener(
      () => {
        const el = audioEngine.getElement();
        setIsPlaying(!el.paused);
        setCurrentTime(el.currentTime || 0);
        setDuration(Number.isFinite(el.duration) ? el.duration : 0);
        setSampleRate(audioEngine.getSampleRate());
      },
      () => {
        const list = tracksRef.current;
        if (list.length === 0) return;
        const idx = list.findIndex((t) => t.id === currentTrackIdRef.current);
        const next = list[(idx + 1) % list.length];
        if (next) {
          setCurrentTrackId(next.id);
          audioEngine.loadAndPlay(next, true);
        }
      },
      (errMsg) => notify(errMsg, 'danger')
    );

    // Poll native Windows SMTC (paused automatically while window is hidden)
    let alive = true;
    const stopMediaPoll = createVisibilityAwareInterval(() => {
      void getSystemMedia().then((info) => {
        if (alive) setSystemMedia(info);
      });
    }, 1200);

    return () => {
      alive = false;
      stopMediaPoll();
      unsubMax();
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDevChange);
      audioEngine.setPlaybackListener(null, null, null);
    };
  }, [refreshHardware, refreshOutputs, notify]);

  // Debounced persistence
  useEffect(() => {
    if (!hydrated) return;
    const t = window.setTimeout(() => {
      const payload: PersistedState = {
        version: 1,
        slotA,
        slotB,
        activePresetId,
        customPresets,
        customMeasurements,
        rig,
        loudnessMatch,
        routeMode,
        discoveryHistory,
        personalTarget,
        eloRatings
      };
      savePersistedState(payload);
    }, 450);
    return () => window.clearTimeout(t);
  }, [hydrated, slotA, slotB, activePresetId, customPresets, customMeasurements, rig, loudnessMatch, routeMode, discoveryHistory, personalTarget, eloRatings]);

  // Compute effective SPL & A/B pull-down loudness match
  const effectiveChain = audition ? audition.chain : currentChain;
  const effectiveBypassed = audition ? false : bypassed;

  const estSpl = useMemo(() => {
    const pre = computeEffectivePreampDb(effectiveChain, sampleRate, 72);
    return computeSplMetrics({
      plug: rig.plug,
      winVolumePct: rig.winVolumePct,
      preampDb: effectiveBypassed ? 0 : pre,
      sensitivityDbVrms: rig.sensitivityDbVrms,
      impedanceOhm: rig.impedanceOhm,
      referenceLufs: rig.referenceLufs
    }).rmsSpl;
  }, [effectiveChain, effectiveBypassed, rig, sampleRate]);

  const abExtraGainDb = useMemo(() => {
    if (audition) return audition.extraGainDb;
    if (!loudnessMatch) return 0;
    const activeIdx = effectiveBypassed ? 2 : slot === 'A' ? 0 : 1;
    return computeMatchedExtraGain(
      [{ chain: slotA }, { chain: slotB }, { chain: slotA, bypassed: true }],
      activeIdx,
      sampleRate,
      estSpl
    ).extraDb;
  }, [audition, loudnessMatch, slotA, slotB, slot, effectiveBypassed, sampleRate, estSpl]);

  // Single-source-of-truth DSP sync (Internal 64-bit Worklet vs Equalizer APO)
  const apoTimerRef = useRef<number | null>(null);
  const wasApoActiveRef = useRef(false);

  const syncApoNow = useCallback(
    async (chainToWrite: DspChain, isBypass: boolean, extraDb: number, silent = true) => {
      const content = formatEqualizerApo(chainToWrite, {
        devicePattern: rig.devicePattern,
        profileName: activePresetName,
        bypassed: isBypass,
        extraGainDb: extraDb,
        listeningSpl: estSpl,
        sampleRate
      });
      const res = await writeApoConfig(content);
      if (res.ok) {
        setApoSyncMsg(`APO 已同步 · ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`);
        if (!silent) notify('已将当前调音写入 Equalizer APO（meteor-studio.txt）', 'ok');
      } else {
        const errMsg = res.message || 'APO 写入失败';
        setApoSyncMsg(errMsg);
        setRouteMode((prev) => {
          if (prev === 'apo') {
            notify(`写入 Equalizer APO 失败（${errMsg}），已回退至内置试听模式。`, 'warn');
            return 'internal';
          }
          if (!silent) notify(errMsg, 'warn');
          return prev;
        });
      }
      return res;
    },
    [rig.devicePattern, activePresetName, estSpl, sampleRate, notify]
  );

  const apoReady = isApoReady(hwScan);
  const effectiveRouteMode: OutputRouteMode = routeMode === 'apo' && apoReady ? 'apo' : 'internal';

  // Auto-promote to APO mode once after hydration if and only if APO is ready AND config write succeeds
  useEffect(() => {
    if (!hydrated || autoPromotedApoRef.current || !apoReady || !hwScan) return;
    autoPromotedApoRef.current = true;
    const seq = ++routeSwitchSeqRef.current;
    attemptSwitchRouteMode({
      targetMode: 'apo',
      currentScan: hwScan,
      chain: effectiveChain,
      devicePattern: rig.devicePattern,
      profileName: activePresetName,
      userBypassed: effectiveBypassed,
      extraGainDb: abExtraGainDb,
      listeningSpl: estSpl,
      sampleRate,
      writeApoConfig
    }).then((outcome) => {
      if (seq !== routeSwitchSeqRef.current) return;
      if (outcome.apoSyncMsg) setApoSyncMsg(outcome.apoSyncMsg);
      if (outcome.ok && outcome.routeMode === 'apo') {
        skipNextApoEffectWriteRef.current = true;
        setRouteMode('apo');
      } else {
        setRouteMode('internal');
      }
    });
  }, [hydrated, apoReady, hwScan, effectiveChain, rig.devicePattern, activePresetName, effectiveBypassed, abExtraGainDb, estSpl, sampleRate]);

  useEffect(() => {
    if (effectiveRouteMode === 'internal') {
      audioEngine.applyChain(effectiveChain, {
        bypassed: effectiveBypassed,
        extraGainDb: abExtraGainDb,
        listeningSpl: estSpl
      });
      // Anti-double-EQ: if previously running in APO mode, cleanly bypass APO file
      if (wasApoActiveRef.current && hwScan?.apo.installed) {
        wasApoActiveRef.current = false;
        syncApoNow(effectiveChain, true, 0, true);
      }
    } else {
      // Bypass internal Worklet only after APO readiness & write succeeded so built-in playback won't double-EQ
      audioEngine.applyChain(effectiveChain, { bypassed: true, extraGainDb: 0, listeningSpl: estSpl });
      wasApoActiveRef.current = true;
      if (skipNextApoEffectWriteRef.current) {
        skipNextApoEffectWriteRef.current = false;
        return;
      }
      if (apoTimerRef.current) window.clearTimeout(apoTimerRef.current);
      if (audition) {
        // Instant zero-debounce write during blind-test A/B switching
        syncApoNow(effectiveChain, effectiveBypassed, abExtraGainDb, true);
      } else {
        apoTimerRef.current = window.setTimeout(() => {
          syncApoNow(effectiveChain, effectiveBypassed, abExtraGainDb, true);
        }, 40);
      }
    }
    return () => {
      if (apoTimerRef.current) window.clearTimeout(apoTimerRef.current);
    };
  }, [effectiveRouteMode, effectiveChain, effectiveBypassed, abExtraGainDb, estSpl, hwScan?.apo.installed, audition, syncApoNow]);

  const handleMediaControl = useCallback(async (action: 'toggle' | 'play' | 'pause' | 'next' | 'prev') => {
    const info = await controlSystemMedia(action);
    setSystemMedia(info);
  }, []);

  const handleSwitchRoute = useCallback(async (mode: OutputRouteMode) => {
    autoPromotedApoRef.current = true;
    const seq = ++routeSwitchSeqRef.current;
    const outcome = await attemptSwitchRouteMode({
      targetMode: mode,
      currentScan: hwScan,
      chain: effectiveChain,
      devicePattern: rig.devicePattern,
      profileName: activePresetName,
      userBypassed: effectiveBypassed,
      extraGainDb: abExtraGainDb,
      listeningSpl: estSpl,
      sampleRate,
      scanHardware,
      writeApoConfig,
      pauseInternalAudio: () => audioEngine.pause()
    });
    if (seq !== routeSwitchSeqRef.current) return;
    if (outcome.scan && outcome.scan !== hwScan) {
      setHwScan(outcome.scan);
      if (outcome.scan.device.format?.sampleRate) {
        setSampleRate(outcome.scan.device.format.sampleRate);
      }
    }
    if (outcome.apoSyncMsg) {
      setApoSyncMsg(outcome.apoSyncMsg);
    }
    if (outcome.ok && outcome.routeMode === 'apo') {
      skipNextApoEffectWriteRef.current = true;
    }
    setRouteMode(outcome.routeMode);
    notify(outcome.toastMsg, outcome.toastKind);
  }, [hwScan, effectiveChain, rig.devicePattern, activePresetName, effectiveBypassed, abExtraGainDb, estSpl, sampleRate, notify]);

  // Track management
  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const arr = Array.from(files).filter((f) => /\.(flac|wav|mp3|m4a|ogg|opus|aac|aiff|weba)$/i.test(f.name) || f.type.startsWith('audio/'));
      if (arr.length === 0) {
        notify('未识别到音频文件（支持 FLAC / WAV / MP3 / M4A / OGG / OPUS）。', 'warn');
        return;
      }
      const items: TrackItem[] = arr.map((f) => {
        const dot = f.name.lastIndexOf('.');
        return {
          id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: dot > 0 ? f.name.slice(0, dot) : f.name,
          ext: dot > 0 ? f.name.slice(dot + 1) : 'audio',
          size: f.size,
          url: URL.createObjectURL(f),
          duration: 0
        };
      });
      setTracks((prev) => [...prev, ...items]);
      setCurrentTrackId(items[0].id);
      await audioEngine.loadAndPlay(items[0], true);
      refreshOutputs();
      notify(`已添加 ${items.length} 首曲目`, 'ok');
    },
    [notify, refreshOutputs]
  );

  const currentTrack = useMemo(() => tracks.find((t) => t.id === currentTrackId) || null, [tracks, currentTrackId]);

  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const currentTrackIdRef = useRef(currentTrackId);
  currentTrackIdRef.current = currentTrackId;

  useEffect(() => {
    audioEngine.setLoopTrack(Boolean(audition));
  }, [audition]);

  const handleSelectTrack = async (t: TrackItem, useCue = false) => {
    setCurrentTrackId(t.id);
    setLoopA(null);
    setLoopB(null);
    await audioEngine.loadAndPlay(t, true, useCue ? t.cueSec : undefined);
    refreshOutputs();
  };

  const handleTogglePlay = async () => {
    const active = tracks.find((t) => t.id === currentTrackId) || tracks[0];
    if (!active) return;
    if (audioEngine.getLoadedTrackId() !== active.id) {
      setCurrentTrackId(active.id);
      await audioEngine.loadAndPlay(active, true);
      refreshOutputs();
    } else {
      await audioEngine.togglePlay();
    }
  };

  const handleRemoveTrack = (id: string) => {
    const t = tracks.find((x) => x.id === id);
    if (!t || t.builtin) return;
    URL.revokeObjectURL(t.url);
    const next = tracks.filter((x) => x.id !== id);
    setTracks(next);
    if (currentTrackId === id) {
      audioEngine.pause();
      setCurrentTrackId(next[0]?.id ?? null);
    }
  };

  const handlePrevNext = (dir: -1 | 1) => {
    if (tracks.length < 2 || !currentTrackId) return;
    const idx = tracks.findIndex((t) => t.id === currentTrackId);
    const next = tracks[(idx + dir + tracks.length) % tracks.length];
    handleSelectTrack(next);
  };

  const handleCycleLoop = () => {
    if (!currentTrack) return;
    if (loopA === null) {
      setLoopA(currentTime);
      setLoopB(null);
      audioEngine.setLoopRegion(currentTime, null);
    } else if (loopB === null) {
      const a = Math.min(loopA, currentTime);
      const b = Math.max(loopA, currentTime);
      if (b - a < 0.4) {
        notify('A-B 区间太短，请稍等几秒再设 B 点。', 'warn');
        return;
      }
      setLoopA(a);
      setLoopB(b);
      audioEngine.setLoopRegion(a, b);
    } else {
      setLoopA(null);
      setLoopB(null);
      audioEngine.setLoopRegion(null, null);
    }
  };

  const handleToggleLoopback = async () => {
    if (loopbackActive) {
      audioEngine.stopLoopback();
      setLoopbackActive(false);
      notify('已停止系统音频回环捕获', 'ok');
      return;
    }
    const res = await audioEngine.startLoopback();
    if (res.ok) {
      setLoopbackActive(true);
      notify('已开启系统音频回环监听（仅用于仪表显示，不重复回放）', 'ok');
    } else {
      notify(res.message || '开启回环失败', 'warn');
    }
  };

  // Presets & Import
  const handleLoadPreset = (preset: Preset, toSlot: 'current' | 'B' = 'current') => {
    if (toSlot === 'B') {
      setSlotB(cloneChain(preset.chain));
      notify(`已将「${preset.name}」载入槽位 B，可随时在调音台 A/B 瞬切对比`, 'ok');
      return;
    }
    if (slot === 'A') setSlotA(cloneChain(preset.chain));
    else setSlotB(cloneChain(preset.chain));
    setActivePresetId(preset.id);
    setBypassed(false);
    notify(`已加载「${preset.name}」到槽位 ${slot}`, 'ok');
  };

  const handleConfirmSavePreset = () => {
    const name = saveName.trim();
    if (!name) {
      notify('请填写方案名称', 'warn');
      return;
    }
    const preset: Preset = {
      id: `usr_${Date.now().toString(36)}`,
      name,
      subtitle: `用户自定义 · ${new Date().toLocaleDateString('zh-CN')}`,
      category: 'custom',
      tags: saveTags.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean).slice(0, 4),
      description: saveNote.trim() || '在 METEOR // TI 调音台手动微调并保存的个人专属方案。',
      chain: cloneChain(currentChain),
      createdAt: new Date().toISOString()
    };
    setCustomPresets((prev) => [preset, ...prev]);
    setActivePresetId(preset.id);
    setSaveModalOpen(false);
    setSaveName('');
    setSaveNote('');
    notify(`已保存方案「${name}」`, 'ok');
  };

  const handleSaveDiscoveryPreset = (result: DiscoveryResult) => {
    const preset: Preset = {
      id: `disc_${Date.now().toString(36)}`,
      name: result.presetName,
      subtitle: '5 维盲测实验室自动合成',
      category: 'discovery',
      tags: ['盲测生成', '本命候选'],
      description: result.summary,
      chain: cloneChain(result.chain),
      createdAt: result.completedAt
    };
    setCustomPresets((prev) => [preset, ...prev]);
    setDiscoveryHistory((prev) => [result, ...prev.slice(0, 9)]);
    // Synthesize personal target overlay = current raw Meteor FR + synthesized EQ delta
    const meas = allMeasurements.find((m) => m.id === rig.measurementId) || allMeasurements[0];
    const eqDelta = computeBandsResponseDb(buildEffectiveBands(result.chain, 72), curves.freqs, 96000);
    setPersonalTarget(meas.values.map((v, i) => +(v + eqDelta[i]).toFixed(2)));
    handleLoadPreset(preset, 'current');
    setNav('console');
  };

  const handleImportText = async () => {
    const res = await openTextFile();
    if (!res.ok || !res.content) return;
    const parsed = parseImportedFileText(res.content, res.name, curves.freqs);
    if (!parsed.ok) {
      notify(parsed.toastMsg, 'warn');
      return;
    }
    if (parsed.kind === 'preset') {
      setCustomPresets((prev) => [parsed.preset, ...prev]);
      handleLoadPreset(parsed.preset, 'current');
      return;
    }
    setCustomMeasurements((prev) => ({ ...prev, [parsed.dataset.id]: parsed.dataset }));
    setRig((r) => ({ ...r, measurementId: parsed.dataset.id }));
    notify(parsed.toastMsg, 'ok');
  };

  const handleAddNotch = (freq: number, gainDb: number, q: number) => {
    const id = `notch_${Math.round(freq)}_${Date.now().toString(36)}`;
    const band = {
      id,
      enabled: true,
      type: 'PK' as const,
      freq: Math.round(freq),
      gain: +gainDb.toFixed(1),
      q: +q.toFixed(2),
      label: '耳道共振陷波'
    };
    const appended = tryAppendUserBand(currentChain, band);
    if (!appended.ok) {
      notify(appended.message, 'warn');
      return;
    }
    setCurrentChain(appended.chain);
    setBypassed(false);
    notify(`已在 ${Math.round(freq)} Hz 添加陷波（${gainDb.toFixed(1)} dB, Q ${q.toFixed(1)}），可点击右上角旁路对比扫频！`, 'ok');
  };

  const hwFmt = hwScan?.device.format;
  const hwPillClass = !hwScan?.connected ? 'warn' : (hwFmt && hwFmt.bitsPerSample < 24) ? 'warn' : 'ok';
  const hwPillText = !hwScan
    ? '扫描 DAC...'
    : !hwScan.connected
      ? '未连接 DAC'
      : `MOONRIVER 2:TI · ${hwFmt ? `${hwFmt.bitsPerSample}b/${(hwFmt.sampleRate / 1000).toFixed(0)}k` : 'USB'}`;

  const currentPreamp = useMemo(() => computeEffectivePreampDb(effectiveChain, sampleRate, estSpl), [effectiveChain, sampleRate, estSpl]);

  return (
    <div
      className="app-shell"
      onDragOver={(e) => {
        e.preventDefault();
        if (!draggingFile) setDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDraggingFile(false);
        if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
      }}
    >
      {/* Custom Frameless Titlebar */}
      <header className="titlebar">
        <div className="titlebar-brand">
          <div className="brand-mark">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" stroke="#14171c" strokeWidth="1.8" fill="#ffffff" />
              <line x1="6" y1="9" x2="18" y2="15" stroke="#1c58d0" strokeWidth="1.4" />
              <line x1="7" y1="16" x2="16" y2="7" stroke="#14171c" strokeWidth="1.4" />
              <circle cx="12" cy="12" r="2.2" fill="#cf4223" />
            </svg>
          </div>
          <span className="brand-title">
            METEOR<span className="brand-sep">//</span>TI
          </span>
        </div>

        <div className="titlebar-center">
          <button className={`status-pill mono ${hwPillClass}`} onClick={() => setNav('hardware')}>
            <span className="dot" />
            {hwPillText}
          </button>
          <button
            className={`status-pill ${effectiveRouteMode === 'apo' ? 'optic' : 'ok'}`}
            onClick={() => handleSwitchRoute(effectiveRouteMode === 'internal' ? 'apo' : 'internal')}
          >
            <span className="dot" />
            {effectiveRouteMode === 'apo' ? '全系统生效' : '仅内置曲'}
          </button>
          {audition && (
            <span className="status-pill signal" style={{ cursor: 'default' }}>
              <span className="dot" /> 盲测中
            </span>
          )}
        </div>

        <div className="titlebar-controls">
          <button className="win-btn" onClick={() => windowControls.minimize()} title="最小化">
            <Minus size={13} />
          </button>
          <button className="win-btn" onClick={() => windowControls.toggleMaximize()} title={isMaximized ? '还原' : '最大化'}>
            <Square size={11} />
          </button>
          <button className="win-btn close" onClick={() => windowControls.close()} title="关闭">
            <X size={13} />
          </button>
        </div>
      </header>

      {/* Main Shell Body */}
      <div className="app-body">
        <nav className="nav-rail">
          <button className={`nav-item ${nav === 'console' ? 'active' : ''}`} onClick={() => setNav('console')}>
            <SlidersHorizontal size={16} />
            调音台
          </button>
          <button className={`nav-item ${nav === 'discovery' ? 'active' : ''}`} onClick={() => setNav('discovery')}>
            <Sparkles size={16} />
            寻音盲测
          </button>
          <button className={`nav-item ${nav === 'presets' ? 'active' : ''}`} onClick={() => setNav('presets')}>
            <Layers size={16} />
            预设库
          </button>
          <button className={`nav-item ${nav === 'meters' ? 'active' : ''}`} onClick={() => setNav('meters')}>
            <Activity size={16} />
            监听仪表
          </button>
          <button className={`nav-item ${nav === 'hardware' ? 'active' : ''}`} onClick={() => setNav('hardware')}>
            <Cpu size={16} />
            设备诊断
            {hwScan && (
              <span className={`nav-badge ${hwScan.score >= 85 ? 'ok' : ''}`}>
                {hwScan.score}
              </span>
            )}
          </button>

          <div className="nav-spacer" />

          <div className="route-switch">
            <button
              className={`route-btn ${effectiveRouteMode === 'internal' ? 'active' : ''}`}
              onClick={() => handleSwitchRoute('internal')}
            >
              仅内置曲
            </button>
            <button
              className={`route-btn ${effectiveRouteMode === 'apo' ? 'active apo' : ''}`}
              onClick={() => handleSwitchRoute('apo')}
            >
              全系统
            </button>
          </div>

          <div className="nav-divider" />

          <div className="rig-card-mini" onClick={() => setNav('hardware')}>
            <div className="rig-card-row" style={{ color: 'var(--text-primary)', fontWeight: 700 }}>
              <span>Meteor</span>
              <span className="mono">{PLUG_SPECS[rig.plug].short}</span>
            </div>
            <div className="rig-card-row">
              <span className="mono">{estSpl.toFixed(0)} dB SPL</span>
              <span className="mono">{rig.winVolumePct}%</span>
            </div>
          </div>
        </nav>

        <main className="workspace">
          {nav === 'console' && (
            <ConsoleView
              chain={currentChain}
              slot={slot}
              bypassed={bypassed}
              loudnessMatch={loudnessMatch}
              loudnessDeltaDb={abExtraGainDb}
              activePresetName={activePresetName}
              freqs={curves.freqs}
              measurements={allMeasurements}
              targets={allTargets}
              personalTarget={personalTarget}
              rig={rig}
              sampleRate={sampleRate}
              onChangeChain={setCurrentChain}
              onSwitchSlot={(s) => { setSlot(s); setBypassed(false); }}
              onCopySlot={() => {
                if (slot === 'A') {
                  setSlotB(cloneChain(slotA));
                  notify('已将槽位 A 复制到槽位 B', 'ok');
                } else {
                  setSlotA(cloneChain(slotB));
                  notify('已将槽位 B 复制到槽位 A', 'ok');
                }
              }}
              onToggleBypass={() => setBypassed((v) => !v)}
              onToggleLoudnessMatch={() => setLoudnessMatch((v) => !v)}
              onUpdateRig={(patch) => setRig((r) => ({ ...r, ...patch }))}
              onSavePreset={() => {
                setSaveName(`Meteor 专属 ${new Date().toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })}`);
                setSaveModalOpen(true);
              }}
              onImportFr={handleImportText}
              onResetFlat={() => {
                setCurrentChain(createFlatChain());
                setActivePresetId('meteor-stock');
                notify('已归零所有频段为原厂平直参考', 'ok');
              }}
              onGoDiscovery={() => setNav('discovery')}
              onNotify={notify}
            />
          )}

          {nav === 'discovery' && (
            <DiscoveryView
              presets={allPresets}
              tracks={tracks}
              currentTrackId={currentTrackId}
              systemMedia={systemMedia}
              routeMode={effectiveRouteMode}
              apoReady={apoReady}
              isPlaying={isPlaying}
              bypassed={bypassed}
              sampleRate={sampleRate}
              eloRatings={eloRatings}
              history={discoveryHistory}
              onAuditionChange={setAudition}
              onPlayTrack={handleSelectTrack}
              onTogglePlay={handleTogglePlay}
              onMediaControl={handleMediaControl}
              onSwitchRoute={handleSwitchRoute}
              onToggleBypass={() => setBypassed((v) => !v)}
              onSaveDiscoveryPreset={handleSaveDiscoveryPreset}
              onApplyPreset={(p) => { handleLoadPreset(p, 'current'); setNav('console'); }}
              onUpdateElo={setEloRatings}
              onAddNotchFilter={handleAddNotch}
              onNotify={notify}
            />
          )}

          {nav === 'presets' && (
            <PresetsView
              presets={allPresets}
              activePresetId={activePresetId}
              currentChain={currentChain}
              devicePattern={rig.devicePattern}
              onLoadPreset={handleLoadPreset}
              onDeletePreset={(id) => {
                setCustomPresets((prev) => prev.filter((p) => p.id !== id));
                if (activePresetId === id) setActivePresetId(null);
                notify('已删除自定义方案', 'ok');
              }}
              onSaveCurrent={() => {
                setSaveName(`Meteor 专属 ${new Date().toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })}`);
                setSaveModalOpen(true);
              }}
              onImportEq={handleImportText}
              onNotify={notify}
            />
          )}

          {nav === 'meters' && (
            <MetersView
              rig={rig}
              effectivePreampDb={effectiveBypassed ? 0 : currentPreamp}
              loopbackActive={loopbackActive}
              onToggleLoopback={handleToggleLoopback}
            />
          )}

          {nav === 'hardware' && (
            <HardwareView
              scan={hwScan}
              scanning={scanning}
              chain={currentChain}
              rig={rig}
              activePresetName={activePresetName}
              apoSyncMsg={apoSyncMsg}
              onRefresh={refreshHardware}
              onUpdateRig={(patch) => setRig((r) => ({ ...r, ...patch }))}
              onForceSyncApo={() => syncApoNow(currentChain, bypassed, abExtraGainDb, false)}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Persistent Lossless Transport Bar */}
      <TransportBar
        routeMode={effectiveRouteMode}
        apoReady={apoReady}
        systemMedia={systemMedia}
        tracks={tracks}
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        loopA={loopA}
        loopB={loopB}
        volume={volume}
        outputDevices={outputDevices}
        selectedSinkId={selectedSinkId}
        onMediaControl={handleMediaControl}
        onSwitchRoute={handleSwitchRoute}
        onAddFiles={addFiles}
        onSelectTrack={handleSelectTrack}
        onRemoveTrack={handleRemoveTrack}
        onTogglePlay={handleTogglePlay}
        onPrev={() => handlePrevNext(-1)}
        onNext={() => handlePrevNext(1)}
        onSeek={(s) => audioEngine.seek(s)}
        onCycleLoop={handleCycleLoop}
        onVolumeChange={(v) => {
          setVolume(v);
          audioEngine.setMasterVolume(v);
        }}
        onSelectSink={async (id) => {
          setSelectedSinkId(id);
          const ok = await audioEngine.setSinkId(id);
          if (ok) notify('已切换内置播放器输出设备', 'ok');
        }}
      />

      {/* Save Preset Modal */}
      {saveModalOpen && (
        <div className="modal-backdrop" onClick={() => setSaveModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 15, fontWeight: 700 }}>保存当前调音为新方案</span>
              <button className="btn btn-ghost btn-icon" onClick={() => setSaveModalOpen(false)}>
                <X size={14} />
              </button>
            </div>
            <div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 4 }}>方案名称</div>
              <input className="input" style={{ width: '100%', height: 32 }} value={saveName} onChange={(e) => setSaveName(e.target.value)} autoFocus />
            </div>
            <div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 4 }}>标签（用逗号分隔）</div>
              <input className="input" style={{ width: '100%', height: 30 }} value={saveTags} onChange={(e) => setSaveTags(e.target.value)} />
            </div>
            <div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginBottom: 4 }}>听感备注 / 搭配耳塞套</div>
              <textarea
                className="input"
                style={{ width: '100%', height: 68, padding: 8, resize: 'none' }}
                placeholder="例如：配清泉套听日系女声，低频收紧、齿音顺滑..."
                value={saveNote}
                onChange={(e) => setSaveNote(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button className="btn" onClick={() => setSaveModalOpen(false)}>取消</button>
              <button className="btn btn-primary" onClick={handleConfirmSavePreset}>保存方案</button>
            </div>
          </div>
        </div>
      )}

      {/* Drag & Drop Audio Overlay */}
      {draggingFile && (
        <div className="drop-overlay">
          <div className="drop-box">
            <Disc3 size={42} color="var(--signal)" style={{ marginBottom: 10 }} />
            <div style={{ fontSize: 17, fontWeight: 700 }}>松开导入音频</div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div key={toast.id} className={`toast ${toast.kind}`}>
          {toast.msg}
        </div>
      )}
    </div>
  );
};
