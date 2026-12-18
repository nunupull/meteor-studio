export type FilterType = 'PK' | 'LSC' | 'HSC' | 'LP' | 'HP';

export type CrossfeedMode = 'off' | 'subtle' | 'cmoy' | 'meier';

export type OutputRouteMode = 'internal' | 'apo';

export type SlotId = 'A' | 'B';

export type NavTab = 'console' | 'discovery' | 'presets' | 'meters' | 'hardware';

export interface EqBand {
  id: string;
  enabled: boolean;
  type: FilterType;
  freq: number; // Hz, 20..20000
  gain: number; // dB, -18..18
  q: number; // 0.25..16
  label?: string;
}

export interface DspChain {
  bands: EqBand[];
  preampDb: number; // manual override when autoPreamp is false
  autoPreamp: boolean;
  limiterGuard: boolean; // -1.5 dB extra headroom against Windows CAudioLimiter
  crossfeed: CrossfeedMode;
  warmth: number; // 0..100 (% subtle 2nd-order even harmonic polish)
  loudness: number; // 0..100 (% ISO-226 dynamic low-volume compensation)
  subBassDb: number; // -6..+6 dB quick 13mm DD macro shelf
  tiltDb: number; // -3..+3 dB global spectral tilt (dark <-> bright)
}

export interface Preset {
  id: string;
  name: string;
  subtitle: string;
  category: 'reference' | 'autoeq' | 'musical' | 'custom' | 'discovery';
  tags: string[];
  description: string;
  source?: string;
  chain: DspChain;
  createdAt?: string;
  scores?: {
    bass: number; // 1..5
    mid: number; // 1..5
    treble: number; // 1..5
    stage: number; // 1..5
  };
}

export interface CurveDataset {
  id: string;
  name: string;
  short: string;
  source?: string;
  rig: string;
  values: number[];
}

export interface CurvesFile {
  freqs: number[];
  measurements: Record<string, CurveDataset>;
  targets: Record<string, CurveDataset>;
}

export interface AudioFormatInfo {
  formatTag: number;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  validBitsPerSample: number;
}

export interface AudioEndpointInfo {
  name: string;
  deviceId: string;
  guid: string | null;
  status: string;
  isMoonriver: boolean;
  format: AudioFormatInfo | null;
  sysFxDisabled: boolean | null;
  apoHooked: boolean;
}

export interface ApoStatus {
  installed: boolean;
  configDirExists: boolean;
  configDir: string;
  meteorConfigPath: string;
  meteorFileExists: boolean;
  writable: boolean;
  included: boolean;
  hookedOnDevice?: boolean;
  deviceSelectorPath: string | null;
  endpointGuid: string | null;
}

export interface DiagnosticCheck {
  id: string;
  title: string;
  detail: string;
  severity: 'ok' | 'info' | 'warn' | 'critical';
  action?: string | null;
  actionLabel?: string | null;
}

export interface HardwareScan {
  scannedAt: string;
  error?: string | null;
  score: number;
  connected: boolean;
  device: {
    model: string;
    vid: string | null;
    pid: string | null;
    driver: string | null;
    isOfficialDriver: boolean;
    endpointName: string | null;
    endpointGuid: string | null;
    format: AudioFormatInfo | null;
    sysFxDisabled: boolean | null;
  };
  endpoints: AudioEndpointInfo[];
  apo: ApoStatus;
  checks: DiagnosticCheck[];
}

export interface MeterFrame {
  rmsL: number; // linear 0..2
  rmsR: number;
  peakL: number;
  peakR: number;
  rmsDbL: number;
  rmsDbR: number;
  peakDbL: number;
  peakDbR: number;
  correlation: number; // -1..+1
  momentaryLufs: number;
  clipped: boolean;
  activeSource: 'internal' | 'loopback' | 'idle';
}

export interface TrackItem {
  id: string;
  name: string;
  url: string;
  size: number;
  ext: string;
  duration: number;
  builtin?: boolean;
  artist?: string;
  genre?: string;
  license?: string;
  source?: string;
  bestFor?: ('subBass' | 'warmth' | 'vocal' | 'treble' | 'stage')[];
  cueSec?: number;
}

export interface SystemMediaInfo {
  active: boolean;
  appId: string;
  appName: string;
  title: string;
  artist: string;
  album: string;
  status: 'Playing' | 'Paused' | 'Stopped' | string;
}

export interface GeneratorState {
  mode: 'off' | 'sine' | 'pink' | 'narrow';
  freq: number; // Hz
  gainDb: number; // -48..-14 dBFS safety capped
}

export type PlugMode = 'bal44_hi' | 'bal44_lo' | 'se35_hi' | 'se35_lo';

export interface RigSettings {
  plug: PlugMode;
  sensitivityDbVrms: number; // Meteor: 120
  impedanceOhm: number; // Meteor: 18.5
  referenceLufs: number; // -14 default
  winVolumePct: number; // user-estimated Windows endpoint slider 0..100
  measurementId: string;
  targetId: string;
  devicePattern: string;
}

export interface DiscoveryResult {
  completedAt: string;
  dimensions: {
    subBass: number; // -1..+1
    warmth: number; // -1..+1
    vocal: number; // -1..+1
    treble: number; // -1..+1
    stage: number; // 0..1
  };
  presetName: string;
  summary: string;
  chain: DspChain;
}

export interface EloEntry {
  presetId: string;
  rating: number;
  wins: number;
  losses: number;
  ties: number;
}

export interface PersistedState {
  version: 1;
  slotA: DspChain;
  slotB: DspChain;
  activePresetId: string | null;
  customPresets: Preset[];
  customMeasurements: Record<string, CurveDataset>;
  rig: RigSettings;
  loudnessMatch: boolean;
  routeMode: OutputRouteMode;
  discoveryHistory: DiscoveryResult[];
  personalTarget?: number[] | null;
  eloRatings: Record<string, EloEntry>;
}
