const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('zmNative',{
  copyImage:(png,svg)=>ipcRenderer.invoke('copyImage',png,svg),
  copyOle:(png,json,cx,cy)=>ipcRenderer.invoke('copyOle',png,json,cx,cy),
  readPNG:()=>ipcRenderer.invoke('readPNG'),
  readChemClip:()=>ipcRenderer.invoke('readChemClip'),
  oleDiag:()=>ipcRenderer.invoke('oleDiag'),
  oleRegister:(machine)=>ipcRenderer.invoke('oleRegister',machine),
  clipFormats:()=>ipcRenderer.invoke('clipFormats'),
  saveFile:(name,data)=>ipcRenderer.invoke('saveFile',name,data),
  print:(o)=>ipcRenderer.invoke('print',o),
  pdf:(o,name)=>ipcRenderer.invoke('pdf',o,name),
  oleInfo:()=>ipcRenderer.sendSync('oleInfo'),
  oleSave:(json,png,cx,cy)=>ipcRenderer.invoke('oleSave',json,png,cx,cy),
  oleDone:()=>ipcRenderer.send('oleDone'),
  onOleFinal:(cb)=>ipcRenderer.on('ole-final',()=>cb())
});
