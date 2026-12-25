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
  if(drugFB.has(fb)){if(!drug.has(fb))drug.set(fb,[]);drug.get(fb).push({id:(rec.F['nmrshiftdb2 ID']||'').trim(),s})}else if(process.env.HOLD&&C.fnv(ik)%10===0)hold.push(s);else train.push(s)}
console.error('train records',train.length,'drug fb',drug.size);
function build(nuc,scale,sv){const M=new Map();for(const d of train)for(const x of d[nuc])if(!sv||x.sv===sv)for(let L=0;L<=ML;L++){const hs=[C.fnv(L+':'+x.cs[L])];if(x.ck&&L>=CO)hs.push(C.fnv('k'+L+':'+x.ck[L]));for(const h of hs){let e=M.get(h);if(!e){e={s:0,n:0,v:[]};M.set(h,e)}e.s+=x.ppm;e.n++;if(e.v.length<64)e.v.push(x.ppm)}}
  const med=a=>{const b=[...a].sort((x,y)=>x-y);const m=b.length>>1;return b.length%2?b[m]:(b[m-1]+b[m])/2};
  const arr=[...M].map(([h,e])=>[h,Math.round((e.n>=3?med(e.v):e.s/e.n)*scale),Math.min(255,e.n)]).sort((a,b)=>a[0]-b[0]);
  return {keys:Uint32Array.from(arr.map(a=>a[0])),val:Int16Array.from(arr.map(a=>a[1])),cnt:Uint8Array.from(arr.map(a=>a[2])),scale}}
const T={c:build('c',10),h:build('h',100)};const TS={};const SD=+(process.env.SD??-1);if(SD>=0)for(const sv of ['d2o','cdcl3','dmso','meod'])TS[sv]={c:build('c',10,sv),h:build('h',100,sv)};
const CD=+(process.env.CD||1);const coarseP=(Tn,ck)=>{if(!ck)return null;for(let L=ck.length-1;L>=CO;L--){const j=C.lookup(Tn,C.fnv('k'+L+':'+ck[L]));if(j>=0)return {ppm:Tn.val[j]/Tn.scale,n:Tn.cnt[j],level:L-0.5}}return null};
const pick=(nuc,G,cs,i,sv,ck)=>{let pg=C.predictShift(T[nuc],G,cs,i,nuc);if(CO&&pg&&!pg.ex){const q=coarseP(T[nuc],ck);if(q&&q.level>=pg.level+CD)pg={...pg,ppm:q.ppm,n:q.n,level:q.level}}if(SD<0||!TS[sv])return pg;const ps=C.predictShift(TS[sv][nuc],G,cs,i,nuc);if(!ps)return pg;if(!pg||ps.level>=pg.level-SD)return ps;return pg};
const TOL={c:5,h:0.3};const rows=[];
for(const x of sel.all){const L=drug.get(x.fb);if(!L){console.error('no records',x.name);continue}
  for(const nuc of ['h','c']){// first record that has this nucleus, its first experimental spectrum
    let rec=null,sp=null;for(const r of L){if(r.s.spec[nuc].length){rec=r;sp=r.s.spec[nuc].sort((a,b)=>+a.k-+b.k)[0];break}}if(!sp)continue;
    for(const a of sp.atoms){const p=pick(nuc,rec.s.G,a.cs,a.i,svc(sp.solv),a.ck);const ex=nuc==='h'?C.exClass(rec.s.G,a.i):null;
      const alt=[];for(const r2 of L)for(const sp2 of r2.s.spec[nuc]){if(sp2===sp)continue;for(const b of sp2.atoms)if(b.cs[5]===a.cs[5])alt.push(+b.ppm.toFixed(2))}
      rows.push({spr:+a.spr.toFixed(2),alt:[...new Set(alt)],deg:rec.s.G.at[a.i].h,ring:rec.s.G.at[a.i].ring,drug:x.name,set:x.set,id:rec.id,nuc,solv:sp.solv,atom:a.i,group:ex||'',exp:+a.ppm.toFixed(2),pred:p?+p.ppm.toFixed(2):null,err:p?+Math.abs(p.ppm-a.ppm).toFixed(2):null,hit:p?Math.abs(p.ppm-a.ppm)<=TOL[nuc]:false,level:p?p.level:-1,n:p?p.n:0,cf:p?p.cf:''})}}}
if(hold.length){const e={c:[],h:[]};for(const d of hold)for(const nuc of ['c','h'])for(const sp of d.spec[nuc])for(const a of sp.atoms){const p=pick(nuc,d.G,a.cs,a.i,svc(sp.solv),a.ck);if(!p)continue;if(nuc==='h'&&C.exClass(d.G,a.i))continue;e[nuc].push(Math.abs(p.ppm-a.ppm))}
  for(const nuc of ['c','h']){const a=e[nuc];console.log('[hold]',nuc,'n',a.length,'hit',(100*a.filter(x=>x<=TOL[nuc]).length/a.length).toFixed(1)+'%','MAE',(a.reduce((x,y)=>x+y,0)/a.length).toFixed(3))}}
fs.writeFileSync(process.env.OUT||'/work/drug/rows.json',JSON.stringify(rows));
const pct=(f)=>{const a=rows.filter(f);return a.length?(100*a.filter(r=>r.hit).length/a.length).toFixed(1)+'% of '+a.length:'-'};
for(const set of ['test','dev']){console.log(`[${set}] drugs ${new Set(rows.filter(r=>r.set===set).map(r=>r.drug)).size}`);
  console.log('  13C            ',pct(r=>r.set===set&&r.nuc==='c'));
  console.log('  1H all         ',pct(r=>r.set===set&&r.nuc==='h'));
  console.log('  1H non-exch    ',pct(r=>r.set===set&&r.nuc==='h'&&!r.group));
  console.log('  1H exchangeable',pct(r=>r.set===set&&r.nuc==='h'&&r.group));
  const mae=(f)=>{const a=rows.filter(f).filter(r=>r.err!=null);return (a.reduce((s,r)=>s+r.err,0)/a.length).toFixed(3)};
  console.log('  MAE C',mae(r=>r.set===set&&r.nuc==='c'),'H',mae(r=>r.set===set&&r.nuc==='h'),'H nonex',mae(r=>r.set===set&&r.nuc==='h'&&!r.group))}
