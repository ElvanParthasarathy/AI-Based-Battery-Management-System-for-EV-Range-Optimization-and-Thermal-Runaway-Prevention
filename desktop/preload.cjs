const { contextBridge, ipcRenderer, webFrame } = require('electron')
webFrame.setZoomLevel(0)
webFrame.setVisualZoomLevelLimits(1, 1)

contextBridge.exposeInMainWorld('bmsUpdates', {
  status: () => ipcRenderer.invoke('bms:update-status'),
  check: () => ipcRenderer.invoke('bms:update-check'),
  onStatus: callback => {
    const handler = (_event, status) => callback(status)
    ipcRenderer.on('bms:update-status-changed', handler)
    return () => ipcRenderer.removeListener('bms:update-status-changed', handler)
  },
  restartAndInstall: () => ipcRenderer.send('bms:restart-and-install')
})

contextBridge.exposeInMainWorld('bmsDesktop', {
  isElectron: true,
  syncTheme: effective => ipcRenderer.send('bms:theme', effective),
  onThemeChange: callback => {
    const handler = (_event, effective) => callback(effective)
    ipcRenderer.on('bms:theme-changed', handler)
    return () => ipcRenderer.removeListener('bms:theme-changed', handler)
  },
  openAbout: () => ipcRenderer.invoke('bms:open-about')
})

contextBridge.exposeInMainWorld('bmsBoard', {
  status: () => ipcRenderer.invoke('board:status'),
  onStatus: callback => {
    const handler = (_event, status) => callback(status)
    ipcRenderer.on('board:status-changed', handler)
    return () => ipcRenderer.removeListener('board:status-changed', handler)
  },
  run: (action, source = '', port = '', options = {}) => ipcRenderer.invoke('board:run', action, source, port, options),
  importIno: () => ipcRenderer.invoke('board:import-ino'),
  exportIno: (source, name = 'BMS_Monitor.ino') => ipcRenderer.invoke('board:export-ino', source, name)
})

contextBridge.exposeInMainWorld('bmsTerminal', {
  list: () => ipcRenderer.invoke('term:list'),
  create: (shell = 'powershell', cols = 96, rows = 22) => ipcRenderer.invoke('term:create', { shell, cols, rows }),
  write: (id, data) => ipcRenderer.send('term:write', { id, data }),
  resize: (id, cols, rows) => ipcRenderer.send('term:resize', { id, cols, rows }),
  kill: id => ipcRenderer.invoke('term:kill', id),
  killAll: () => ipcRenderer.invoke('term:killAll'),
  onData: callback => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('term:data', handler)
    return () => ipcRenderer.removeListener('term:data', handler)
  },
  onExit: callback => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('term:exit', handler)
    return () => ipcRenderer.removeListener('term:exit', handler)
  }
})

if (location.protocol === 'http:' && location.hostname === '127.0.0.1' && process.isMainFrame) {
  const keys = ['bms-assembly-v1', 'bms-check', 'bms-sketch-1', 'bms-hw-auto', 'bms-hw-target', 'bms-qemu-profile']
  const saved = ipcRenderer.sendSync('board:load')
  for (const k of keys) {
    if (typeof saved?.[k] === 'string') localStorage.setItem(k, saved[k])
    else localStorage.removeItem(k)
  }
  const sync = () => {
    for (const k of keys) {
      const value = localStorage.getItem(k)
      if ((saved[k] ?? null) === value) continue
      saved[k] = value
      ipcRenderer.send('board:save', k, value)
    }
  }
  setInterval(sync, 600)
  addEventListener('pagehide', sync)
  ipcRenderer.on('board:storage-failed', () => window.dispatchEvent(new Event('bms-storage-failed')))
}
