import type { HardwareScan, PersistedState, SystemMediaInfo } from '../types/audio';

interface MeteorElectronAPI {
  isElectron: boolean;
  window: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<boolean>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    onMaximized: (cb: (val: boolean) => void) => () => void;
  };
  hw: {
    scan: () => Promise<HardwareScan>;
    cached: () => Promise<HardwareScan | null>;
    openSoundPanel: () => Promise<{ ok: boolean }>;
    openApoConfigurator: () => Promise<{ ok: boolean; message?: string }>;
    restartAudio: () => Promise<{ ok: boolean }>;
    openApoFolder: () => Promise<{ ok: boolean; message?: string }>;
    openExternal: (url: string) => Promise<{ ok: boolean; message?: string }>;
  };
  media: {
    now: () => Promise<SystemMediaInfo>;
    control: (action: 'toggle' | 'play' | 'pause' | 'next' | 'prev') => Promise<SystemMediaInfo>;
  };
  apo: {
    write: (payload: { content: string }) => Promise<{ ok: boolean; path?: string; message?: string; needsElevation?: boolean }>;
    bind: () => Promise<{ ok: boolean; message?: string; needsElevation?: boolean }>;
  };
  state: {
    load: () => Promise<PersistedState | null>;
    save: (data: PersistedState) => Promise<{ ok: boolean; message?: string }>;
  };
  dialog: {
    saveText: (opts: { defaultName: string; content: string; filters?: { name: string; extensions: string[] }[] }) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string }>;
    openText: (opts: { title?: string; filters?: { name: string; extensions: string[] }[] }) => Promise<{ ok: boolean; canceled?: boolean; name?: string; content?: string }>;
  };
}

declare global {
  interface Window {
    meteorAPI?: MeteorElectronAPI;
  }
}

const LS_KEY = 'meteor-studio-state-v2';
const HW_CACHE_LS_KEY = 'meteor-studio-hw-cache-v1';

const FALLBACK_SCAN: HardwareScan = {
  scannedAt: new Date().toISOString(),
  score: 0,
  connected: false,
  device: {
    model: '浏览器预览模式（未连接本地桥接）',
    vid: null,
    pid: null,
    driver: null,
    isOfficialDriver: false,
    endpointName: null,
    endpointGuid: null,
    format: null,
    sysFxDisabled: null
  },
  endpoints: [],
  apo: {
    installed: false,
    configDirExists: false,
    configDir: 'C:\\Program Files\\EqualizerAPO\\config',
    meteorConfigPath: 'C:\\Program Files\\EqualizerAPO\\config\\meteor-studio.txt',
    meteorFileExists: false,
    writable: false,
    included: false,
    hookedOnDevice: false,
    deviceSelectorPath: null,
    endpointGuid: null
  },
  checks: [
    {
      id: 'preview-mode',
      title: '当前处于纯浏览器模式',
      detail: '请通过 Electron 桌面端启动（运行 npm start 或双击「启动 METEOR Studio.vbs」）以实时读取 Moonriver2 Ti 与写入 Equalizer APO。',
      severity: 'info'
    }
  ]
};

export const isElectron = () => Boolean(window.meteorAPI?.isElectron);

export function readLocalCachedScan(): HardwareScan | null {
  try {
    const raw = localStorage.getItem(HW_CACHE_LS_KEY);
    return raw ? (JSON.parse(raw) as HardwareScan) : null;
  } catch {
    return null;
  }
}

export async function getCachedHardware(): Promise<HardwareScan | null> {
  if (window.meteorAPI) {
    try {
      const c = await window.meteorAPI.hw.cached();
      if (c) return c;
    } catch { /* ignore */ }
  } else {
    try {
      const r = await fetch('/api/hw/cached');
      if (r.ok) {
        const j = await r.json();
        if (j?.scan) return j.scan;
      }
    } catch { /* ignore */ }
  }
  return readLocalCachedScan();
}

export async function scanHardware(): Promise<HardwareScan> {
  let res: HardwareScan | null = null;
  if (window.meteorAPI) {
    res = await window.meteorAPI.hw.scan();
  } else {
    try {
      const r = await fetch('/api/hw/scan');
      if (r.ok) res = await r.json();
    } catch { /* ignore */ }
  }
  if (res) {
    if (!res.error) {
      try { localStorage.setItem(HW_CACHE_LS_KEY, JSON.stringify(res)); } catch { /* ignore */ }
    }
    return res;
  }
  return readLocalCachedScan() || FALLBACK_SCAN;
}

export async function openSoundPanel() {
  if (window.meteorAPI) return window.meteorAPI.hw.openSoundPanel();
  try {
    const r = await fetch('/api/hw/open-sound-panel', { method: 'POST' });
    return await r.json();
  } catch {
    return { ok: false };
  }
}

export async function openApoConfigurator() {
  if (window.meteorAPI) return window.meteorAPI.hw.openApoConfigurator();
  try {
    const r = await fetch('/api/hw/open-apo-configurator', { method: 'POST' });
    return await r.json();
  } catch {
    return { ok: false, message: '仅桌面端支持直接启动。' };
  }
}

export async function restartAudioService() {
  if (window.meteorAPI) return window.meteorAPI.hw.restartAudio();
  try {
    const r = await fetch('/api/hw/restart-audio', { method: 'POST' });
    return await r.json();
  } catch {
    return { ok: false };
  }
}

const EMPTY_MEDIA: SystemMediaInfo = { active: false, appId: '', appName: '', title: '', artist: '', album: '', status: 'Stopped' };

export async function getSystemMedia(): Promise<SystemMediaInfo> {
  if (window.meteorAPI) return window.meteorAPI.media.now();
  try {
    const r = await fetch('/api/media/now');
    if (r.ok) return await r.json();
  } catch { /* ignore */ }
  return EMPTY_MEDIA;
}

export async function controlSystemMedia(action: 'toggle' | 'play' | 'pause' | 'next' | 'prev'): Promise<SystemMediaInfo> {
  if (window.meteorAPI) return window.meteorAPI.media.control(action);
  try {
    const r = await fetch('/api/media/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action })
    });
    if (r.ok) return await r.json();
  } catch { /* ignore */ }
  return EMPTY_MEDIA;
}

export async function openApoFolder() {
  if (window.meteorAPI) return window.meteorAPI.hw.openApoFolder();
  return { ok: false, message: '仅桌面端支持直接打开目录。' };
}

export async function openExternal(url: string) {
  if (window.meteorAPI) return window.meteorAPI.hw.openExternal(url);
  window.open(url, '_blank', 'noopener,noreferrer');
  return { ok: true };
}

export async function writeApoConfig(content: string) {
  if (window.meteorAPI) return window.meteorAPI.apo.write({ content });
  try {
    const r = await fetch('/api/apo/write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content })
    });
    return await r.json();
  } catch {
    return { ok: false, message: '未连接到本地写入服务，可使用“导出 .txt”功能。' };
  }
}

export async function bindApoInclude() {
  if (window.meteorAPI) return window.meteorAPI.apo.bind();
  try {
    const r = await fetch('/api/apo/bind', { method: 'POST' });
    return await r.json();
  } catch {
    return { ok: false, message: '未连接到本地服务。' };
  }
}

export async function loadPersistedState(): Promise<PersistedState | null> {
  if (window.meteorAPI) {
    try {
      const s = await window.meteorAPI.state.load();
      if (s) return s;
    } catch {
      // fall through
    }
  } else {
    try {
      const r = await fetch('/api/state');
      if (r.ok) {
        const j = await r.json();
        if (j?.state) return j.state;
      }
    } catch {
      // fall through
    }
  }
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as PersistedState) : null;
  } catch {
    return null;
  }
}

export async function savePersistedState(state: PersistedState): Promise<void> {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
  if (window.meteorAPI) {
    await window.meteorAPI.state.save(state);
  } else {
    try {
      await fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state)
      });
    } catch {
      // ignore
    }
  }
}

export async function saveTextFile(defaultName: string, content: string, extLabel = 'Text Files', ext = 'txt') {
  if (window.meteorAPI) {
    return window.meteorAPI.dialog.saveText({
      defaultName,
      content,
      filters: [{ name: extLabel, extensions: [ext] }]
    });
  }
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { ok: true, filePath: defaultName };
}

export async function openTextFile(accept = '.txt,.csv,.json'): Promise<{ ok: boolean; name?: string; content?: string; canceled?: boolean }> {
  if (window.meteorAPI) {
    return window.meteorAPI.dialog.openText({
      title: '导入 EQ / 频响曲线文件',
      filters: [{ name: 'EQ / FR Files', extensions: ['txt', 'csv', 'json'] }]
    });
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) {
        resolve({ ok: false, canceled: true });
        return;
      }
      resolve({ ok: true, name: f.name, content: await f.text() });
    };
    input.click();
  });
}

export const windowControls = {
  minimize: () => window.meteorAPI?.window.minimize(),
  toggleMaximize: () => window.meteorAPI?.window.toggleMaximize(),
  close: () => window.meteorAPI?.window.close(),
  isMaximized: () => window.meteorAPI?.window.isMaximized() ?? Promise.resolve(false),
  onMaximized: (cb: (v: boolean) => void) => window.meteorAPI?.window.onMaximized(cb) ?? (() => {})
};
