const { contextBridge, ipcRenderer } = require('electron');

const call = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
const listen = (channel) => {
  const listeners = new Set();
  ipcRenderer.on(channel, (_e, payload) => listeners.forEach((fn) => fn(payload)));
  return (fn) => { listeners.add(fn); };
};

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  version: () => call('app:version'),
  copy: (text) => call('app:copy', text),
  openDiscord: (link) => call('app:discord', link),
  autostart: (on) => call('app:autostart', on),
  exec: (command, options) => call('proc:exec', command, options),
  window: {
    show: () => call('win:show'),
    minimize: () => call('win:minimize'),
    close: () => call('win:close'),
    toggleMax: () => call('win:max'),
    state: () => call('win:state'),
    pin: (on) => call('win:pin', on),
    onState: listen('window')
  },
  onPulse: listen('pulse'),
  notice: {
    show: (note) => call('notice:show', note),
    mark: (count, picture) => call('notice:mark', count, picture),
    system: () => call('notice:system'),
    onOpen: listen('notice')
  },
  shortcut: {
    set: (accelerator) => call('shortcut:set', accelerator),
    on: listen('shortcut')
  },
  temp: {
    dir: () => call('temp:dir'),
    write: (file, data) => call('temp:write', file, data),
    remove: (file) => call('temp:remove', file)
  },
  files: {
    thumb: (link, width, height) => call('file:thumb', link, width, height),
    save: (link, name) => call('file:save', link, name),
    reveal: (file) => call('file:reveal', file)
  },
  discord: {
    send: (method, url, body, files) => call('discord:send', method, url, body, files)
  },
  bot: {
    health: () => call('bot:health'),
    linked: () => call('bot:linked'),
    pair: () => call('bot:pair'),
    claim: () => call('bot:claim'),
    cancel: () => call('bot:cancel'),
    unlink: () => call('bot:unlink'),
    call: (method, route, body, files, template) => call('bot:call', method, route, body, files, template)
  },
  ai: {
    status: () => call('ai:status'),
    recheck: () => call('ai:recheck'),
    pick: () => call('ai:pick'),
    ask: (turns, pictures) => call('ai:ask', turns, pictures),
    cancel: () => call('ai:cancel')
  },
  update: {
    state: () => call('update:state'),
    check: () => call('update:check'),
    download: () => call('update:download'),
    install: () => call('update:install'),
    on: listen('update')
  }
});
