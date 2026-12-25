/* OpenDraw NMR core: atom environment codes (HOSE-like spheres), shift lookup, spectrum helpers.
   The same code builds the shift tables (Node) and predicts in the app, so the codes always match. MIT licence. */
(function(root){
const VAL={C:4,N:3,O:2,S:2,P:3,F:1,Cl:1,Br:1,I:1,B:3,Si:4,Se:2,H:1};
function prep(M){ // M: {atoms:[{el,chg}], bonds:[{a,b,o}]} -> graph with heavy atoms only
  const n=M.atoms.length,isH=M.atoms.map(a=>a.el==='H'),idx=[],back=[];let k=0;for(let i=0;i<n;i++){if(!isH[i]){idx[i]=k++;back.push(i)}else idx[i]=-1}
  const N=back.length,at=back.map(i=>({el:M.atoms[i].el,chg:M.atoms[i].chg||0,h:0,nb:[],ar:false,ring:false})),hOwner=new Array(n).fill(-1);
  const bonds=[];for(const b of M.bonds){const A=b.a,B=b.b;if(isH[A]&&isH[B])continue;if(isH[A]||isH[B]){const hv=isH[A]?B:A,hh=isH[A]?A:B;at[idx[hv]].h++;hOwner[hh]=idx[hv];continue}
    const o=b.o===4?1.5:(b.o||1),x=idx[A],y=idx[B];const bi=bonds.length;bonds.push({a:x,b:y,o,ar:b.o===4});at[x].nb.push([y,bi]);at[y].nb.push([x,bi])}
  // implicit hydrogens
  for(const a of at){let s=0;for(const [,bi] of a.nb)s+=bonds[bi].o;let v=VAL[a.el];if(v==null)continue;
    if(a.el==='N'&&a.chg>0)v=4;else if(a.el==='O'&&a.chg<0)v=1;else if(a.el==='O'&&a.chg>0)v=3;else if(a.el==='N'&&a.chg<0)v=2;else if(a.el==='C'&&a.chg!==0)v=3;
    else if((a.el==='S'||a.el==='Se')&&s>2)v=s>4?6:4;else if(a.el==='P'&&s>3)v=5;
    a.h+=Math.max(0,Math.round(v-s))}
  // rings up to 7 members
  const rings=[];const seen=new Set();
  for(let s0=0;s0<N;s0++){const st=[[s0,[s0]]];while(st.length){const [u,p]=st.pop();if(p.length>7)continue;for(const [v] of at[u].nb){if(v===s0&&p.length>=3){const key=[...p].sort((x,y)=>x-y).join(',');if(!seen.has(key)){seen.add(key);rings.push(p.slice())}continue}if(v<s0||p.includes(v))continue;st.push([v,p.concat(v)])}}
    if(rings.length>400)break}
  for(const r of rings)for(const i of r)at[i].ring=true;
  const bondBetween=(x,y)=>{for(const [v,bi] of at[x].nb)if(v===y)return bonds[bi];return null};
  const arRing=new Array(rings.length).fill(false);
  for(let it=0;it<6;it++){let ch=false;rings.forEach((r,ri)=>{if(arRing[ri])return;const L=r.length;if(L!==5&&L!==6)return;const rs=new Set(r);
      const ok=i=>{const a=at[i];for(const [v,bi] of a.nb){const b=bonds[bi];if(b.ar)return true;if(b.o===2&&(rs.has(v)||at[v].ar))return true}return a.ar};
      const good=r.filter(ok);
      if(L===6&&good.length===6&&r.every(i=>['C','N','P'].includes(at[i].el)))ch=arRing[ri]=true;
      else if(L===5&&good.length===4){const x=r.find(i=>!ok(i));const a=at[x];if(['O','S','Se'].includes(a.el)||(a.el==='N'&&a.nb.length+a.h===3)||(a.el==='C'&&a.chg<0)){ch=arRing[ri]=true}}
      else if(L===5&&good.length===5&&r.every(i=>['C','N'].includes(at[i].el)))ch=arRing[ri]=true;
      if(arRing[ri])for(const i of r)at[i].ar=true});if(!ch)break}
  for(let ri=0;ri<rings.length;ri++)if(arRing[ri]){const r=rings[ri];for(let j=0;j<r.length;j++){const b=bondBetween(r[j],r[(j+1)%r.length]);if(b)b.arom=true}}
  for(const b of bonds)if(b.ar)b.arom=true;
  return {at,bonds,idx,back,hOwner,rings,arRing}}
const bsym=b=>b.arom?'*':b.o>=3?'#':b.o===2?'=':'-';
var PATHK=true,NOH=2;
function tok(a,L){return (a.ar?a.el.toLowerCase():a.el)+(a.chg>0?'+':a.chg<0?'-':'')+(a.h&&!(L>=NOH)?'H'+a.h:'')}
var CTOK=+(typeof process!=='undefined'&&process.env&&process.env.CTOK||1);
function ctok(a){return CTOK===2?(a.el==='C'?(a.ar?'c':'C'):a.el==='H'?'H':/^(F|Cl|Br|I)$/.test(a.el)?'X':a.el):(a.ar?a.el.toLowerCase():a.el)}
function centerTok(G,i){const a=G.at[i];let d=0,t=0;for(const [,bi] of a.nb){const b=G.bonds[bi];if(!b.arom&&b.o===2)d++;if(b.o===3)t++}return tok(a)+'D'+a.nb.length+(d?'d'+d:'')+(t?'t'+t:'')+(a.ring?'r':'')}
// sphere codes: each node keyed by its path; a sphere = sorted keys of the nodes first reached at that depth (ring closures add '&')
function codes(G,i,maxL,coarse){maxL=maxL||4;const key=new Map([[i,'']]),depth=new Map([[i,0]]);let front=[i];const out=[];
  for(let L=1;L<=maxL;L++){const cand=new Map(),clos=[];
    for(const u of front)for(const [v,bi] of G.at[u].nb){const k=coarse&&L>=coarse?key.get(u)+'/'+ctok(G.at[v]):key.get(u)+'/'+bsym(G.bonds[bi])+tok(G.at[v],L);
      if(depth.has(v)){if(!(coarse&&L>=coarse)&&depth.get(v)>=L-1&&v!==i&&depth.get(v)!==depth.get(u)-1)clos.push(key.get(u)+'&');continue}
      if(!cand.has(v)||k<cand.get(v))cand.set(v,k)}
    const nf=[];for(const [v,k] of cand){key.set(v,k);depth.set(v,L);nf.push(v)}
    out.push([...cand.values(),...clos].sort().join('|'));front=nf;if(!nf.length){for(let j=L+1;j<=maxL;j++)out.push('');break}}
  const c=centerTok(G,i);const res=[c];let acc=c;for(let L=0;L<maxL;L++){acc+='#'+out[L];res.push(acc)}return res}
// exchangeable-proton class for an O/N/S atom with H (shift depends on solvent, concentration, H-bonding)
function exClass(G,i){const A=G.at,a=A[i];if(!a||!a.h||!['O','N','S'].includes(a.el))return null;
  const bo=(x,y)=>{for(const [v,bi] of A[x].nb)if(v===y)return G.bonds[bi];return null};
  const dblO=(c)=>A[c].nb.some(([v,bi])=>(A[v].el==='O'||A[v].el==='S')&&v!==i&&!G.bonds[bi].arom&&G.bonds[bi].o===2);
  const nbs=a.nb.map(([v])=>v);
  if(a.chg>0)return a.el+'+';
  if(a.el==='O'){if(!nbs.length)return 'H2O';const c=nbs[0],C=A[c];
    if(C.el==='C'&&dblO(c))return 'COOH';
    if(C.el==='S'||C.el==='P')return 'acidOH';
    if(C.el==='N')return 'NOH';
    if(C.el==='C'&&C.ar){// intramolecular H-bond to an ortho carbonyl / nitro / imine
      for(const [o] of C.nb){if(!A[o].ar||o===i)continue;for(const [x] of A[o].nb){if(x===c||A[x].ar)continue;const X=A[x];
        if(X.el==='C'&&X.nb.some(([v,bi])=>(A[v].el==='O'||A[v].el==='N')&&G.bonds[bi].o===2))return 'ArOH-hb';
        if(X.el==='N'&&X.nb.some(([v])=>A[v].el==='O'))return 'ArOH-hb'}}
      return 'ArOH'}
    if(C.el==='C'&&C.nb.some(([v,bi])=>v!==i&&!G.bonds[bi].arom&&G.bonds[bi].o===2))return 'enol';
    if(C.el==='C')return 'ROH';return 'OH'}
  if(a.el==='N'){if(a.ar)return 'NHar';
    if(nbs.some(c=>A[c].el==='S'&&A[c].nb.filter(([v])=>A[v].el==='O').length>=2))return 'SO2NH';
    const acyl=nbs.filter(c=>A[c].el==='C'&&dblO(c)).length;if(acyl>=2)return 'imide';
    if(acyl===1)return a.h>=2?'CONH2':'CONH';
    if(nbs.some(c=>A[c].el==='C'&&A[c].nb.some(([v,bi])=>v!==i&&A[v].el==='N'&&G.bonds[bi].o===2)))return 'amidine';
    if(nbs.some(c=>A[c].ar))return a.h>=2?'ArNH2':'ArNH';
    if(nbs.some(c=>A[c].el==='N'||A[c].el==='O'))return 'NNH';
    return a.h>=2?'RNH2':'RNH'}
  if(a.el==='S'){return nbs.some(c=>A[c].ar)?'ArSH':'RSH'}return null}
function fnv(s){let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h>>>0}
// tables: {keys:Uint32Array sorted, val:Int16Array (ppm*scale), cnt:Uint8Array, scale}
function lookup(T,h){const K=T.keys;let lo=0,hi=K.length-1;while(lo<=hi){const m=(lo+hi)>>1,v=K[m];if(v===h)return m;if(v<h)lo=m+1;else hi=m-1}return -1}
function predictAtom(T,cs){for(let L=cs.length-1;L>=0;L--){const j=lookup(T,fnv(L+':'+cs[L]));if(j>=0)return {ppm:T.val[j]/T.scale,n:T.cnt[j],level:L}}return null}
function predictAll(T,cs){const f=[];for(let L=cs.length-1;L>=0;L--){const j=lookup(T,fnv(L+':'+cs[L]));if(j>=0)f.push({ppm:T.val[j]/T.scale,n:T.cnt[j],level:L})}return f}
// --- shift policy (shared by the app and the test scripts) ---
// typical absolute error [level][n=1, n>=2], 10% molecule holdout of nmrshiftdb2 (1H: non-exchangeable H only)
var PERR={c:[[25.8,25.8],[9.6,9.6],[4.6,4.4],[2.45,2.35],[1.52,1.3],[1.18,0.75]],h:[[1.34,1.34],[0.84,0.84],[0.49,0.45],[0.26,0.24],[0.21,0.14],[0.14,0.1]]};
// exchangeable H: typical error of the table value on the same holdout, typical range in common solvents (CDCl3 / DMSO-d6)
var EXI={COOH:[1.1,'10–13.5',[9.5,14.5]],ROH:[0.9,'1–5.5'],ArOH:[2.1,'4.5–10'],'ArOH-hb':[0.6,'10–12.5'],enol:[2,'10–16'],NOH:[1.2,'8–11.5'],acidOH:[1.8,''],
  CONH:[0.8,'5.5–9'],CONH2:[0.6,'5–7.5'],imide:[0.9,'8–11.5'],NHar:[1.3,'7.5–12.5'],ArNH2:[1,'3.5–5.5'],ArNH:[1.8,'3.5–8'],RNH2:[1.2,'0.5–2.5'],RNH:[2.2,'0.5–2.5'],
  amidine:[1.3,'6–10'],SO2NH:[1,'4.5–10'],NNH:[1,'3–10'],RSH:[0.6,'1–2'],ArSH:[1,'3–4'],'N+':[2.1,'7–10'],'O+':[2,''],'S+':[2,''],H2O:[1.5,''],OH:[1.5,'']};
function predictShift(T,G,cs,i,nuc){const f=predictAll(T,cs);if(!f.length)return null;let p=f[0];
  const ex=nuc==='h'?exClass(G,i):null;
  if(ex){const I=EXI[ex]||[1.5,''],w=I[2];if(w&&(p.ppm<w[0]||p.ppm>w[1])){const q=f.find(z=>z.ppm>=w[0]&&z.ppm<=w[1]);p=q||{ppm:(w[0]+w[1])/2,n:0,level:-1}}
    return {ppm:p.ppm,n:p.n,level:p.level,err:I[0],cf:'vary',ex,range:I[1]}}
  const err=PERR[nuc][p.level][p.n>=2?1:0];const hi=nuc==='c'?[1.35,2.5,5]:[0.15,0.3,0.55];
  const cf=err<=hi[0]&&p.n>=2?'hi':err<=hi[1]?'md':err<=hi[2]?'lo':'vl';
  return {ppm:p.ppm,n:p.n,level:p.level,err,cf,ex:null}}
// --- end shift policy ---
// --- 1H model features (shared by the app and the training scripts) ---
function atypeML(G,v){const a=G.at[v];if(a.el==='C'){if(a.ar)return 2;let d=0,t=0;for(const [,bi] of a.nb){const b=G.bonds[bi];if(b.o===3)t++;else if(b.o===2&&!b.arom)d++}return t?3:d?1:0}
  const m={N:a.ar?5:4,O:6,S:8,F:9,Cl:10,Br:11,I:12,P:13};let k=m[a.el];if(k==null)return 14;if(a.el==='O'){for(const [,bi] of a.nb)if(G.bonds[bi].o===2&&!G.bonds[bi].arom)return 7}return k}
function c13ML(TC,G,v){if(G.at[v].el!=='C')return [NaN,-1];G._cc=G._cc||new Map();if(!G._cc.has(v))G._cc.set(v,codes(G,v,5));const L=predictAll(TC,G._cc.get(v));return L.length?[L[0].ppm,L[0].level]:[NaN,-1]}
var XSML=['COOH','ROH','ArOH','ArOH-hb','enol','NOH','acidOH','CONH','CONH2','imide','NHar','ArNH2','ArNH','RNH2','RNH','amidine','SO2NH','NNH','RSH','ArSH','N+'];
function solvML(s){return /D2O|Deuterium/i.test(s)?1:/CDCl3|Chloroform/i.test(s)?2:/DMSO/i.test(s)?3:/CD3OD|Methanol/i.test(s)?4:0}
function hFeat(TH,TC,G,cs,i,solv){const f=[];const L=predictAll(TH,cs);const byL=new Array(6).fill(null);for(const p of L)byL[p.level]=p;
  for(let l=0;l<6;l++){f.push(byL[l]?byL[l].ppm:NaN,byL[l]?Math.log1p(byL[l].n):0,NaN)}f.push(L.length?L[0].level:-1);
  {const [cp,cl]=c13ML(TC,G,i);f.push(cp,cl);const nb=G.at[i].nb.map(([v])=>c13ML(TC,G,v)[0]).filter(x=>!isNaN(x));f.push(nb.length?Math.max(...nb):NaN,nb.length?Math.min(...nb):NaN,nb.length?nb.reduce((a,b)=>a+b,0)/nb.length:NaN)}
  const a=G.at[i];f.push(['C','N','O','S'].indexOf(a.el),a.ar?1:0,a.ring?1:0,a.nb.length,a.h,a.chg);
  let d=0,t=0;for(const [,bi] of a.nb){const b=G.bonds[bi];if(b.o===3)t++;else if(b.o===2&&!b.arom)d++}f.push(d,t);
  let rs=0;for(const r of G.rings)if(r.includes(i)&&(!rs||r.length<rs))rs=r.length;f.push(rs);
  const dist=new Map([[i,0]]);let fr=[i];for(let l=1;l<=4;l++){const nf=[];for(const u of fr)for(const [v] of G.at[u].nb)if(!dist.has(v)){dist.set(v,l);nf.push(v)}fr=nf}
  const cnt=[];for(let l=1;l<=4;l++)cnt.push(new Array(15).fill(0));const hs=[0,0,0,0],rg=[0,0,0,0],ch=[0,0,0,0];
  for(const [v,l] of dist){if(!l)continue;cnt[l-1][atypeML(G,v)]++;hs[l-1]+=G.at[v].h;if(G.at[v].ring)rg[l-1]++;if(G.at[v].chg)ch[l-1]++}
  for(let l=0;l<4;l++)f.push(...cnt[l],hs[l],rg[l],ch[l]);
  const bt=[0,0,0,0];for(const [,bi] of a.nb){const b=G.bonds[bi];bt[b.arom?3:b.o===3?2:b.o===2?1:0]++}f.push(...bt);
  {const HB=new Array(96).fill(0);for(const [v,l] of dist){if(!l||l>3)continue;const q=G.at[v];HB[fnv(l+':'+(q.ar?q.el.toLowerCase():q.el)+q.h+(q.ring?'r':'')+q.nb.length)%96]++}f.push(...HB)}
  {const xc=exClass(G,i);f.push(xc?XSML.indexOf(xc):-1)}
  f.push(solvML(solv||''));return f}
// boosted trees: M={base, trees:[{f:Int16Array, t:Float32Array, l:Int32Array, r:Int32Array, m:Uint8Array, v:Float32Array}]}; child <0 = leaf ~idx; m bit0 default-left, bit1 NaN-as-missing
function treePredict(M,x){let s=M.base||0;for(const T of M.trees){let n=0;if(T.f.length===0){s+=T.v[0];continue}
    while(n>=0){let v=x[T.f[n]];let left;if(v!==v){if(T.m[n]&2)left=!!(T.m[n]&1);else{v=0;left=v<=T.t[n]}}else left=v<=T.t[n];n=left?T.l[n]:T.r[n]}s+=T.v[~n]}return s}
// --- end 1H model ---
function decode(b64){const bin=typeof atob==='function'?atob(b64):Buffer.from(b64,'base64').toString('binary');const u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u}
function loadTable(o){const u=decode(o.data);const n=o.n;const buf=u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength);const keys=new Uint32Array(buf,0,n),val=new Int16Array(buf,n*4,n),cnt=new Uint8Array(buf,n*6,n);return {keys,val,cnt,scale:o.scale}}
// compact form: deflate-raw of [varint key deltas][Int16 values][Uint8 counts]
function parseVZ(u,o){const n=o.n,keys=new Uint32Array(n);let p=0,prev=0;for(let i=0;i<n;i++){let d=0,m=1,b;do{b=u[p++];d+=(b&127)*m;m*=128}while(b&128);prev+=d;keys[i]=prev}
  const rest=u.slice(p);const val=new Int16Array(rest.buffer,0,n),cnt=new Uint8Array(rest.buffer,n*2,n);return {keys,val,cnt,scale:o.scale}}
async function loadTableAsync(o){if(o.enc!=='vz')return loadTable(o);const z=decode(o.data);let u;
  if(typeof DecompressionStream!=='undefined'){const ds=new DecompressionStream('deflate-raw');const r=new Blob([z]).stream().pipeThrough(ds);u=new Uint8Array(await new Response(r).arrayBuffer())}
  else u=new Uint8Array(require('zlib').inflateRawSync(Buffer.from(z)));return parseVZ(u,o)}
async function loadModelAsync(o){const z=decode(o.data);let u;
  if(typeof DecompressionStream!=='undefined'){const ds=new DecompressionStream('deflate-raw');const r=new Blob([z]).stream().pipeThrough(ds);u=new Uint8Array(await new Response(r).arrayBuffer())}
  else u=new Uint8Array(require('zlib').inflateRawSync(Buffer.from(z)));const b=u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength);const nn=o.nn,nl=o.nl;let p=0;
  const f=new Int16Array(b.slice(p,p+nn*2));p+=nn*2;const t=new Float32Array(b.slice(p,p+nn*4));p+=nn*4;const l=new Int32Array(b.slice(p,p+nn*4));p+=nn*4;const r=new Int32Array(b.slice(p,p+nn*4));p+=nn*4;const m=new Uint8Array(b.slice(p,p+nn));p+=nn;const v=new Float32Array(b.slice(p,p+nl*4));
  return {trees:o.noff.map((s,k)=>{const e=k+1<o.noff.length?o.noff[k+1]:nn,ls=o.loff[k],le=k+1<o.loff.length?o.loff[k+1]:nl;return {f:f.subarray(s,e),t:t.subarray(s,e),l:l.subarray(s,e),r:r.subarray(s,e),m:m.subarray(s,e),v:v.subarray(ls,le)}})}}
const api={loadModelAsync,hFeat,treePredict,solvML,exClass,predictAll,predictShift,PERR,EXI,prep,loadTableAsync,codes,fnv,lookup,predictAtom,loadTable,centerTok,tok};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ODNMR=api})(typeof window!=='undefined'?window:globalThis);
