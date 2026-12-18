import { createFlatChain } from '../data/presets';
import type { CurveDataset, DspChain, HardwareScan, OutputRouteMode, Preset } from '../types/audio';
import {
  MAX_USER_PEQ_BANDS,
  formatEqualizerApo,
  parseFrCurve,
  parseParametricEq,
  validateUserBandLimit
} from './biquad';

export interface ApoWriteResult {
  ok: boolean;
  path?: string;
  message?: string;
  needsElevation?: boolean;
}

export type ApoSwitchFailureReason = 'uninstalled' | 'unbound-device' | 'unmounted-include' | 'write-failed';

export type ApoReadinessEvaluation =
  | { ready: true; statusMsg: string }
  | {
      ready: false;
      reason: Exclude<ApoSwitchFailureReason, 'write-failed'>;
      statusMsg: string;
      toastMsg: string;
    };

export function isApoReady(scan: HardwareScan | null | undefined): boolean {
  return Boolean(scan?.apo.installed && scan?.apo.hookedOnDevice && scan?.apo.included);
}

export function evaluateApoReadiness(scan: HardwareScan | null | undefined): ApoReadinessEvaluation {
  if (!scan || !scan.apo.installed) {
    return {
      ready: false,
      reason: 'uninstalled',
      statusMsg: 'Equalizer APO 未安装',
      toastMsg: 'Equalizer APO 未安装，已保持内置试听模式；请先在「设备诊断」完成安装。'
    };
  }
  if (!scan.apo.hookedOnDevice) {
    return {
      ready: false,
      reason: 'unbound-device',
      statusMsg: 'Equalizer APO 待绑定设备',
      toastMsg: 'Equalizer APO 尚未绑定到目标设备，已保持内置试听模式；请在「设备诊断」打开设备选择器勾选设备。'
    };
  }
  if (!scan.apo.included) {
    return {
      ready: false,
      reason: 'unmounted-include',
      statusMsg: 'Equalizer APO 待挂载配置',
      toastMsg: 'Equalizer APO 尚未挂载 meteor-studio.txt，已保持内置试听模式；请在「设备诊断」点击一键挂载配置。'
    };
  }
  return {
    ready: true,
    statusMsg: 'Equalizer APO 已就绪'
  };
}

export interface AttemptRouteSwitchParams {
  targetMode: OutputRouteMode;
  currentScan: HardwareScan | null;
  chain: DspChain;
  devicePattern?: string;
  profileName?: string;
  userBypassed?: boolean;
  extraGainDb?: number;
  listeningSpl?: number;
  sampleRate?: number;
  scanHardware?: () => Promise<HardwareScan>;
  writeApoConfig: (content: string) => Promise<ApoWriteResult>;
  pauseInternalAudio?: () => void;
}

export interface RouteSwitchOutcome {
  ok: boolean;
  routeMode: OutputRouteMode;
  internalDspBypassed: boolean;
  scan: HardwareScan | null;
  apoSyncMsg?: string;
  toastMsg: string;
  toastKind: 'ok' | 'warn' | 'danger';
  failureReason?: ApoSwitchFailureReason;
}

export async function attemptSwitchRouteMode(params: AttemptRouteSwitchParams): Promise<RouteSwitchOutcome> {
  if (params.targetMode === 'internal') {
    return {
      ok: true,
      routeMode: 'internal',
      internalDspBypassed: false,
      scan: params.currentScan,
      toastMsg: '已切至内置试听模式',
      toastKind: 'ok'
    };
  }

  let scan = params.currentScan;
  if ((!scan || !isApoReady(scan)) && params.scanHardware) {
    scan = await params.scanHardware();
  }

  const readiness = evaluateApoReadiness(scan);
  if (!readiness.ready) {
    return {
      ok: false,
      routeMode: 'internal',
      internalDspBypassed: false,
      scan,
      apoSyncMsg: readiness.statusMsg,
      toastMsg: readiness.toastMsg,
      toastKind: 'warn',
      failureReason: readiness.reason
    };
  }

  const content = formatEqualizerApo(params.chain, {
    devicePattern: params.devicePattern,
    profileName: params.profileName,
    bypassed: Boolean(params.userBypassed),
    extraGainDb: params.extraGainDb ?? 0,
    listeningSpl: params.listeningSpl ?? 72,
    sampleRate: params.sampleRate ?? 96000
  });

  let writeRes: ApoWriteResult;
  try {
    writeRes = await params.writeApoConfig(content);
  } catch (err) {
    writeRes = {
      ok: false,
      message: err instanceof Error ? err.message : '写入 Equalizer APO 异常'
    };
  }

  if (!writeRes.ok) {
    const detail = writeRes.message?.trim() || '无写入权限或配置目录不可用';
    return {
      ok: false,
      routeMode: 'internal',
      internalDspBypassed: false,
      scan,
      apoSyncMsg: detail,
      toastMsg: `写入 Equalizer APO 失败（${detail}），已保持内置试听模式。`,
      toastKind: 'warn',
      failureReason: 'write-failed'
    };
  }

  params.pauseInternalAudio?.();
  return {
    ok: true,
    routeMode: 'apo',
    internalDspBypassed: true,
    scan,
    apoSyncMsg: `APO 已同步 · ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`,
    toastMsg: '已切至全局模式（网页 / B站 / 音乐软件实时生效）',
    toastKind: 'ok'
  };
}

export type ImportParseOutcome =
  | { ok: true; kind: 'preset'; preset: Preset }
  | { ok: true; kind: 'fr-curve'; dataset: CurveDataset; toastMsg: string }
  | { ok: false; reason: 'too-many-bands' | 'unrecognized'; toastMsg: string };

export function parseImportedFileText(
  text: string,
  rawFileName: string | undefined,
  targetFreqs: number[]
): ImportParseOutcome {
  const fileName = (rawFileName || 'Imported').replace(/\.[^.]+$/, '');

  // 1. Try JSON preset
  if (text.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed?.chain?.bands)) {
        const limitCheck = validateUserBandLimit(parsed.chain.bands.length);
        if (!limitCheck.ok) {
          return {
            ok: false,
            reason: 'too-many-bands',
            toastMsg: `导入失败：JSON 方案包含 ${parsed.chain.bands.length} 段 PEQ，超过 ${MAX_USER_PEQ_BANDS} 段上限，请先调整频段数量。`
          };
        }
        const preset: Preset = {
          ...parsed,
          id: `imp_${Date.now().toString(36)}`,
          category: 'custom',
          name: parsed.name || fileName
        };
        return { ok: true, kind: 'preset', preset };
      }
    } catch {
      // fall through
    }
  }

  // 2. Try Equalizer APO / AutoEq ParametricEQ.txt
  if (/Filter\s*\d*\s*:/i.test(text)) {
    const { preampDb, bands } = parseParametricEq(text);
    if (bands.length > 0) {
      const limitCheck = validateUserBandLimit(bands.length);
      if (!limitCheck.ok) {
        return {
          ok: false,
          reason: 'too-many-bands',
          toastMsg: `导入失败：该参量均衡文件包含 ${bands.length} 段滤波，超过 ${MAX_USER_PEQ_BANDS} 段上限，请精简后再导入。`
        };
      }
      const chain: DspChain = {
        ...createFlatChain(),
        bands,
        preampDb: preampDb ?? -3.0,
        autoPreamp: preampDb === null
      };
      const preset: Preset = {
        id: `imp_${Date.now().toString(36)}`,
        name: fileName,
        subtitle: `导入的 AutoEq / APO (${bands.length} 段)`,
        category: 'custom',
        tags: ['导入 PEQ'],
        description: `从 ${rawFileName || fileName} 导入的参量均衡方案。`,
        chain
      };
      return { ok: true, kind: 'preset', preset };
    }
  }

  // 3. Try Squiglink / CSV FR curve
  const vals = parseFrCurve(text, targetFreqs);
  if (vals) {
    const id = `fr_${Date.now().toString(36)}`;
    const dataset: CurveDataset = {
      id,
      name: `${fileName}（自定义导入）`,
      short: fileName.slice(0, 14),
      rig: '自定义导入',
      values: vals
    };
    return {
      ok: true,
      kind: 'fr-curve',
      dataset,
      toastMsg: `已导入实测频响曲线「${fileName}」（已归一化至 1 kHz = 0 dB）`
    };
  }

  return {
    ok: false,
    reason: 'unrecognized',
    toastMsg: '无法解析该文件：请导入 AutoEq ParametricEQ.txt、Squiglink 频响 .txt 或 Meteor Studio JSON。'
  };
}
