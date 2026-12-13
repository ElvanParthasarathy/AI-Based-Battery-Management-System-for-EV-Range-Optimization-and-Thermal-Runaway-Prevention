const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('bmsUpdates',{
  status:()=>ipcRenderer.invoke('bms:update-status'),
  check:()=>ipcRenderer.invoke('bms:update-check')
})
