'use strict';

const { spawn } = require('child_process');
const readline = require('readline');

const PS_WORKER = `
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]
function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  [void]$netTask.Wait(1800)
  return $netTask.Result
}
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties,Windows.Media.Control,ContentType=WindowsRuntime]

$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
Write-Output 'READY'
[Console]::Out.Flush()

function Pick-Session {
  if (-not $mgr) { return $null }
  $all = $mgr.GetSessions()
  $best = $null
  foreach ($s in $all) {
    $aid = [string]$s.SourceAppUserModelId
    if ($aid -match 'electron\\.exe|meteor-studio') { continue }
    $pb = $s.GetPlaybackInfo()
    if ($pb -and $pb.PlaybackStatus.ToString() -eq 'Playing') { return $s }
    if (-not $best) { $best = $s }
  }
  $cur = $mgr.GetCurrentSession()
  if ($cur -and ([string]$cur.SourceAppUserModelId) -notmatch 'electron\\.exe|meteor-studio') {
    if (-not $best) { return $cur }
  }
  return $best
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $cmd = $line.Trim()
  try {
    $s = Pick-Session
    if ($cmd -eq 'toggle' -and $s) { [void](Await ($s.TryTogglePlayPauseAsync()) ([bool])) }
    elseif ($cmd -eq 'play' -and $s) { [void](Await ($s.TryPlayAsync()) ([bool])) }
    elseif ($cmd -eq 'pause' -and $s) { [void](Await ($s.TryPauseAsync()) ([bool])) }
    elseif ($cmd -eq 'next' -and $s) { [void](Await ($s.TrySkipNextAsync()) ([bool])) }
    elseif ($cmd -eq 'prev' -and $s) { [void](Await ($s.TrySkipPreviousAsync()) ([bool])) }

    if ($s) {
      $props = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $pb = $s.GetPlaybackInfo()
      $obj = [ordered]@{
        active = $true
        appId = [string]$s.SourceAppUserModelId
        title = if ($props) { [string]$props.Title } else { '' }
        artist = if ($props) { [string]$props.Artist } else { '' }
        album = if ($props) { [string]$props.AlbumTitle } else { '' }
        status = if ($pb) { $pb.PlaybackStatus.ToString() } else { 'Stopped' }
      }
      Write-Output ($obj | ConvertTo-Json -Compress)
    } else {
      Write-Output '{"active":false}'
    }
  } catch {
    Write-Output '{"active":false}'
  }
  [Console]::Out.Flush()
}
`;

function friendlyAppName(appId) {
  const s = (appId || '').toLowerCase();
  if (!s) return '系统媒体';
  if (s.includes('bilibili')) return '哔哩哔哩';
  if (s.includes('msedge') || s.includes('edge')) return 'Edge';
  if (s.includes('chrome')) return 'Chrome';
  if (s.includes('firefox')) return 'Firefox';
  if (s.includes('brave')) return 'Brave';
  if (s.includes('cloudmusic')) return '网易云音乐';
  if (s.includes('qqmusic')) return 'QQ 音乐';
  if (s.includes('applemusic')) return 'Apple Music';
  if (s.includes('spotify')) return 'Spotify';
  if (s.includes('kugou')) return '酷狗音乐';
  if (s.includes('kuwo')) return '酷我音乐';
  if (s.includes('foobar')) return 'foobar2000';
  if (s.includes('potplayer')) return 'PotPlayer';
  if (s.includes('vlc')) return 'VLC';
  if (s.includes('yesplaymusic') || s.includes('lx-music')) return '音乐播放器';
  const base = appId.split(/[\\!]/).pop() || appId;
  return base.replace(/\.exe$/i, '').slice(0, 14);
}

class SmtcBridge {
  constructor() {
    this.proc = null;
    this.ready = false;
    this.readyWaiters = [];
    this.queue = [];
    this.inFlight = null;
    this.lastState = { active: false, appId: '', appName: '', title: '', artist: '', album: '', status: 'Stopped' };
  }

  ensureStarted() {
    if (this.proc && !this.proc.killed) return;
    const encoded = Buffer.from(PS_WORKER, 'utf16le').toString('base64');
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }
    );
    this.proc = proc;
    this.ready = false;

    const rl = readline.createInterface({ input: proc.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!this.ready) {
        if (trimmed === 'READY') {
          this.ready = true;
          this.readyWaiters.forEach((r) => r());
          this.readyWaiters = [];
          this.pump();
        }
        return;
      }
      if (this.inFlight) {
        const cur = this.inFlight;
        this.inFlight = null;
        clearTimeout(cur.timer);
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && parsed.active) {
            this.lastState = {
              active: true,
              appId: parsed.appId || '',
              appName: friendlyAppName(parsed.appId),
              title: parsed.title || '',
              artist: parsed.artist || '',
              album: parsed.album || '',
              status: parsed.status || 'Paused'
            };
          } else {
            this.lastState = { active: false, appId: '', appName: '', title: '', artist: '', album: '', status: 'Stopped' };
          }
          cur.resolve(this.lastState);
        } catch {
          cur.resolve(this.lastState);
        }
        this.pump();
      }
    });

    proc.on('exit', () => {
      this.proc = null;
      this.ready = false;
      if (this.inFlight) {
        clearTimeout(this.inFlight.timer);
        this.inFlight.resolve(this.lastState);
        this.inFlight = null;
      }
      while (this.queue.length > 0) {
        this.queue.shift().resolve(this.lastState);
      }
    });
  }

  pump() {
    if (!this.ready || this.inFlight || this.queue.length === 0 || !this.proc) return;
    const job = this.queue.shift();
    this.inFlight = job;
    job.timer = setTimeout(() => {
      if (this.inFlight === job) {
        this.inFlight = null;
        job.resolve(this.lastState);
        this.pump();
      }
    }, 2500);
    try {
      this.proc.stdin.write(`${job.cmd}\n`, 'utf8');
    } catch {
      clearTimeout(job.timer);
      this.inFlight = null;
      job.resolve(this.lastState);
    }
  }

  send(cmd) {
    this.ensureStarted();
    // Collapse redundant pending 'get' requests
    if (cmd === 'get' && this.queue.some((q) => q.cmd === 'get')) {
      return Promise.resolve(this.lastState);
    }
    return new Promise((resolve) => {
      this.queue.push({ cmd, resolve, timer: null });
      if (this.ready) this.pump();
    });
  }

  getNow() {
    return this.send('get');
  }

  control(action) {
    if (!['toggle', 'play', 'pause', 'next', 'prev'].includes(action)) {
      return Promise.resolve(this.lastState);
    }
    return this.send(action);
  }

  dispose() {
    if (this.proc && !this.proc.killed) {
      try { this.proc.kill(); } catch { /* ignore */ }
    }
    this.proc = null;
    this.ready = false;
  }
}

const smtc = new SmtcBridge();
module.exports = { smtc };
