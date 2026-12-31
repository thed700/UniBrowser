'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const handler = (_e, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('uni', {
  tabs: {
    create: (url) => ipcRenderer.send('tabs:new', url),
    close: (id) => ipcRenderer.send('tabs:close', id),
    activate: (id) => ipcRenderer.send('tabs:activate', id),
    navigate: (input) => ipcRenderer.send('tabs:navigate', input),
    back: () => ipcRenderer.send('tabs:back'),
    forward: () => ipcRenderer.send('tabs:forward'),
    reload: () => ipcRenderer.send('tabs:reload'),
    onChange: on('tabs'),
  },
  media: {
    onChange: on('candidates'),
    download: (candidateId) => ipcRenderer.send('dl:candidate', candidateId),
    downloadPage: (mode) => ipcRenderer.send('dl:page', mode),
  },
  downloads: {
    addUrl: (url) => ipcRenderer.send('dl:url', url),
    pause: (id) => ipcRenderer.send('dl:pause', id),
    resume: (id) => ipcRenderer.send('dl:resume', id),
    cancel: (id) => ipcRenderer.send('dl:cancel', id),
    remove: (id) => ipcRenderer.send('dl:remove', id),
    reveal: (id) => ipcRenderer.send('dl:reveal', id),
    onChange: on('downloads'),
  },
  ui: {
    setPanel: (open) => ipcRenderer.send('ui:panel', open),
    setAdblock: (on_) => ipcRenderer.send('adblock:set', on_),
    onAdblock: on('adblock'),
  },
});
