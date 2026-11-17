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
  loadAutosave: () => ipcRenderer.invoke('ss:autosave-load'),
  log: (...a) => ipcRenderer.send('ss:log', ...a),
});
