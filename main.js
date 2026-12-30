const electron=require('electron');const {app,BrowserWindow,ipcMain,clipboard,nativeImage,dialog,Menu,shell}=electron;
const path=require('path'),fs=require('fs'),os=require('os'),cp=require('child_process');
let win;
// a window opened from Word/Outlook to edit an object runs as its own process: give it its own profile folder
if(process.argv.includes('--ole-edit'))app.setPath('userData',path.join(app.getPath('appData'),'OpenDraw-ole'));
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
const winOf=e=>BrowserWindow.fromWebContents(e.sender)||win;
// files given on the command line (double-click a file, drag onto OpenDraw.exe)
const fileArgs=a=>a.slice(1).filter(x=>!x.startsWith('-')&&/\.(od|zmd|json|cdx|cdxml|mol|sdf|smi|txt|png)$/i.test(x)&&fs.existsSync(x));
function create(opts){opts=opts||{};let win;
  win=new BrowserWindow({width:OLE_DIR?1200:1400,height:OLE_DIR?820:900,title:OLE_DIR?`OpenDraw – 正在编辑 ${OLE_HOST} 中的对象`:'OpenDraw 化学绘图',backgroundColor:'#ffffff',icon:path.join(__dirname,'opendraw.png'),
    webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false,spellcheck:false}});
  if(process.platform==='darwin'){
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {label:'OpenDraw',submenu:[{role:'about',label:'关于 OpenDraw'},{type:'separator'},{role:'hide',label:'隐藏 OpenDraw'},{role:'hideOthers',label:'隐藏其他'},{role:'unhide',label:'全部显示'},{type:'separator'},{role:'quit',label:'退出 OpenDraw'}]},
      {label:'编辑',submenu:[{role:'undo',label:'撤销'},{role:'redo',label:'重做'},{type:'separator'},{role:'cut',label:'剪切'},{role:'copy',label:'复制'},{role:'paste',label:'粘贴'},{role:'selectAll',label:'全选'}]},
      {label:'显示',submenu:[{role:'togglefullscreen',label:'全屏'},{role:'toggleDevTools',label:'开发者工具'}]},
      {label:'窗口',submenu:[{role:'minimize',label:'最小化'},{role:'zoom',label:'缩放'},{role:'close',label:'关闭窗口'}]}]));
  }else Menu.setApplicationMenu(null);
  const query={};if(opts.recover)query.recover=String(opts.recover);if(opts.open)query.open=String(opts.open);
  win.loadFile(path.join(__dirname,'index.html'),{query});
  // closing a window with unsaved changes
  if(!OLE_DIR)win.webContents.on('will-prevent-unload',e=>{const c=dialog.showMessageBoxSync(win,{type:'question',buttons:['保存','不保存','取消'],defaultId:0,cancelId:2,noLink:true,title:'OpenDraw',message:'这个绘图有未保存的修改，要先保存吗？'});
    if(c===1)e.preventDefault();else if(c===0)win.webContents.send('save-and-close')});
  win.webContents.once('did-finish-load',startedOK);
  win.webContents.setWindowOpenHandler(({url})=>{if(/^https:\/\//.test(url))shell.openExternal(url);return {action:'deny'}});
  if(OLE_DIR)win.on('close',e=>{if(oleFinal)return;e.preventDefault();try{win.webContents.send('ole-final')}catch(err){}setTimeout(()=>{oleFinal=true;try{win.destroy()}catch(err){}},5000)});
  win.webContents.on('before-input-event',(e,i)=>{if(i.type==='keyDown'&&i.key==='F12')win.webContents.toggleDevTools()});
  const all=BrowserWindow.getAllWindows();if(all.length>1){const [x,y]=all[all.length-2].getPosition();win.setPosition(x+30,y+30)}
  return win;
}
ipcMain.on('newWindow',(e,o)=>{create(o||{})});
ipcMain.on('closeNow',e=>{const w=winOf(e);if(w)w.destroy()});
ipcMain.handle('openDialog',async e=>{const r=await dialog.showOpenDialog(winOf(e),{properties:['openFile','multiSelections'],filters:[{name:'绘图和化学文件',extensions:['od','zmd','json','cdx','cdxml','mol','sdf','sd','smi','txt','png']},{name:'所有文件',extensions:['*']}]});return r.canceled?[]:r.filePaths});
ipcMain.handle('readPath',async(e,p)=>{try{return {name:path.basename(p),data:new Uint8Array(fs.readFileSync(p))}}catch(err){return null}});
ipcMain.handle('writePath',async(e,p,data)=>{try{fs.writeFileSync(p,typeof data==='string'?data:Buffer.from(data));return true}catch(err){return false}});
ipcMain.handle('copyImage',async(e,png,svg)=>{const buf=Buffer.from(png);
  if(typeof clipboard.writeImage==='function'){clipboard.writeImage(nativeImage.createFromBuffer(buf));return true}
  await clipboard.write([new electron.ClipboardItem({'image/png':new Blob([buf],{type:'image/png'})})]);return true});
ipcMain.handle('saveAsDialog',async(e,name,filters)=>{const r=await dialog.showSaveDialog(winOf(e),{defaultPath:name,filters:[...(filters||[]),{name:'所有文件',extensions:['*']}]});return r.canceled||!r.filePath?null:r.filePath});
ipcMain.handle('saveFile',async(e,name,data)=>{const ext=path.extname(name).slice(1);
  const r=await dialog.showSaveDialog(winOf(e),{defaultPath:name,filters:[{name:ext.toUpperCase()+' 文件',extensions:[ext]},{name:'所有文件',extensions:['*']}]});
  if(r.canceled||!r.filePath)return false;fs.writeFileSync(r.filePath,typeof data==='string'?data:Buffer.from(data));return r.filePath});
const pageOpt=o=>({pageSize:{width:Math.round(Math.min(o.w,o.h)*1000),height:Math.round(Math.max(o.w,o.h)*1000)},landscape:!!o.landscape});
ipcMain.handle('print',(e,o)=>new Promise(res=>{e.sender.print({silent:false,printBackground:true,margins:{marginType:'none'},...pageOpt(o)},(ok,why)=>res(ok))}));
ipcMain.handle('pdf',async(e,o,name,target)=>{let fp=target;if(!fp){const r=await dialog.showSaveDialog(winOf(e),{defaultPath:name||'drawing.pdf',filters:[{name:'PDF 文件',extensions:['pdf']}]});if(r.canceled||!r.filePath)return false;fp=r.filePath}
  const buf=await e.sender.printToPDF({printBackground:true,preferCSSPageSize:true,margins:{marginType:'none'},...pageOpt(o)});fs.writeFileSync(fp,buf);return true});
ipcMain.on('oleInfo',e=>{if(!OLE_DIR){e.returnValue=null;return}let json='{}';try{json=fs.readFileSync(path.join(OLE_DIR,'doc.json'),'utf8')}catch(err){}e.returnValue={dir:OLE_DIR,host:OLE_HOST,json}});
ipcMain.handle('oleSave',async(e,json,png,cx,cy)=>{if(!OLE_DIR)return false;fs.writeFileSync(path.join(OLE_DIR,'doc.png'),Buffer.from(png));fs.writeFileSync(path.join(OLE_DIR,'doc.size'),`${Math.round(cx)} ${Math.round(cy)}`);
  const t=path.join(OLE_DIR,'doc.json.tmp');fs.writeFileSync(t,json,'utf8');try{fs.rmSync(path.join(OLE_DIR,'doc.json'),{force:true})}catch(err){}fs.renameSync(t,path.join(OLE_DIR,'doc.json'));return true});
ipcMain.on('oleDone',e=>{oleFinal=true;const w=winOf(e);if(w)w.destroy()});
ipcMain.handle('copyOle',async(e,png,json,cx,cy)=>{if(!hasOle())return false;const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zmcopy-'));
  try{fs.writeFileSync(path.join(dir,'doc.png'),Buffer.from(png));fs.writeFileSync(path.join(dir,'doc.size'),`${Math.round(cx)} ${Math.round(cy)}`);fs.writeFileSync(path.join(dir,'doc.json'),json,'utf8');
    // the helper stays alive as the owner of the clipboard object (like other programs) and answers OK once the object is on the clipboard
    const code=await new Promise(res=>{let done=false,buf='';const fin=c=>{if(done)return;done=true;clearTimeout(t);res(c)};
      const ch=cp.spawn(ZMOLE,['--copy',dir,'--stay'],{windowsHide:true,detached:true,stdio:['ignore','pipe','ignore']});
      const t=setTimeout(()=>fin('timeout'),20000);
      ch.stdout.on('data',b=>{buf+=b;if(/OK/.test(buf))fin(0);else if(/NOEMBED/.test(buf))fin(5);if(done){try{ch.stdout.destroy()}catch(err){}ch.unref()}});
      ch.on('exit',c=>fin(c===0?0:(c||1)));ch.on('error',()=>fin('spawn'))});LASTCOPY={code,at:new Date().toLocaleString()};return {ok:code===0,code}}
  catch(err){LASTCOPY={code:'exception',err:String(err),at:new Date().toLocaleString()};return {ok:false,code:'exception',err:String(err)}}finally{setTimeout(()=>{try{fs.rmSync(dir,{recursive:true,force:true})}catch(err){}},3000)}});
ipcMain.handle('readChemClip',async()=>{if(!hasOle())return null;const dir=fs.mkdtempSync(path.join(os.tmpdir(),'odclip-'));
  try{const code=await new Promise(res=>{cp.execFile(ZMOLE,['--read-clip',dir],{windowsHide:true,timeout:15000},err=>res(err?(err.code||1):0))});if(code!==0)return null;
    for(const [f,kind] of [['clip.json','json'],['clip.cdx','cdx'],['clip.cdxml','cdxml']]){const q=path.join(dir,f);if(fs.existsSync(q)){const b=fs.readFileSync(q);return {kind,data:kind==='cdx'?new Uint8Array(b):b.toString('utf8')}}}return null}
  catch(err){return null}finally{setTimeout(()=>{try{fs.rmSync(dir,{recursive:true,force:true})}catch(err){}},3000)}});
let LASTCOPY=null;
const runOle=(args,ms=15000)=>new Promise(res=>{if(!hasOle()){res({code:'missing',out:''});return}cp.execFile(ZMOLE,args,{windowsHide:true,timeout:ms},(err,out,errOut)=>res({code:err?(err.code||1):0,out:String(out||''),err:String(errOut||'')}))});
ipcMain.handle('oleDiag',async()=>{const r={platform:process.platform,osRelease:os.release(),safeMode:SAFE,helper:ZMOLE,helperExists:hasOle(),exe:process.execPath,lastCopy:LASTCOPY,status:null,log:'',formats:[]};
  if(hasOle()){const s=await runOle(['--status']);try{r.status=JSON.parse(s.out)}catch(err){r.status={raw:s.out,code:s.code,err:s.err}}}
  try{const t=fs.readFileSync(path.join(os.tmpdir(),'opendraw-ole.log'),'utf8').split(/\r?\n/);r.log=t.slice(-150).join('\n')}catch(err){r.log='(no log yet)'}
  try{r.formats=clipboard.availableFormats()}catch(err){}return r});
ipcMain.handle('oleRegister',async(e,machine)=>{if(!hasOle())return {code:'missing'};
  if(!machine)return runOle(['--register',process.execPath]);
  const ps=`Start-Process -FilePath '${ZMOLE.replace(/'/g,"''")}' -ArgumentList '--register-machine','"${process.execPath.replace(/'/g,"''")}"' -Verb RunAs -Wait`;
  return new Promise(res=>cp.execFile('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-Command',ps],{windowsHide:true,timeout:120000},err=>res({code:err?(err.code||1):0})))});
ipcMain.handle('oleSelfTest',async()=>{const s=await runOle(['--selftest'],180000);try{return JSON.parse(s.out)}catch(err){}
  try{const r=JSON.parse(s.out+'}');r.stoppedAfter45s=true;r.stoppedAfter3min=true;return r}catch(err){return {raw:s.out,code:s.code,err:s.err}}});
// 3D window, desktop only: semi-empirical / GFN optimisation with the bundled xtb and MOPAC (resources/qm, see qm.js)
const QM=require('./qm.js');
ipcMain.handle('qmRun',(e,job)=>QM.runJob(job,process.resourcesPath));
ipcMain.handle('qmCancel',()=>QM.cancel());
ipcMain.handle('qmStatus',()=>QM.status(process.resourcesPath));
ipcMain.handle('clipFormats',()=>{try{return clipboard.availableFormats()}catch(err){return []}});
ipcMain.handle('readPNG',()=>{for(const f of ['PNG','public.png','image/png']){try{const b=clipboard.readBuffer(f);if(b&&b.length>8&&b[0]===0x89)return new Uint8Array(b)}catch(err){}}return null});
// ---- 识图: hide OpenDraw, let the user drag over a screen area, return it as PNG (recognition runs in the page)
const {desktopCapturer,screen,systemPreferences}=electron;let SNIP=null;
ipcMain.handle('ocrFile',(e,name)=>{if(!/^[\w.\-]+$/.test(String(name)))return null;try{return new Uint8Array(fs.readFileSync(path.join(__dirname,'ocr',name)))}catch(err){return null}});
ipcMain.handle('snipImage',()=>SNIP?SNIP.img:null);
ipcMain.on('snipDone',(e,r)=>{if(!SNIP)return;const s=SNIP;SNIP=null;s.res(r&&r.w>4&&r.h>4?r:null);try{s.ov.destroy()}catch(err){}});
ipcMain.handle('snipScreen',async e=>{
  if(SNIP)return {error:'busy'};
  if(process.platform==='darwin'){try{const st=systemPreferences.getMediaAccessStatus('screen');if(st==='denied'||st==='restricted')return {error:'permission'}}catch(err){}}
  const owner=winOf(e);const wins=BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&w.isVisible());
  const d=screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const restore=()=>{for(const w of wins){try{w.show()}catch(err){}}try{owner.focus()}catch(err){}};
  wins.forEach(w=>w.hide());
  try{
    await new Promise(r=>setTimeout(r,process.platform==='darwin'?500:350)); // let the windows disappear before the grab
    const size={width:Math.round(d.bounds.width*d.scaleFactor),height:Math.round(d.bounds.height*d.scaleFactor)};
    const srcs=await desktopCapturer.getSources({types:['screen'],thumbnailSize:size});
    const src=srcs.find(s=>String(s.display_id)===String(d.id))||srcs[0];
    if(!src||src.thumbnail.isEmpty()){restore();return {error:process.platform==='darwin'?'permission':'capture'}}
    const shot=src.thumbnail;
    const rect=await new Promise(res=>{
      const ov=new BrowserWindow({x:d.bounds.x,y:d.bounds.y,width:d.bounds.width,height:d.bounds.height,frame:false,show:false,resizable:false,movable:false,minimizable:false,maximizable:false,fullscreenable:false,
        skipTaskbar:true,alwaysOnTop:true,hasShadow:false,enableLargerThanScreen:true,backgroundColor:'#000000',webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false}});
      SNIP={ov,res,img:shot.toDataURL()};
      try{ov.setAlwaysOnTop(true,'screen-saver');ov.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true})}catch(err){}
      ov.loadFile(path.join(__dirname,'snip.html'));
      ov.once('ready-to-show',()=>{ov.setBounds(d.bounds);ov.show();ov.focus()});
      ov.on('closed',()=>{if(SNIP&&SNIP.ov===ov){const s=SNIP;SNIP=null;s.res(null)}});
    });
    restore();
    if(!rect)return {cancel:true};
    const k=shot.getSize().width/d.bounds.width;
    const img=shot.crop({x:Math.max(0,Math.round(rect.x*k)),y:Math.max(0,Math.round(rect.y*k)),width:Math.round(rect.w*k),height:Math.round(rect.h*k)});
    return {png:new Uint8Array(img.toPNG())};
  }catch(err){SNIP=null;restore();return {error:String(err&&err.message||err)}}
});
// one OpenDraw process, many windows: starting OpenDraw again opens another window in the running one
const SINGLE=OLE_DIR?true:app.requestSingleInstanceLock();
if(!SINGLE)app.quit();
else{
  app.on('second-instance',(e,a)=>{const fsx=fileArgs(a);if(fsx.length)for(const f of fsx)create({open:f});else create({})});
  app.whenReady().then(()=>{if(hasOle()&&!OLE_DIR){try{cp.spawn(ZMOLE,['--register',process.execPath],{detached:true,stdio:'ignore',windowsHide:true}).unref()}catch(err){}}
    const fsx=OLE_DIR?[]:fileArgs(process.argv);win=create(fsx.length?{open:fsx[0]}:{});for(const f of fsx.slice(1))create({open:f})});
}
app.on('window-all-closed',()=>app.quit());
app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)create()});
