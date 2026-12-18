'use strict';

const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const APO_DIR = 'C:\\Program Files\\EqualizerAPO';
const APO_CONFIG_DIR = path.join(APO_DIR, 'config');
const APO_MAIN_CONFIG = path.join(APO_CONFIG_DIR, 'config.txt');
const APO_METEOR_CONFIG = path.join(APO_CONFIG_DIR, 'meteor-studio.txt');
const STATE_DIR = path.join(process.env.APPDATA || os.homedir(), 'meteor-studio');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const HW_CACHE_FILE = path.join(STATE_DIR, 'hw-cache.json');

let scanInFlight = null;

function loadCachedScan() {
  try {
    if (!fs.existsSync(HW_CACHE_FILE)) return null;
    return JSON.parse(fs.readFileSync(HW_CACHE_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function saveCachedScan(scan) {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(HW_CACHE_FILE, JSON.stringify(scan, null, 2), 'utf8');
  } catch {
    // ignore
  }
}

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'moondroplab.com',
  'www.moondroplab.com',
  'sourceforge.net',
  'github.com',
  'autoeq.app',
  'squig.link',
  'superreview.squig.link',
  'jaytiss.squig.link'
]);

function isAllowedUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    return u.protocol === 'https:' && ALLOWED_EXTERNAL_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

function runPowerShell(script, timeoutMs = 9000) {
  return new Promise((resolve, reject) => {
    const full = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8; ${script}`;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', full],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr || err.message));
          return;
        }
        resolve(stdout.trim());
      }
    );
  });
}

function canWriteDir(dir) {
  try {
    if (!fs.existsSync(dir)) return false;
    const probe = path.join(dir, `.meteor-write-probe-${process.pid}`);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function getApoStatus(endpointGuid) {
  const installed = fs.existsSync(APO_DIR);
  const configDirExists = fs.existsSync(APO_CONFIG_DIR);
  const writable = configDirExists ? canWriteDir(APO_CONFIG_DIR) : false;
  const deviceSelectorPath = [
    path.join(APO_DIR, 'DeviceSelector.exe'),
    path.join(APO_DIR, 'Configurator.exe')
  ].find((p) => fs.existsSync(p)) || null;

  let included = false;
  let meteorFileExists = fs.existsSync(APO_METEOR_CONFIG);
  let mainConfigContent = '';
  if (fs.existsSync(APO_MAIN_CONFIG)) {
    try {
      mainConfigContent = fs.readFileSync(APO_MAIN_CONFIG, 'utf8');
      included = /^\s*Include\s*:\s*meteor-studio\.txt\s*$/im.test(mainConfigContent);
    } catch {
      included = false;
    }
  }

  return {
    installed,
    configDirExists,
    configDir: APO_CONFIG_DIR,
    meteorConfigPath: APO_METEOR_CONFIG,
    meteorFileExists,
    writable,
    included,
    deviceSelectorPath,
    endpointGuid: endpointGuid || null
  };
}

async function scanHardware() {
  if (scanInFlight) return scanInFlight;
  scanInFlight = scanHardwareImpl().finally(() => {
    scanInFlight = null;
  });
  return scanInFlight;
}

async function scanHardwareImpl() {
  // Pure registry scan (~300 ms, 30x faster than WMI Win32_PnPEntity which can stall >9 s on cold boot)
  const ps = `
$result = [ordered]@{
  usbDevices = @()
  endpoints = @()
  scannedAt = (Get-Date).ToString('o')
}

$usbRoot = 'HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\USB'
Get-ChildItem "$usbRoot\\VID_2FC6*" -ErrorAction SilentlyContinue | ForEach-Object {
  $parentName = $_.PSChildName
  Get-ChildItem $_.PSPath -ErrorAction SilentlyContinue | ForEach-Object {
    $ip = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
    $desc = [string]$ip.DeviceDesc
    if ($desc -match ';(.+)$') { $desc = $Matches[1] }
    $result.usbDevices += [ordered]@{
      name = if ($ip.FriendlyName) { [string]$ip.FriendlyName } else { $desc }
      pnpClass = [string]$ip.Class
      deviceId = "USB\\$parentName\\$($_.PSChildName)"
      service = [string]$ip.Service
    }
  }
}

$renderRoot = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\Render'
Get-ChildItem $renderRoot -ErrorAction SilentlyContinue | ForEach-Object {
  $st = (Get-ItemProperty $_.PSPath -Name DeviceState -ErrorAction SilentlyContinue).DeviceState
  if ($st -ne 1) { return }
  $guid = $_.PSChildName
  $p = Get-ItemProperty "$($_.PSPath)\\Properties" -ErrorAction SilentlyContinue
  $desc = [string]$p.'{a45c254e-df1c-4efd-8020-67d146a850e0},2'
  $iface = [string]$p.'{b3f8fa53-0004-438e-9003-51a46e139bfc},6'
  $name = if ($iface) { "$desc ($iface)" } else { $desc }
  $fmtInfo = $null
  $sysFxDisabled = $null
  $apoHooked = $false
  if ($p) {
    $fmt = $p.'{f19f064d-082c-4e27-bc73-6882a1bb8e4c},0'
    if ($fmt -and $fmt.Length -ge 24) {
      $tag = [BitConverter]::ToUInt16($fmt, 8)
      $ch = [BitConverter]::ToUInt16($fmt, 10)
      $rate = [BitConverter]::ToUInt32($fmt, 12)
      $bits = [BitConverter]::ToUInt16($fmt, 22)
      $validBits = $bits
      if ($tag -eq 65534 -and $fmt.Length -ge 28) {
        $validBits = [BitConverter]::ToUInt16($fmt, 26)
      }
      $fmtInfo = [ordered]@{
        formatTag = $tag
        channels = $ch
        sampleRate = $rate
        bitsPerSample = $bits
        validBitsPerSample = $validBits
      }
    }
    $fx = $p.'{1da5d803-d492-4edd-8c23-e0c0ffee7f0e},5'
    if ($null -ne $fx) { $sysFxDisabled = ([int]$fx -ne 0) }
  }
  $fxReg = "$($_.PSPath)\\FxProperties"
  if (Test-Path $fxReg) {
    $fp = Get-ItemProperty $fxReg -ErrorAction SilentlyContinue
    $vals = ($fp.PSObject.Properties | Where-Object { $_.Name -like '{*}*' } | ForEach-Object { [string]$_.Value }) -join ' '
    if ($vals -match 'E696F31E-B716-43D5-8455-5166039B28B5' -or $vals -match 'EC1CC9CE-CE64-4803-A82E-272E97A14056') {
      $apoHooked = $true
    }
  }
  if (-not $apoHooked -and (Test-Path "HKLM:\\SOFTWARE\\EqualizerAPO\\Child APOs\\$guid")) {
    $apoHooked = $true
  }
  $result.endpoints += [ordered]@{
    name = $name
    deviceId = "SWD\\MMDEVAPI\\{0.0.0.00000000}.$guid"
    guid = $guid
    status = 'OK'
    isMoonriver = ($name -match 'Moonriver|MOONDROP')
    format = $fmtInfo
    sysFxDisabled = $sysFxDisabled
    apoHooked = $apoHooked
  }
}

$result | ConvertTo-Json -Depth 6 -Compress
`;

  let raw;
  try {
    const out = await runPowerShell(ps, 15000);
    raw = JSON.parse(out || '{}');
  } catch (err) {
    // On transient timeout/error, preserve last valid cached scan instead of flashing false "disconnected"
    const cached = loadCachedScan();
    if (cached) {
      return { ...cached, stale: true, error: err.message };
    }
    raw = { usbDevices: [], endpoints: [], error: err.message, scannedAt: new Date().toISOString() };
  }

  const usbDevices = Array.isArray(raw.usbDevices) ? raw.usbDevices : raw.usbDevices ? [raw.usbDevices] : [];
  const endpoints = Array.isArray(raw.endpoints) ? raw.endpoints : raw.endpoints ? [raw.endpoints] : [];

  const audioUsb =
    usbDevices.find((d) => /ctuac|ctusb|moondrop|comtrue|usbaudio2|savitech/i.test(d.service || '')) ||
    usbDevices.find((d) => /MI_00/i.test(d.deviceId || '')) ||
    usbDevices.find((d) => d.service && !/usbccgp|hidusb/i.test(d.service)) ||
    usbDevices[0] ||
    null;
  const moonriverEp = endpoints.find((e) => e.isMoonriver) || null;
  const apo = getApoStatus(moonriverEp ? moonriverEp.guid : null);
  apo.hookedOnDevice = Boolean(moonriverEp && moonriverEp.apoHooked);

  let model = '未检测到水月雨 DAC';
  let vid = null;
  let pid = null;
  if (moonriverEp) {
    if (audioUsb && audioUsb.deviceId) {
      const vm = audioUsb.deviceId.match(/VID_([0-9A-Fa-f]{4})/i);
      const pm = audioUsb.deviceId.match(/PID_([0-9A-Fa-f]{4})/i);
      vid = vm ? vm[1].toUpperCase() : null;
      pid = pm ? pm[1].toUpperCase() : null;
    }
    if (vid === '2FC6' && pid === 'F06B') model = 'MOONDROP Moonriver2 Ti';
    else {
      const m = moonriverEp.name.match(/\(([^)]+)\)/);
      model = m ? m[1] : moonriverEp.name;
    }
  }

  const connected = Boolean(moonriverEp);
  const fmt = moonriverEp ? moonriverEp.format : null;
  const bits = fmt ? fmt.bitsPerSample : null;
  const rate = fmt ? fmt.sampleRate : null;
  const driver = connected && audioUsb ? (audioUsb.service || 'unknown') : null;
  const isOfficialDriver = Boolean(driver && /moondrop|comtrue|ctusb|ctuac|savitech|bra/i.test(driver));
  const sysFxDisabled = moonriverEp ? moonriverEp.sysFxDisabled : null;

  const checks = [];
  let score = 0;

  if (connected) {
    score += 25;
    checks.push({
      id: 'dac-link',
      title: `USB 解码器已锁定：${model}`,
      detail: `VID_${vid || '----'} · PID_${pid || '----'} · 端点「${moonriverEp ? moonriverEp.name : 'USB 复合设备'}」`,
      severity: 'ok'
    });
  } else {
    checks.push({
      id: 'dac-link',
      title: '未检测到 Moonriver2 Ti',
      detail: '请检查 USB-C 连接线（建议使用原装双 C 数据线或直插主板后置口）。',
      severity: 'critical'
    });
  }

  if (bits !== null && rate !== null) {
    if (bits >= 24) {
      score += 30;
      const tip = bits === 32 ? '已发挥 32-bit 满额数字动态余量（配合负 Preamp 零量化损耗）。' : '24-bit 动态约 144 dB，建议顺手切到 32-bit 更佳。';
      checks.push({
        id: 'shared-format',
        title: `Windows 共享格式：${bits}-bit / ${(rate / 1000).toFixed(rate % 1000 === 0 ? 0 : 1)} kHz`,
        detail: tip + (rate >= 48000 ? '' : '（推荐至少 48 kHz）。'),
        severity: bits === 32 ? 'ok' : 'info',
        action: bits === 32 ? null : 'open-sound-panel',
        actionLabel: '打开声音属性'
      });
    } else {
      score += 5;
      checks.push({
        id: 'shared-format',
        title: `共享格式瓶颈：${bits}-bit / ${(rate / 1000).toFixed(0)} kHz`,
        detail: '16-bit 动态仅 96 dB（损耗约 35 dB）。打开声音面板 → 双击 Moonriver2 Ti → 高级 → 设为 32 位 / 48 kHz 或以上。',
        severity: 'critical',
        action: 'open-sound-panel',
        actionLabel: '打开声音面板'
      });
    }
  } else if (connected) {
    checks.push({
      id: 'shared-format',
      title: '无法读取共享模式位深/采样率',
      detail: '可在 Windows 声音控制面板 → 高级中手动确认已设为 32-bit。',
      severity: 'info',
      action: 'open-sound-panel',
      actionLabel: '打开声音面板'
    });
  }

  if (connected) {
    if (isOfficialDriver) {
      score += 15;
      checks.push({
        id: 'usb-driver',
        title: `官方 USB Audio 驱动已就绪 (${driver})`,
        detail: '支持 ASIO 独占直通与最高 32-bit/768 kHz、DSD256 硬解。',
        severity: 'ok'
      });
    } else {
      score += 10;
      checks.push({
        id: 'usb-driver',
        title: `Windows UAC2 驱动 (${driver || 'usbaudio2'})`,
        detail: '日常 32-bit 与 APO 稳定；若需 ASIO 硬解 DSD256，可安装官方驱动。',
        severity: 'info',
        action: 'open-driver-page',
        actionLabel: '官方驱动'
      });
    }
  }

  if (apo.installed) {
    if (apo.hookedOnDevice && apo.included) {
      score += 30;
      checks.push({
        id: 'apo-engine',
        title: 'Equalizer APO 全局引擎已就绪并绑定',
        detail: '网易云音乐、QQ音乐、Apple Music、B站与游戏音频均已接入本调音台（仅作用于 Moonriver2 Ti，不影响外放与蓝牙）。',
        severity: 'ok',
        action: 'open-apo-configurator',
        actionLabel: '打开设备选择器'
      });
    } else if (!apo.hookedOnDevice) {
      score += 12;
      checks.push({
        id: 'apo-engine',
        title: 'Equalizer APO 已安装，但尚未勾选 Moonriver2 Ti',
        detail: '请打开 Equalizer APO Device Selector，在 Playback devices 中勾选 MOONDROP Moonriver2 Ti，并按提示重启音频服务或电脑。',
        severity: 'warn',
        action: 'open-apo-configurator',
        actionLabel: '打开设备选择器'
      });
    } else {
      score += 20;
      checks.push({
        id: 'apo-engine',
        title: 'Equalizer APO 已安装，待挂载 meteor-studio.txt',
        detail: '点击下方按钮在 config.txt 中添加一条 Include（不会删除你原有的任何配置）。',
        severity: 'warn',
        action: 'bind-apo-config',
        actionLabel: '一键挂载配置'
      });
    }
  } else {
    checks.push({
      id: 'apo-engine',
      title: 'Equalizer APO 未安装',
      detail: '内置引擎已可直通本地音频；安装 Equalizer APO 后可接管网易云、QQ音乐、Apple Music 与全系统音频。',
      severity: 'warn',
      action: 'install-apo',
      actionLabel: '安装步骤'
    });
  }

  if (sysFxDisabled === true && apo.installed) {
    checks.push({
      id: 'sysfx',
      title: '注意：Windows「启用音频增强」可能已关闭',
      detail: 'Equalizer APO 依赖系统 APO 管线工作；若发现全局 EQ 无变化，请在声音属性 → 高级中保持「启用音频增强」开启（但务必关闭“空间音效”）。',
      severity: 'warn',
      action: 'open-sound-panel',
      actionLabel: '检查声音属性'
    });
  }

  const report = {
    scannedAt: raw.scannedAt || new Date().toISOString(),
    error: raw.error || null,
    score: Math.min(100, Math.max(0, score)),
    connected,
    device: {
      model,
      vid,
      pid,
      driver,
      isOfficialDriver,
      endpointName: moonriverEp ? moonriverEp.name : null,
      endpointGuid: moonriverEp ? moonriverEp.guid : null,
      format: fmt,
      sysFxDisabled
    },
    endpoints,
    apo,
    checks
  };

  if (!raw.error && raw.scannedAt && endpoints.length > 0) {
    saveCachedScan(report);
  }
  return report;
}

function writeApoConfig({ content }) {
  if (!fs.existsSync(APO_CONFIG_DIR)) {
    return {
      ok: false,
      reason: 'not-installed',
      message: '未检测到 Equalizer APO 配置目录（C:\\Program Files\\EqualizerAPO\\config）。'
    };
  }
  try {
    fs.writeFileSync(APO_METEOR_CONFIG, content, 'utf8');
    return {
      ok: true,
      path: APO_METEOR_CONFIG,
      updatedAt: new Date().toISOString()
    };
  } catch (err) {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    const staged = path.join(STATE_DIR, 'meteor-studio.txt');
    fs.writeFileSync(staged, content, 'utf8');
    return {
      ok: false,
      reason: 'permission-denied',
      needsElevation: true,
      stagedPath: staged,
      message: `无写入权限：${err.message}。可在「潜能诊断」中一键授权 EqualizerAPO\\config 写权限。`
    };
  }
}

function bindApoInclude() {
  if (!fs.existsSync(APO_CONFIG_DIR)) {
    return { ok: false, message: 'Equalizer APO 尚未安装。' };
  }
  try {
    if (!fs.existsSync(APO_METEOR_CONFIG)) {
      fs.writeFileSync(APO_METEOR_CONFIG, '# METEOR // TI — Initialized\n', 'utf8');
    }
    let current = '';
    if (fs.existsSync(APO_MAIN_CONFIG)) {
      current = fs.readFileSync(APO_MAIN_CONFIG, 'utf8');
    }
    if (!/^\s*Include\s*:\s*meteor-studio\.txt\s*$/im.test(current)) {
      const sep = current.length > 0 && !current.endsWith('\n') ? '\n' : '';
      const next = `${current}${sep}\n# METEOR // TI Auto-Include (scoped to Moonriver2 Ti inside meteor-studio.txt)\nInclude: meteor-studio.txt\n`;
      fs.writeFileSync(APO_MAIN_CONFIG, next, 'utf8');
    }
    return { ok: true, message: '已成功将 meteor-studio.txt 挂载到 Equalizer APO 的 config.txt。' };
  } catch (err) {
    return { ok: false, needsElevation: true, message: `写入 config.txt 需要管理员权限：${err.message}` };
  }
}

function openSoundPanel() {
  spawn('rundll32.exe', ['shell32.dll,Control_RunDLL', 'mmsys.cpl,,0'], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
  return { ok: true };
}

function openApoConfigurator() {
  const exe = [
    path.join(APO_DIR, 'DeviceSelector.exe'),
    path.join(APO_DIR, 'Configurator.exe')
  ].find((p) => fs.existsSync(p));
  if (!exe) return { ok: false, message: '未找到 DeviceSelector.exe 或 Configurator.exe。' };
  spawn('powershell.exe', [
    '-NoProfile', '-Command', `Start-Process -FilePath '${exe.replace(/'/g, "''")}' -Verb RunAs`
  ], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return { ok: true };
}

function restartAudioService() {
  spawn(
    'powershell.exe',
    ['-NoProfile', '-Command', "Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -ArgumentList '-NoProfile -Command Restart-Service -Name Audiosrv -Force'"],
    { detached: true, stdio: 'ignore', windowsHide: true }
  ).unref();
  return { ok: true };
}

function loadUserState() {
  try {
    if (!fs.existsSync(STATE_FILE)) return null;
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function saveUserState(state) {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

module.exports = {
  scanHardware,
  loadCachedScan,
  writeApoConfig,
  bindApoInclude,
  openSoundPanel,
  openApoConfigurator,
  restartAudioService,
  loadUserState,
  saveUserState,
  isAllowedUrl,
  APO_CONFIG_DIR
};
