// Ponte segura entre a página e o processo principal (só estas funções ficam visíveis em window.smartsimHost).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('smartsimHost', {
  metrics: () => ipcRenderer.invoke('ss:metrics'),
  systemInfo: () => ipcRenderer.invoke('ss:system-info'),
  getSettings: () => ipcRenderer.invoke('ss:get-settings'),
  setSettings: (s) => ipcRenderer.invoke('ss:set-settings', s),
  relaunch: () => ipcRenderer.invoke('ss:relaunch'),
  openLogs: () => ipcRenderer.invoke('ss:open-logs'),
  displays: () => ipcRenderer.invoke('ss:displays'),
  autosave: (json) => ipcRenderer.invoke('ss:autosave', json),
  ndiStatus: () => ipcRenderer.invoke('ss:ndi-status'),
  ndiStart: (id, name) => ipcRenderer.invoke('ss:ndi-start', id, name),
  ndiFrame: (id, w, h, fps, data) => ipcRenderer.invoke('ss:ndi-frame', id, w, h, fps, data),
  ndiStop: (id) => ipcRenderer.invoke('ss:ndi-stop', id),
  pixeraCall: (host, port, calls) => ipcRenderer.invoke('ss:pixera-call', host, port, calls),
  loadAutosave: () => ipcRenderer.invoke('ss:autosave-load'),
  log: (...a) => ipcRenderer.send('ss:log', ...a),
});
