const electron=require('electron');const {app,BrowserWindow,ipcMain,clipboard,nativeImage,dialog,Menu,shell}=electron;
const path=require('path'),fs=require('fs'),os=require('os'),cp=require('child_process');
let win;
// Safe start: on some new Windows builds (e.g. 26300) Chromium's sandbox/GPU process aborts at launch (0x80000003).
// If the previous launch never finished loading, or --safe-mode / OPENDRAW_SAFE=1 is given, start without sandbox and GPU.
const UD=app.getPath('userData'),SAFE_FILE=path.join(UD,'safe-mode'),START_FILE=path.join(UD,'starting');
let SAFE=process.argv.includes('--safe-mode')||process.env.OPENDRAW_SAFE==='1';
try{fs.mkdirSync(UD,{recursive:true});if(fs.existsSync(START_FILE)&&Date.now()-fs.statSync(START_FILE).mtimeMs<10*60e3){fs.writeFileSync(SAFE_FILE,new Date().toISOString())}
  if(process.argv.includes('--normal-mode')){try{fs.unlinkSync(SAFE_FILE)}catch(e){}}
  else if(fs.existsSync(SAFE_FILE))SAFE=true;fs.writeFileSync(START_FILE,String(process.pid))}catch(e){}
if(SAFE){app.disableHardwareAcceleration();for(const k of ['no-sandbox','disable-gpu','disable-gpu-sandbox','disable-gpu-compositing'])app.commandLine.appendSwitch(k);
  app.commandLine.appendSwitch('disable-features','NetworkServiceSandbox,RendererCodeIntegrity')}
const startedOK=()=>setTimeout(()=>{try{fs.unlinkSync(START_FILE)}catch(e){}},3000);
// Office embedding (Windows): zmole.exe sits next to the app in resources/
const argv=process.argv;const ai=k=>{const i=argv.indexOf(k);return i>=0&&i+1<argv.length?argv[i+1]:null};
const OLE_DIR=ai('--ole-edit'),OLE_HOST=ai('--ole-host')||'Office';let oleFinal=false;
const ZMOLE=process.platform==='win32'?path.join(process.resourcesPath||__dirname,'opendraw-ole.exe'):null;
const hasOle=()=>!!(ZMOLE&&fs.existsSync(ZMOLE));
function create(){
  win=new BrowserWindow({width:OLE_DIR?1200:1400,height:OLE_DIR?820:900,title:OLE_DIR?`OpenDraw – 正在编辑 ${OLE_HOST} 中的对象`:'OpenDraw 化学绘图',backgroundColor:'#ffffff',icon:path.join(__dirname,'opendraw.png'),
    webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false,spellcheck:false}});
  if(process.platform==='darwin'){
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {label:'OpenDraw',submenu:[{role:'about',label:'关于 OpenDraw'},{type:'separator'},{role:'hide',label:'隐藏 OpenDraw'},{role:'hideOthers',label:'隐藏其他'},{role:'unhide',label:'全部显示'},{type:'separator'},{role:'quit',label:'退出 OpenDraw'}]},
      {label:'编辑',submenu:[{role:'undo',label:'撤销'},{role:'redo',label:'重做'},{type:'separator'},{role:'cut',label:'剪切'},{role:'copy',label:'复制'},{role:'paste',label:'粘贴'},{role:'selectAll',label:'全选'}]},
      {label:'显示',submenu:[{role:'togglefullscreen',label:'全屏'},{role:'toggleDevTools',label:'开发者工具'}]},
      {label:'窗口',submenu:[{role:'minimize',label:'最小化'},{role:'zoom',label:'缩放'},{role:'close',label:'关闭窗口'}]}]));
  }else Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname,'index.html'));
  win.webContents.once('did-finish-load',startedOK);
  win.webContents.setWindowOpenHandler(({url})=>{if(/^https:\/\//.test(url))shell.openExternal(url);return {action:'deny'}});
  if(OLE_DIR)win.on('close',e=>{if(oleFinal)return;e.preventDefault();try{win.webContents.send('ole-final')}catch(err){}setTimeout(()=>{oleFinal=true;try{win.destroy()}catch(err){}},5000)});
  win.webContents.on('before-input-event',(e,i)=>{if(i.type==='keyDown'&&i.key==='F12')win.webContents.toggleDevTools()});
}
ipcMain.handle('copyImage',async(e,png,svg)=>{const buf=Buffer.from(png);
  if(typeof clipboard.writeImage==='function'){clipboard.writeImage(nativeImage.createFromBuffer(buf));return true}
  await clipboard.write([new electron.ClipboardItem({'image/png':new Blob([buf],{type:'image/png'})})]);return true});
ipcMain.handle('saveFile',async(e,name,data)=>{const ext=path.extname(name).slice(1);
  const r=await dialog.showSaveDialog(win,{defaultPath:name,filters:[{name:ext.toUpperCase()+' 文件',extensions:[ext]},{name:'所有文件',extensions:['*']}]});
  if(r.canceled||!r.filePath)return false;fs.writeFileSync(r.filePath,typeof data==='string'?data:Buffer.from(data));return true});
const pageOpt=o=>({pageSize:{width:Math.round(Math.min(o.w,o.h)*1000),height:Math.round(Math.max(o.w,o.h)*1000)},landscape:!!o.landscape});
ipcMain.handle('print',(e,o)=>new Promise(res=>{e.sender.print({silent:false,printBackground:true,margins:{marginType:'none'},...pageOpt(o)},(ok,why)=>res(ok))}));
ipcMain.handle('pdf',async(e,o,name)=>{const r=await dialog.showSaveDialog(win,{defaultPath:name||'drawing.pdf',filters:[{name:'PDF 文件',extensions:['pdf']}]});if(r.canceled||!r.filePath)return false;
  const buf=await e.sender.printToPDF({printBackground:true,preferCSSPageSize:true,margins:{marginType:'none'},...pageOpt(o)});fs.writeFileSync(r.filePath,buf);return true});
ipcMain.on('oleInfo',e=>{if(!OLE_DIR){e.returnValue=null;return}let json='{}';try{json=fs.readFileSync(path.join(OLE_DIR,'doc.json'),'utf8')}catch(err){}e.returnValue={dir:OLE_DIR,host:OLE_HOST,json}});
ipcMain.handle('oleSave',async(e,json,png,cx,cy)=>{if(!OLE_DIR)return false;fs.writeFileSync(path.join(OLE_DIR,'doc.png'),Buffer.from(png));fs.writeFileSync(path.join(OLE_DIR,'doc.size'),`${Math.round(cx)} ${Math.round(cy)}`);
  const t=path.join(OLE_DIR,'doc.json.tmp');fs.writeFileSync(t,json,'utf8');try{fs.rmSync(path.join(OLE_DIR,'doc.json'),{force:true})}catch(err){}fs.renameSync(t,path.join(OLE_DIR,'doc.json'));return true});
ipcMain.on('oleDone',()=>{oleFinal=true;if(win)win.destroy()});
ipcMain.handle('copyOle',async(e,png,json,cx,cy)=>{if(!hasOle())return false;const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zmcopy-'));
  try{fs.writeFileSync(path.join(dir,'doc.png'),Buffer.from(png));fs.writeFileSync(path.join(dir,'doc.size'),`${Math.round(cx)} ${Math.round(cy)}`);fs.writeFileSync(path.join(dir,'doc.json'),json,'utf8');
    const code=await new Promise(res=>{cp.execFile(ZMOLE,['--copy',dir],{windowsHide:true,timeout:20000},err=>res(err?(err.code||1):0))});LASTCOPY={code,at:new Date().toLocaleString()};return {ok:code===0,code}}
  catch(err){LASTCOPY={code:'exception',err:String(err),at:new Date().toLocaleString()};return {ok:false,code:'exception',err:String(err)}}finally{setTimeout(()=>{try{fs.rmSync(dir,{recursive:true,force:true})}catch(err){}},3000)}});
ipcMain.handle('readChemClip',async()=>{if(!hasOle())return null;const dir=fs.mkdtempSync(path.join(os.tmpdir(),'odclip-'));
  try{const code=await new Promise(res=>{cp.execFile(ZMOLE,['--read-clip',dir],{windowsHide:true,timeout:15000},err=>res(err?(err.code||1):0))});if(code!==0)return null;
    for(const [f,kind] of [['clip.json','json'],['clip.cdx','cdx'],['clip.cdxml','cdxml']]){const q=path.join(dir,f);if(fs.existsSync(q)){const b=fs.readFileSync(q);return {kind,data:kind==='cdx'?new Uint8Array(b):b.toString('utf8')}}}return null}
  catch(err){return null}finally{setTimeout(()=>{try{fs.rmSync(dir,{recursive:true,force:true})}catch(err){}},3000)}});
let LASTCOPY=null;
const runOle=(args,ms=15000)=>new Promise(res=>{if(!hasOle()){res({code:'missing',out:''});return}cp.execFile(ZMOLE,args,{windowsHide:true,timeout:ms},(err,out,errOut)=>res({code:err?(err.code||1):0,out:String(out||''),err:String(errOut||'')}))});
ipcMain.handle('oleDiag',async()=>{const r={platform:process.platform,osRelease:os.release(),safeMode:SAFE,helper:ZMOLE,helperExists:hasOle(),exe:process.execPath,lastCopy:LASTCOPY,status:null,log:'',formats:[]};
  if(hasOle()){const s=await runOle(['--status']);try{r.status=JSON.parse(s.out)}catch(err){r.status={raw:s.out,code:s.code,err:s.err}}}
  try{const t=fs.readFileSync(path.join(os.tmpdir(),'opendraw-ole.log'),'utf8').split(/\r?\n/);r.log=t.slice(-40).join('\n')}catch(err){r.log='(no log yet)'}
  try{r.formats=clipboard.availableFormats()}catch(err){}return r});
ipcMain.handle('oleRegister',async(e,machine)=>{if(!hasOle())return {code:'missing'};
  if(!machine)return runOle(['--register',process.execPath]);
  const ps=`Start-Process -FilePath '${ZMOLE.replace(/'/g,"''")}' -ArgumentList '--register-machine','"${process.execPath.replace(/'/g,"''")}"' -Verb RunAs -Wait`;
  return new Promise(res=>cp.execFile('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-Command',ps],{windowsHide:true,timeout:120000},err=>res({code:err?(err.code||1):0})))});
ipcMain.handle('clipFormats',()=>{try{return clipboard.availableFormats()}catch(err){return []}});
ipcMain.handle('readPNG',()=>{for(const f of ['PNG','public.png','image/png']){try{const b=clipboard.readBuffer(f);if(b&&b.length>8&&b[0]===0x89)return new Uint8Array(b)}catch(err){}}return null});
app.whenReady().then(()=>{if(hasOle()&&!OLE_DIR){try{cp.spawn(ZMOLE,['--register',process.execPath],{detached:true,stdio:'ignore',windowsHide:true}).unref()}catch(err){}}create()});
app.on('window-all-closed',()=>app.quit());
app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)create()});
