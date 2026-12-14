const { app, BrowserWindow, ipcMain, globalShortcut, Tray, Menu, shell, nativeImage, dialog } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs/promises');
const { exec } = require('child_process');
const net = require('./net');
const ai = require('./ai');

const SIZE = { width: 1120, height: 820, minWidth: 400, minHeight: 520 };
const ICON = path.join(__dirname, 'tray.png');
const APP_ICON = path.join(__dirname, 'icon.png');
const UPDATE_EVERY = 4 * 60 * 60 * 1000;

app.setPath('userData', path.join(app.getPath('appData'), 'Compositor'));

let win = null;
let tray = null;
let quitting = false;

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow() {
  win = new BrowserWindow({
    ...SIZE,
    frame: false,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#121212',
    icon: APP_ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', showWindow);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.on('closed', () => { win = null; });
}

function createTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(ICON));
    tray.setToolTip('Gambiarra');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir', click: showWindow },
      { type: 'separator' },
      { label: 'Sair', click: () => { quitting = true; app.quit(); } }
    ]));
    tray.on('click', showWindow);
  } catch {
    tray = null;
  }
}

function notify(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

const tempFile = (file) => {
  const full = path.resolve(String(file || ''));
  return path.dirname(full) === path.resolve(os.tmpdir()) && path.basename(full).startsWith('compositor-') ? full : null;
};

ipcMain.handle('os:platform', () => process.platform);
ipcMain.handle('os:tmpdir', () => os.tmpdir());
ipcMain.handle('app:version', () => app.getVersion());

ipcMain.handle('win:hide', () => { if (win) win.minimize(); });
ipcMain.handle('win:show', () => showWindow());
ipcMain.handle('win:minimize', () => { if (win) win.minimize(); });
ipcMain.handle('win:close', () => { if (!win) return; if (tray) win.hide(); else win.minimize(); });
ipcMain.handle('win:ismax', () => !!win && win.isMaximized());
ipcMain.handle('win:max', () => {
  if (!win) return false;
  if (win.isMaximized()) win.unmaximize(); else win.maximize();
  return win.isMaximized();
});
ipcMain.handle('win:place', (_e, placement) => {
  if (!win) return SIZE;
  const p = placement || {};
  const [w, h] = win.getSize();
  if (Number(p.width) > 0 || Number(p.height) > 0) win.setSize(Math.round(Number(p.width) || w), Math.round(Number(p.height) || h));
  const [width, height] = win.getSize();
  return { width, height };
});

ipcMain.handle('shortcut:register', (_e, accelerator) => {
  const acc = String(accelerator || '');
  try {
    if (globalShortcut.isRegistered(acc)) globalShortcut.unregister(acc);
    return globalShortcut.register(acc, () => notify('shortcut', acc));
  } catch {
    return false;
  }
});

ipcMain.handle('proc:exec', (_e, command, options) => new Promise((resolve) => {
  const timeout = Math.min(Math.max(Number(options && options.timeout) || 15000, 1000), 120000);
  exec(String(command), { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
    resolve({
      stdout: String(stdout || ''),
      stderr: String(stderr || ''),
      code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
      signal: (err && err.signal) || null,
      truncated: false
    });
  });
}));

ipcMain.handle('fs:write', async (_e, file, data, encoding) => {
  const full = tempFile(file);
  if (!full) throw new Error('EPERM: fora da pasta temporária');
  await fs.writeFile(full, Buffer.from(String(data || ''), encoding === 'base64' ? 'base64' : 'utf8'));
});
ipcMain.handle('fs:rm', async (_e, file) => {
  const full = tempFile(file);
  if (full) await fs.rm(full, { force: true });
});

ipcMain.handle('ai:status', () => ai.status(app.getPath('userData')));
ipcMain.handle('ai:recheck', () => ai.recheck(app.getPath('userData')));
ipcMain.handle('ai:pick', async () => {
  const res = await dialog.showOpenDialog(win, {
    title: 'Escolha o claude ou o codex',
    properties: ['openFile'],
    filters: [{ name: 'Claude Code ou Codex', extensions: process.platform === 'win32' ? ['exe', 'cmd'] : ['*'] }]
  });
  if (res.canceled || !res.filePaths.length) return { cancelled: true };
  return ai.setManual(app.getPath('userData'), res.filePaths[0]);
});
ipcMain.handle('ai:ask', (_e, turns) => ai.ask(turns, app.getPath('userData')));
ipcMain.handle('ai:cancel', () => ai.cancel());

ipcMain.handle('net:http', (_e, method, url, body, files) => net.send(method, url, body, files));

let updater = null;
let updateState = { state: 'idle' };

function setUpdate(next) {
  updateState = next;
  notify('update', updateState);
}

function initUpdater() {
  if (!app.isPackaged) return;
  try { updater = require('electron-updater').autoUpdater; } catch { return; }
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = true;
  updater.on('update-available', (info) => setUpdate({ state: 'available', version: info.version }));
  updater.on('update-not-available', () => { if (updateState.state !== 'ready') setUpdate({ state: 'none' }); });
  updater.on('download-progress', (p) => setUpdate({ state: 'downloading', version: updateState.version, percent: Math.round(p.percent || 0) }));
  updater.on('update-downloaded', (info) => setUpdate({ state: 'ready', version: info.version }));
  updater.on('error', () => { if (updateState.state === 'downloading') setUpdate({ state: 'error', version: updateState.version }); });
  const check = () => { if (updateState.state !== 'downloading' && updateState.state !== 'ready') updater.checkForUpdates().catch(() => {}); };
  setTimeout(check, 4000);
  setInterval(check, UPDATE_EVERY);
}

ipcMain.handle('update:state', () => updateState);
ipcMain.handle('update:check', async () => {
  if (!updater) return { state: 'unsupported' };
  if (updateState.state === 'downloading' || updateState.state === 'ready') return updateState;
  try { await updater.checkForUpdates(); } catch { return { state: 'error' }; }
  return updateState;
});
ipcMain.handle('update:download', async () => {
  if (!updater || updateState.state !== 'available') return updateState;
  setUpdate({ state: 'downloading', version: updateState.version, percent: 0 });
  updater.downloadUpdate().catch(() => setUpdate({ state: 'error', version: updateState.version }));
  return updateState;
});
ipcMain.handle('update:install', () => {
  if (!updater || updateState.state !== 'ready') return updateState;
  quitting = true;
  setImmediate(() => updater.quitAndInstall(true, true));
  return updateState;
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('app.compositor.desktop');
    createWindow();
    createTray();
    initUpdater();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => globalShortcut.unregisterAll());
}
