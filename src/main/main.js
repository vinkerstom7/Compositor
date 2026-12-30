const { app, ipcMain, globalShortcut, powerMonitor, Notification, Tray, Menu, shell, nativeImage, dialog, clipboard } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs/promises');
const { exec } = require('child_process');
const net = require('./net');
const ai = require('./ai');
const bot = require('./bot');
const files = require('./files');
const notices = require('./notices');
const windows = require('./window');

const TRAY_ICON = path.join(__dirname, 'tray.png');
const APP_ICON = path.join(__dirname, 'icon.png');
const UPDATE_EVERY = 4 * 60 * 60 * 1000;
const PULSE = 15000;
const HIDDEN = '--oculto';
const TOASTS = '{45282D2B-05F3-4024-B06C-B352B928E3B1}';
const CHANNEL = /^https:\/\/discord\.com\/channels\/(\d{5,25})\/(\d{5,25})(?:\/(\d{5,25}))?$/;

app.setPath('userData', path.join(app.getPath('appData'), 'Compositor'));
app.commandLine.appendSwitch('lang', 'pt-BR');

let tray = null;

function notify(channel, payload) {
  const win = windows.get();
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function createTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(TRAY_ICON));
    tray.setToolTip('Gambiarra');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir', click: windows.show },
      { type: 'separator' },
      { label: 'Sair', click: () => app.quit() }
    ]));
    tray.on('click', windows.show);
  } catch {
    tray = null;
  }
}

const tempFile = (file) => {
  const full = path.resolve(String(file || ''));
  return path.dirname(full) === path.resolve(os.tmpdir()) && path.basename(full).startsWith('compositor-') ? full : null;
};

async function openDiscord(link) {
  const m = CHANNEL.exec(String(link || ''));
  if (!m) return false;
  const target = [m[1], m[2], m[3]].filter(Boolean).join('/');
  try {
    await shell.openExternal(`discord://-/channels/${target}`);
  } catch {
    await shell.openExternal(m[0]);
  }
  return true;
}

ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:discord', (_e, link) => openDiscord(link));
ipcMain.handle('app:copy', (_e, text) => clipboard.writeText(String(text || '')));
ipcMain.handle('app:autostart', (_e, on) => {
  if (!app.isPackaged) return { available: false, on: false };
  if (typeof on === 'boolean') app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN] });
  return { available: true, on: app.getLoginItemSettings({ args: [HIDDEN] }).openAtLogin };
});

ipcMain.handle('win:show', () => windows.show());
ipcMain.handle('win:minimize', () => windows.minimize());
ipcMain.handle('win:close', () => (tray ? windows.hide() : windows.minimize()));
ipcMain.handle('win:max', () => windows.toggleMax());
ipcMain.handle('win:state', () => windows.view());
ipcMain.handle('win:pin', (_e, on) => windows.pin(on));

ipcMain.handle('notice:show', (_e, note) => notices.show(note, APP_ICON, (id) => {
  windows.show();
  notify('notice', id);
}));
ipcMain.handle('notice:mark', (_e, count, picture) => notices.mark({ win: windows.get(), tray, trayPath: TRAY_ICON, count: Number(count) || 0, picture }));
ipcMain.handle('notice:system', () => { if (process.platform === 'win32') shell.openExternal('ms-settings:notifications'); });

function startPulse() {
  const beat = () => notify('pulse');
  setInterval(beat, PULSE);
  for (const event of ['resume', 'unlock-screen']) powerMonitor.on(event, beat);
}

let shortcut = '';
ipcMain.handle('shortcut:set', (_e, accelerator) => {
  const next = String(accelerator || '');
  if (next && next === shortcut) return true;
  let ok = false;
  try { ok = globalShortcut.register(next, () => notify('shortcut')); } catch {}
  if (!ok) return false;
  if (shortcut) globalShortcut.unregister(shortcut);
  shortcut = next;
  return true;
});

ipcMain.handle('proc:exec', (_e, command, options) => new Promise((resolve) => {
  const timeout = Math.min(Math.max(Number(options && options.timeout) || 15000, 1000), 120000);
  exec(String(command), { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
    resolve({ stdout: String(stdout || ''), stderr: String(stderr || ''), code: error ? (typeof error.code === 'number' ? error.code : 1) : 0 });
  });
}));

ipcMain.handle('temp:dir', () => os.tmpdir());
ipcMain.handle('temp:write', async (_e, file, data) => {
  const full = tempFile(file);
  if (!full) throw new Error('EPERM: fora da pasta temporária');
  await fs.writeFile(full, Buffer.from(data));
});
ipcMain.handle('temp:remove', async (_e, file) => {
  const full = tempFile(file);
  if (full) await fs.rm(full, { force: true });
});

ipcMain.handle('file:thumb', (_e, link, width, height) => files.thumb(link, width, height));
ipcMain.handle('file:save', (_e, link, name) => files.save(link, name));
ipcMain.handle('file:reveal', (_e, file) => files.reveal(file));

ipcMain.handle('ai:status', () => ai.status(app.getPath('userData')));
ipcMain.handle('ai:recheck', () => ai.recheck(app.getPath('userData')));
ipcMain.handle('ai:pick', async () => {
  const res = await dialog.showOpenDialog(windows.get(), {
    title: 'Escolha o claude ou o codex',
    properties: ['openFile'],
    filters: [{ name: 'Claude Code ou Codex', extensions: process.platform === 'win32' ? ['exe', 'cmd'] : ['*'] }]
  });
  if (res.canceled || !res.filePaths.length) return { cancelled: true };
  return ai.setManual(app.getPath('userData'), res.filePaths[0]);
});
ipcMain.handle('ai:ask', (_e, turns, pictures) => ai.ask(turns, pictures, app.getPath('userData')));
ipcMain.handle('ai:cancel', () => ai.cancel());

ipcMain.handle('discord:send', (_e, method, url, body, files) => net.send(method, url, body, files));

ipcMain.handle('bot:health', () => bot.health());
ipcMain.handle('bot:linked', () => bot.linked());
ipcMain.handle('bot:pair', () => bot.pair());
ipcMain.handle('bot:claim', () => bot.claim());
ipcMain.handle('bot:cancel', () => bot.cancel());
ipcMain.handle('bot:unlink', () => bot.unlink());
ipcMain.handle('bot:call', (_e, method, route, body, files, template) => bot.call(method, route, body, files, template));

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
  const check = () => {
    if (updateState.state === 'downloading' || updateState.state === 'ready') return;
    updater.checkForUpdates().catch(() => {});
  };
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
  if (!updater || !['available', 'error'].includes(updateState.state)) return updateState;
  const { version } = updateState;
  setUpdate({ state: 'downloading', version, percent: 0 });
  updater.downloadUpdate().catch(() => setUpdate({ state: 'error', version }));
  return updateState;
});
ipcMain.handle('update:install', () => {
  if (!updater || updateState.state !== 'ready') return updateState;
  setImmediate(() => updater.quitAndInstall(true, true));
  return updateState;
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', windows.show);
  app.whenReady().then(() => {
    if (process.platform === 'win32') {
      app.setAppUserModelId('app.compositor.desktop');
      app.setToastActivatorCLSID(TOASTS);
      Notification.handleActivation(() => windows.show());
    }
    createTray();
    const win = windows.create({
      icon: APP_ICON,
      preload: path.join(__dirname, 'preload.js'),
      page: path.join(__dirname, '..', 'renderer', 'index.html'),
      hidden: process.argv.includes(HIDDEN) && !!tray,
      onState: (state) => notify('window', state)
    });
    win.on('show', notices.markAgain);
    startPulse();
    initUpdater();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => globalShortcut.unregisterAll());
}
