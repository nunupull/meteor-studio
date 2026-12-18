'use strict';

const http = require('http');
const winAudio = require('./win-audio.cjs');
const { smtc } = require('./smtc.cjs');

const PORT = 5180;

function readJson(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; if (body.length > 2_000_000) req.destroy(); });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch { resolve({}); }
    });
  });
}

function sendJson(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (req.method === 'GET' && url.pathname === '/api/hw/scan') {
    return sendJson(res, 200, await winAudio.scanHardware());
  }
  if (req.method === 'GET' && url.pathname === '/api/hw/cached') {
    return sendJson(res, 200, { scan: winAudio.loadCachedScan() });
  }
  if (req.method === 'POST' && url.pathname === '/api/hw/open-sound-panel') {
    return sendJson(res, 200, winAudio.openSoundPanel());
  }
  if (req.method === 'POST' && url.pathname === '/api/hw/open-apo-configurator') {
    return sendJson(res, 200, winAudio.openApoConfigurator());
  }
  if (req.method === 'POST' && url.pathname === '/api/hw/restart-audio') {
    return sendJson(res, 200, winAudio.restartAudioService());
  }
  if (req.method === 'GET' && url.pathname === '/api/media/now') {
    return sendJson(res, 200, await smtc.getNow());
  }
  if (req.method === 'POST' && url.pathname === '/api/media/control') {
    const body = await readJson(req);
    return sendJson(res, 200, await smtc.control(body.action));
  }
  if (req.method === 'POST' && url.pathname === '/api/apo/write') {
    const body = await readJson(req);
    return sendJson(res, 200, winAudio.writeApoConfig(body));
  }
  if (req.method === 'POST' && url.pathname === '/api/apo/bind') {
    return sendJson(res, 200, winAudio.bindApoInclude());
  }
  if (req.method === 'GET' && url.pathname === '/api/state') {
    return sendJson(res, 200, { state: winAudio.loadUserState() });
  }
  if (req.method === 'POST' && url.pathname === '/api/state') {
    const body = await readJson(req);
    return sendJson(res, 200, winAudio.saveUserState(body));
  }
  sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`METEOR // TI local hardware bridge listening on http://127.0.0.1:${PORT}`);
});
