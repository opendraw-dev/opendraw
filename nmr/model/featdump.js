// node drugeval.js -> scores the NMR policy on approved drugs, each drug's own records left out of the table
const CO=+(process.env.CO||0);
const fs=require('fs'),C=require(process.env.CORE||'/work/nmr/nmrcore.js');const ML=5;
const sdf='/tmp/nmrdb/nmrshiftdb2withsignals.sd';const txt=fs.readFileSync(sdf,'latin1').replace(/\r/g,'');const recs=txt.split('$$$$\n');
const sel=JSON.parse(fs.readFileSync('/work/drug/selection.json','utf8'));const drugFB=new Map(sel.all.map(x=>[x.fb,x]));
function parse(r){const L=r.split('\n');const ci=L.findIndex(l=>/V2000/.test(l));if(ci<0)return null;const na=+L[ci].slice(0,3),nb=+L[ci].slice(3,6);
  const atoms=[],bonds=[];for(let i=0;i<na;i++){const l=L[ci+1+i];const el=l.slice(31,34).trim();const cc=+l.slice(36,39)||0;atoms.push({el,chg:cc?4-cc:0})}
  for(let i=0;i<nb;i++){const l=L[ci+1+na+i];bonds.push({a:+l.slice(0,3)-1,b:+l.slice(3,6)-1,o:+l.slice(6,9)})}
  for(let j=ci+1+na+nb;j<L.length&&!/^M  END/.test(L[j]);j++){const l=L[j];if(/^M  CHG/.test(l)){const k=+l.slice(6,9);for(let q=0;q<k;q++){const a=+l.slice(10+q*8,13+q*8),v=+l.slice(14+q*8,17+q*8);atoms[a-1].chg=v}}}
  const F={};const re=/^> <([^>]*)>\n([\s\S]*?)\n\n/gm;let m;while((m=re.exec(r)))F[m[1]]=m[2];return {atoms,bonds,F}}
const prog=F=>{const p=new Set();for(const k of ['Program','NMRMethod']){const s=F[k]||'';const re=/(\d+):([^:]*?)(?=\s\d+:|\s*$)/g;let m;while((m=re.exec(s)))if(m[2].trim())p.add(m[1])}return p};
const solvOf=(F,k)=>{const s=F['Solvent']||'';const m=new RegExp('(?:^|\\s)'+k+':(.*?)(?=\\s\\d+:|$)').exec(s);return m?m[1].trim():''};
const svc=s=>/D2O|Deuterium/i.test(s)?'d2o':/CDCl3|Chloroform/i.test(s)?'cdcl3':/DMSO/i.test(s)?'dmso':/CD3OD|Methanol/i.test(s)?'meod':'';
function samples(rec){const {atoms,bonds,F}=rec;if(atoms.some(a=>!a.el||a.el==='R'||a.el==='*'||a.el==='A'))return null;let G;try{G=C.prep({atoms,bonds})}catch(e){return null}
  const P=prog(F),out={c:[],h:[],G,spec:{c:[],h:[]}};const cache=new Map();const cd=i=>{if(!cache.has(i))cache.set(i,C.codes(G,i,ML));return cache.get(i)};const cc=new Map();const cdk=i=>{if(!CO)return null;if(!cc.has(i))cc.set(i,C.codes(G,i,ML,CO));return cc.get(i)};
  for(const k in F){const m=/^Spectrum (13C|1H) (\d+)$/.exec(k);if(!m||P.has(m[2]))continue;const per=new Map();
    for(const s of F[k].split('|')){if(!s.trim())continue;const [v,,a]=s.split(';');const ppm=parseFloat(v);let ai=parseInt(a);if(!isFinite(ppm)||!isFinite(ai)||ai<0||ai>=atoms.length)continue;
      let hi=G.idx[ai];if(m[1]==='1H'&&hi<0)hi=G.hOwner[ai];if(hi==null||hi<0)continue;const A=G.at[hi];if(m[1]==='13C'&&A.el!=='C')continue;if(m[1]==='1H'&&A.h<1)continue;
      if(!per.has(hi))per.set(hi,[]);per.get(hi).push(ppm)}
    const nuc=m[1]==='13C'?'c':'h';const sp={k:m[2],solv:solvOf(F,m[2]),atoms:[]};
    for(const [i,v] of per){const ppm=v.reduce((x,y)=>x+y,0)/v.length;if(nuc==='c'&&(ppm<-20||ppm>250))continue;if(nuc==='h'&&(ppm<-3||ppm>18))continue;const x={cs:cd(i),ck:cdk(i),ppm,i,sv:svc(sp.solv),spr:Math.max(...v)-Math.min(...v)};out[nuc].push(x);sp.atoms.push(x)}
    if(sp.atoms.length)out.spec[nuc].push(sp)}
  return out}
const train=[],drug=new Map(),hold=[];
for(const r of recs){if(!r.includes('V2000'))continue;const rec=parse(r);if(!rec)continue;const ik=(rec.F['INChI key']||'').trim();const fb=ik.split('-')[0];const s=samples(rec);if(!s)continue;
  s.ik=ik;if(drugFB.has(fb)){if(!drug.has(fb))drug.set(fb,[]);drug.get(fb).push({id:(rec.F['nmrshiftdb2 ID']||'').trim(),s})}else train.push(s)}
console.error('train records',train.length,'drug fb',drug.size);
function build(nuc,scale,sv,fold){const M=new Map();for(const d of train){if(fold!=null&&C.fnv(d.ik)%5===fold)continue;for(const x of d[nuc])if(!sv||x.sv===sv)for(let L=0;L<=ML;L++){const hs=[C.fnv(L+':'+x.cs[L])];if(x.ck&&L>=CO)hs.push(C.fnv('k'+L+':'+x.ck[L]));for(const h of hs){let e=M.get(h);if(!e){e={s:0,n:0,v:[]};M.set(h,e)}e.s+=x.ppm;e.n++;if(e.v.length<32)e.v.push(x.ppm)}}}
  const med=a=>{const b=[...a].sort((x,y)=>x-y);const m=b.length>>1;return b.length%2?b[m]:(b[m-1]+b[m])/2};
  const arr=[...M].map(([h,e])=>{const m=e.n>=3?med(e.v):e.s/e.n;const sd=e.v.length>1?med(e.v.map(x=>Math.abs(x-m))):0;return [h,Math.round(m*scale),Math.min(255,e.n),sd]}).sort((a,b)=>a[0]-b[0]);
  return {keys:Uint32Array.from(arr.map(a=>a[0])),val:Int16Array.from(arr.map(a=>a[1])),cnt:Uint8Array.from(arr.map(a=>a[2])),sd:Float32Array.from(arr.map(a=>a[3])),scale}}

const NUC=process.env.NUC||'h',SC=NUC==='h'?100:10;
const TF=[0,1,2,3,4].map(f=>build(NUC,SC,null,f));const TA=build(NUC,SC,null,null);const CF=[0,1,2,3,4].map(f=>build('c',10,null,f));const CA=build('c',10,null,null);console.error('tables built');
const cls=a=>{const e=a.el;if(e==='C'){if(a.ar)return 2;let d=0,t=0;return null}return null};
function atype(G,v){const a=G.at[v];if(a.el==='C'){if(a.ar)return 2;let d=0,t=0;for(const [,bi] of a.nb){const b=G.bonds[bi];if(b.o===3)t++;else if(b.o===2&&!b.arom)d++}return t?3:d?1:0}
  const m={N:a.ar?5:4,O:6,S:8,F:9,Cl:10,Br:11,I:12,P:13};let k=m[a.el];if(k==null)return 14;if(a.el==='O'){for(const [,bi] of a.nb)if(G.bonds[bi].o===2&&!G.bonds[bi].arom)return 7}return k}
const NT=15;
const sdOf=(T,cs,l)=>{const j=C.lookup(T,C.fnv(l+':'+cs[l]));return j>=0?T.sd[j]:NaN};
const c13=(TC,G,v)=>{if(G.at[v].el!=='C')return [NaN,-1];G._cc=G._cc||new Map();if(!G._cc.has(v))G._cc.set(v,C.codes(G,v,5));const L=C.predictAll(TC,G._cc.get(v));return L.length?[L[0].ppm,L[0].level]:[NaN,-1]};
function feats(T,G,cs,i,solv,TC){const f=[];const L=C.predictAll(T,cs);const byL=new Array(6).fill(null);for(const p of L)byL[p.level]=p;
  for(let l=0;l<6;l++){f.push(byL[l]?byL[l].ppm:NaN,byL[l]?Math.log1p(byL[l].n):0,byL[l]?sdOf(T,cs,l):NaN)}f.push(L.length?L[0].level:-1);
  {const [cp,cl]=c13(TC,G,i);f.push(cp,cl);const nb=G.at[i].nb.map(([v])=>c13(TC,G,v)[0]).filter(x=>!isNaN(x));f.push(nb.length?Math.max(...nb):NaN,nb.length?Math.min(...nb):NaN,nb.length?nb.reduce((a,b)=>a+b,0)/nb.length:NaN)}
  const a=G.at[i];const els=['C','N','O','S'];f.push(els.indexOf(a.el),a.ar?1:0,a.ring?1:0,a.nb.length,a.h,a.chg);
  let d=0,t=0;for(const [,bi] of a.nb){const b=G.bonds[bi];if(b.o===3)t++;else if(b.o===2&&!b.arom)d++}f.push(d,t);
  let rs=0;for(const r of G.rings)if(r.includes(i)&&(!rs||r.length<rs))rs=r.length;f.push(rs);
  // sphere counts
  const dist=new Map([[i,0]]);let fr=[i];for(let l=1;l<=4;l++){const nf=[];for(const u of fr)for(const [v] of G.at[u].nb)if(!dist.has(v)){dist.set(v,l);nf.push(v)}fr=nf}
  const cnt=[];for(let l=1;l<=4;l++)cnt.push(new Array(NT).fill(0));const hs=[0,0,0,0],rg=[0,0,0,0],ch=[0,0,0,0];
  for(const [v,l] of dist){if(!l)continue;cnt[l-1][atype(G,v)]++;hs[l-1]+=G.at[v].h;if(G.at[v].ring)rg[l-1]++;if(G.at[v].chg)ch[l-1]++}
  for(let l=0;l<4;l++)f.push(...cnt[l],hs[l],rg[l],ch[l]);
  // bond types from centre
  const bt=[0,0,0,0];for(const [,bi] of a.nb){const b=G.bonds[bi];bt[b.arom?3:b.o===3?2:b.o===2?1:0]++}f.push(...bt);
  {const HB=new Array(96).fill(0);for(const [v,l] of dist){if(!l||l>3)continue;const q=G.at[v];HB[C.fnv(l+':'+(q.ar?q.el.toLowerCase():q.el)+q.h+(q.ring?'r':'')+q.nb.length)%96]++}f.push(...HB)}
  {const xc=C.exClass(G,i);const XS=['COOH','ROH','ArOH','ArOH-hb','enol','NOH','acidOH','CONH','CONH2','imide','NHar','ArNH2','ArNH','RNH2','RNH','amidine','SO2NH','NNH','RSH','ArSH','N+'];f.push(xc?XS.indexOf(xc):-1)}
  const sv=/D2O|Deuterium/i.test(solv)?1:/CDCl3|Chloroform/i.test(solv)?2:/DMSO/i.test(solv)?3:/CD3OD|Methanol/i.test(solv)?4:0;f.push(sv);
  return f}
const out=[];let nrow=0;const w=fs.createWriteStream(process.env.FOUT||'/work/drug/feat_'+NUC+'.csv');
const keyOf=(set,drug,id,atom)=>[set,drug,id,atom].join('|');
const d0=train.find(d=>d[NUC].length);w.write('set,fold,key,y,ex,'+Array.from({length:C.hFeat(TA,CA,d0.G,d0[NUC][0].cs,d0[NUC][0].i,'').length},(_,k)=>'f'+k).join(',')+'\n');
for(const d of train){const fold=C.fnv(d.ik)%5;for(const sp of d.spec[NUC])for(const a of sp.atoms){const ex=NUC==='h'&&C.exClass(d.G,a.i)?1:0;const f=C.hFeat(TF[fold],CF[fold],d.G,a.cs,a.i,sp.solv);w.write(['train',fold,'',a.ppm.toFixed(3),ex,...f.map(x=>isNaN(x)?'':+x.toFixed(3))].join(',')+'\n');nrow++}}
for(const x of sel.all){const L=drug.get(x.fb);if(!L)continue;let rec=null,sp=null;for(const r of L){if(r.s.spec[NUC].length){rec=r;sp=r.s.spec[NUC].sort((a,b)=>+a.k-+b.k)[0];break}}if(!sp)continue;
  for(const a of sp.atoms){const ex=NUC==='h'&&C.exClass(rec.s.G,a.i)?1:0;const f=C.hFeat(TA,CA,rec.s.G,a.cs,a.i,sp.solv);w.write([x.set,-1,JSON.stringify(x.name+'|'+rec.id+'|'+a.i).replace(/,/g,';'),a.ppm.toFixed(3),ex,...f.map(v=>isNaN(v)?'':+v.toFixed(3))].join(',')+'\n');nrow++}}
w.end(()=>console.error('rows',nrow));
