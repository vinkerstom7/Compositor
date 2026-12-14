const { contextBridge, ipcRenderer } = require('electron');

const call = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
const PERMISSIONS = { notifications: 'granted', shortcuts: 'granted', overlay: 'granted', 'menu-bar': 'granted', 'full-access': 'granted' };

const shortcuts = new Map();
ipcRenderer.on('shortcut', (_e, accelerator) => {
  const fn = shortcuts.get(accelerator);
  if (fn) fn();
});

const updateListeners = new Set();
ipcRenderer.on('update', (_e, state) => updateListeners.forEach((fn) => fn(state)));

const desktop = {
  permissions: {
    state: async (name) => (name ? PERMISSIONS[name] || 'unavailable' : { ...PERMISSIONS }),
    request: async () => ({ ...PERMISSIONS }),
    manage: async () => {}
  },
  window: {
    hide: () => call('win:hide'),
    show: () => call('win:show'),
    place: (placement) => call('win:place', placement),
    setOptions: async (options) => ({ applied: 'now', reloading: false, options })
  },
  app: { dock: { setIcon: async () => ({ written: false }) } },
  os: {
    platform: () => call('os:platform'),
    tmpdir: () => call('os:tmpdir')
  },
  fs: {
    writeFile: (file, data, encoding) => call('fs:write', file, data, encoding),
    rm: (file) => call('fs:rm', file)
  },
  childProcess: {
    exec: (command, options) => call('proc:exec', command, options)
  },
  globalShortcut: {
    register: async (accelerator, callback) => {
      const ok = await call('shortcut:register', accelerator);
      if (ok) shortcuts.set(accelerator, callback);
      return ok;
    }
  },
  native: {
    version: () => call('app:version'),
    win: {
      minimize: () => call('win:minimize'),
      close: () => call('win:close'),
      toggleMax: () => call('win:max'),
      isMax: () => call('win:ismax')
    },
    http: (method, url, body, files) => call('net:http', method, url, body, files),
    ai: {
      status: () => call('ai:status'),
      recheck: () => call('ai:recheck'),
      pick: () => call('ai:pick'),
      ask: (turns) => call('ai:ask', turns),
      cancel: () => call('ai:cancel')
    },
    update: {
      state: () => call('update:state'),
      check: () => call('update:check'),
      download: () => call('update:download'),
      install: () => call('update:install'),
      on: (fn) => { updateListeners.add(fn); }
    }
  }
};

contextBridge.exposeInMainWorld('claude', { use: async (name) => (name === 'desktop' ? desktop : null) });
