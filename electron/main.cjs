'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, session, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const winAudio = require('./win-audio.cjs');
const { smtc } = require('./smtc.cjs');

let mainWindow = null;

const isDev = process.argv.includes('--dev') || !fs.existsSync(path.join(__dirname, '..', 'dist', 'index.html'));

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1120,
    minHeight: 700,
    frame: false,
    backgroundColor: '#E3E5E9',
    title: 'Meteor Studio — 精密声学调音与盲测台',
    icon: path.join(__dirname, '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window:maximized', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window:maximized', false);
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (winAudio.isAllowedUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

app.whenReady().then(() => {
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
    return ['media', 'audioCapture', 'speaker-selection', 'display-capture'].includes(permission);
  });
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(['media', 'audioCapture', 'speaker-selection', 'display-capture'].includes(permission));
  });

  // Allow silent visual-only system loopback capture (for live VU/RTA of external apps like NetEase Cloud Music)
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      if (sources.length > 0) {
        callback({ video: sources[0], audio: 'loopback' });
      } else {
        callback({});
      }
    } catch {
      callback({});
    }
  });

  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:is-maximized', () => mainWindow?.isMaximized() ?? false);

  ipcMain.handle('hw:scan', () => winAudio.scanHardware());
  ipcMain.handle('hw:cached', () => winAudio.loadCachedScan());
  ipcMain.handle('hw:open-sound-panel', () => winAudio.openSoundPanel());
  ipcMain.handle('hw:open-apo-configurator', () => winAudio.openApoConfigurator());
  ipcMain.handle('hw:restart-audio', () => winAudio.restartAudioService());
  ipcMain.handle('media:now', () => smtc.getNow());
  ipcMain.handle('media:control', (_ev, action) => smtc.control(action));
  ipcMain.handle('hw:open-apo-folder', async () => {
    if (fs.existsSync(winAudio.APO_CONFIG_DIR)) {
      await shell.openPath(winAudio.APO_CONFIG_DIR);
      return { ok: true };
    }
    return { ok: false, message: '目录不存在' };
  });
  ipcMain.handle('hw:open-external', async (_ev, url) => {
    if (winAudio.isAllowedUrl(url)) {
      await shell.openExternal(url);
      return { ok: true };
    }
    return { ok: false, message: '链接不在白名单中' };
  });

  ipcMain.handle('apo:write', (_ev, payload) => winAudio.writeApoConfig(payload));
  ipcMain.handle('apo:bind', () => winAudio.bindApoInclude());

  ipcMain.handle('state:load', () => winAudio.loadUserState());
  ipcMain.handle('state:save', (_ev, state) => winAudio.saveUserState(state));

  ipcMain.handle('dialog:save-text', async (_ev, { defaultName, content, filters }) => {
    const res = await dialog.showSaveDialog(mainWindow, {
      defaultPath: defaultName,
      filters: filters || [{ name: 'Text Files', extensions: ['txt'] }]
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(res.filePath, content, 'utf8');
    return { ok: true, filePath: res.filePath };
  });

  ipcMain.handle('dialog:open-text', async (_ev, { title, filters }) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: title || '导入文件',
      properties: ['openFile'],
      filters: filters || [{ name: 'EQ / FR Files', extensions: ['txt', 'csv', 'json'] }]
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true };
    const filePath = res.filePaths[0];
    return {
      ok: true,
      filePath,
      name: path.basename(filePath),
      content: fs.readFileSync(filePath, 'utf8')
    };
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  smtc.dispose();
  if (process.platform !== 'darwin') app.quit();
});
