const {contextBridge,ipcRenderer,webFrame}=require('electron')
webFrame.setZoomLevel(0)
webFrame.setVisualZoomLevelLimits(1,1)

contextBridge.exposeInMainWorld('bmsUpdates',{
  status:()=>ipcRenderer.invoke('bms:update-status'),
  check:()=>ipcRenderer.invoke('bms:update-check'),
  onStatus:callback=>{
    const handler=(_event,status)=>callback(status)
    ipcRenderer.on('bms:update-status-changed',handler)
    return ()=>ipcRenderer.removeListener('bms:update-status-changed',handler)
  },
  restartAndInstall:()=>ipcRenderer.send('bms:restart-and-install')
})

contextBridge.exposeInMainWorld('bmsDesktop',{
  isElectron:true,
  syncTheme:effective=>ipcRenderer.send('bms:theme',effective),
  syncLanguage:language=>ipcRenderer.send('bms:language',language)
})
