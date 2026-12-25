// node build.js <sdfile> <out.js> [--eval]
const fs=require('fs'),C=require('./nmrcore.js');
const [,,sdf,outp,flag]=process.argv;const EVAL=flag==='--eval';
const txt=fs.readFileSync(sdf,'latin1').replace(/\r/g,'');const recs=txt.split('$$$$\n');
function parse(r){const L=r.split('\n');const ci=L.findIndex(l=>/V2000/.test(l));if(ci<0)return null;const na=+L[ci].slice(0,3),nb=+L[ci].slice(3,6);
  const atoms=[],bonds=[];for(let i=0;i<na;i++){const l=L[ci+1+i];const el=l.slice(31,34).trim();const cc=+l.slice(36,39)||0;atoms.push({el,chg:cc?4-cc:0})}
  for(let i=0;i<nb;i++){const l=L[ci+1+na+i];bonds.push({a:+l.slice(0,3)-1,b:+l.slice(3,6)-1,o:+l.slice(6,9)})}
  for(let j=ci+1+na+nb;j<L.length&&!/^M  END/.test(L[j]);j++){const l=L[j];if(/^M  CHG/.test(l)){const k=+l.slice(6,9);for(let q=0;q<k;q++){const a=+l.slice(10+q*8,13+q*8),v=+l.slice(14+q*8,17+q*8);atoms[a-1].chg=v}}}
  const F={};const re=/^> <([^>]*)>\n([\s\S]*?)\n\n/gm;let m;while((m=re.exec(r)))F[m[1]]=m[2];return {atoms,bonds,F}}
const prog=F=>{const p=new Set();for(const k of ['Program','NMRMethod']){const s=F[k]||'';const re=/(\d+):([^:]*?)(?=\s\d+:|\s*$)/g;let m;while((m=re.exec(s)))if(m[2].trim())p.add(m[1])}return p};
const ML=+(process.env.ML||4);
function samples(rec){const {atoms,bonds,F}=rec;if(atoms.some(a=>!a.el||a.el==='R'||a.el==='*'||a.el==='A'))return null;let G;try{G=C.prep({atoms,bonds})}catch(e){return null}
  const P=prog(F),out={c:[],h:[]};const cache=new Map();const cd=i=>{if(!cache.has(i))cache.set(i,C.codes(G,i,ML));return cache.get(i)};
  for(const k in F){const m=/^Spectrum (13C|1H) (\d+)$/.exec(k);if(!m||P.has(m[2]))continue;const per=new Map();
    for(const s of F[k].split('|')){if(!s.trim())continue;const [v,,a]=s.split(';');const ppm=parseFloat(v);let ai=parseInt(a);if(!isFinite(ppm)||!isFinite(ai)||ai<0||ai>=atoms.length)continue;
      let hi=G.idx[ai];if(m[1]==='1H'&&hi<0)hi=G.hOwner[ai];if(hi==null||hi<0)continue;const A=G.at[hi];if(m[1]==='13C'&&A.el!=='C')continue;if(m[1]==='1H'&&A.h<1)continue;
      if(!per.has(hi))per.set(hi,[]);per.get(hi).push(ppm)}
    for(const [i,v] of per){const ppm=v.reduce((x,y)=>x+y,0)/v.length;if(m[1]==='13C'&&(ppm<-20||ppm>250))continue;if(m[1]==='1H'&&(ppm<-3||ppm>18))continue;(m[1]==='13C'?out.c:out.h).push({cs:cd(i),ppm,i})}}
  return out}
const data=[];let skip=0;for(const r of recs){if(!r.includes('V2000'))continue;const rec=parse(r);if(!rec){skip++;continue}const s=samples(rec);if(!s){skip++;continue}const ik=(rec.F['INChI key']||rec.F['nmrshiftdb2 ID']||'').trim();data.push({ik,s})}
console.error('records',data.length,'skipped',skip);
function build(set,nuc){const M=new Map();for(const d of set)for(const x of d.s[nuc])for(let L=0;L<=ML;L++){const h=C.fnv(L+':'+x.cs[L]);let e=M.get(h);if(!e){e={s:0,n:0,L,v:[],par:L?C.fnv((L-1)+':'+x.cs[L-1]):null};M.set(h,e)}e.s+=x.ppm;e.n++;if(e.v.length<64)e.v.push(x.ppm)}return M}
const med=a=>{const b=[...a].sort((x,y)=>x-y);const m=b.length>>1;return b.length%2?b[m]:(b[m-1]+b[m])/2};
function table(M,scale){const tol=+(process.env.TOL||0)*(scale===10?1:0.1);const mv=e=>e.n>=3?med(e.v):e.s/e.n;const arr=[];for(const [h,e] of M){const v=mv(e);if(tol&&e.par!=null){const p=M.get(e.par);if(p&&Math.abs(mv(p)-v)<=tol)continue}arr.push([h,Math.round(v*scale),Math.min(255,e.n)])}arr.sort((a,b)=>a[0]-b[0]);const n=arr.length;const buf=Buffer.alloc(n*7);for(let i=0;i<n;i++){buf.writeUInt32LE(arr[i][0],i*4);buf.writeInt16LE(arr[i][1],n*4+i*2);buf.writeUInt8(arr[i][2],n*6+i)}return {n,scale,buf}}
const asT=t=>({keys:new Uint32Array(t.buf.buffer.slice(t.buf.byteOffset,t.buf.byteOffset+t.n*4)),val:new Int16Array(t.buf.buffer.slice(t.buf.byteOffset+t.n*4,t.buf.byteOffset+t.n*6)),cnt:new Uint8Array(t.buf.buffer.slice(t.buf.byteOffset+t.n*6,t.buf.byteOffset+t.n*7)),scale:t.scale});
const strat=(T,cs)=>{const S=process.env.S||'1';const f=[];for(let L=cs.length-1;L>=0;L--){const j=C.lookup(T,C.fnv(L+':'+cs[L]));if(j>=0)f.push({ppm:T.val[j]/T.scale,n:T.cnt[j],level:L})}if(!f.length)return null;
  if(S==='1')return f[0];if(S==='2'){return f.find(x=>x.n>=2)||f[0]}if(S==='3'){let a=0,w=0;for(const x of f){const ww=Math.min(x.n,20)*Math.pow(+process.env.B||6,x.level);a+=x.ppm*ww;w+=ww}return {ppm:a/w,level:f[0].level,n:f[0].n}}
  if(S==='4'){const d=f[0];if(d.n>=2||f.length<2)return d;const e=f[1];return {ppm:(d.ppm*2+e.ppm)/3,level:d.level,n:d.n}}}
if(EVAL){const test=d=>C.fnv(d.ik)%10===0;const tr=data.filter(d=>!test(d)),te=data.filter(test);
  for(const [nuc,scale] of [['c',10],['h',100]]){const T=asT(table(build(tr,nuc),scale));const errs=[],byL=[0,0,0,0,0,0],EL=[];let miss=0;
    for(const d of te)for(const x of d.s[nuc]){const p=strat(T,x.cs);if(!p){miss++;continue}errs.push(Math.abs(p.ppm-x.ppm));byL[p.level]++;(EL[p.level]=EL[p.level]||[]).push(Math.abs(p.ppm-x.ppm))}
    {const nb=n=>n<2?0:n<5?1:n<20?2:n<100?3:4;const M={};for(const d of te)for(const x of d.s[nuc]){const p=strat(T,x.cs);if(!p)continue;const k=p.level+','+nb(p.n);(M[k]=M[k]||[]).push(Math.abs(p.ppm-x.ppm))}const out=[];for(let L=0;L<6;L++){const row=[];for(let b=0;b<5;b++){const a=M[L+','+b];row.push(a?[+(a.reduce((x,y)=>x+y,0)/a.length).toFixed(2),a.length]:null)}out.push(row)}console.log('  LxN',nuc,JSON.stringify(out))}
    errs.sort((a,b)=>a-b);const mae=errs.reduce((a,b)=>a+b,0)/errs.length;const q=f=>errs[Math.floor(errs.length*f)];
    console.log(nuc==='c'?'13C':'1H','test atoms',errs.length,'missing',miss,'MAE',mae.toFixed(3),'median',q(0.5).toFixed(3),'90%',q(0.9).toFixed(3),'95%',q(0.95).toFixed(3),'levels',byL.join(','));console.log('  MAE by level',EL.map((a,i)=>a?i+':'+(a.reduce((x,y)=>x+y,0)/a.length).toFixed(2)+'(n'+a.length+')':'').join(' '))}}
if(outp){const o={};for(const [nuc,scale] of [['c',10],['h',100]]){const t=table(build(data,nuc),scale);const u=t.buf,n=t.n,vb=[];let prev=0;for(let i=0;i<n;i++){const k=u.readUInt32LE(i*4);let d=k-prev;prev=k;while(d>=128){vb.push((d&127)|128);d=Math.floor(d/128)}vb.push(d)}const z=require('zlib').deflateRawSync(Buffer.concat([Buffer.from(vb),u.subarray(n*4)]),{level:9});o[nuc]={n,scale,enc:'vz',data:z.toString('base64')}}
  fs.writeFileSync(outp,'/* OpenDraw NMR shift tables. Derived from nmrshiftdb2 experimental data (https://nmrshiftdb.nmr.uni-koeln.de). This derived database is available under the nmrshiftdb2 Database License: https://nmrshiftdb.nmr.uni-koeln.de/nmrshiftdbhtml/nmrshiftdb2datalicense.txt */\nwindow.ODNMRDB='+JSON.stringify({ver:2,date:new Date().toISOString().slice(0,10),c:o.c,h:o.h})+';\n');
  console.error('wrote',outp,fs.statSync(outp).size)}
