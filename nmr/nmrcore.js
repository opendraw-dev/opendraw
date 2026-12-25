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
function centerTok(G,i){const a=G.at[i];let d=0,t=0;for(const [,bi] of a.nb){const b=G.bonds[bi];if(!b.arom&&b.o===2)d++;if(b.o===3)t++}return tok(a)+'D'+a.nb.length+(d?'d'+d:'')+(t?'t'+t:'')+(a.ring?'r':'')}
// sphere codes: each node keyed by its path; a sphere = sorted keys of the nodes first reached at that depth (ring closures add '&')
function codes(G,i,maxL){maxL=maxL||4;const key=new Map([[i,'']]),depth=new Map([[i,0]]);let front=[i];const out=[];
  for(let L=1;L<=maxL;L++){const cand=new Map(),clos=[];
    for(const u of front)for(const [v,bi] of G.at[u].nb){const k=key.get(u)+'/'+bsym(G.bonds[bi])+tok(G.at[v],L);
      if(depth.has(v)){if(depth.get(v)>=L-1&&v!==i&&depth.get(v)!==depth.get(u)-1)clos.push(key.get(u)+'&');continue}
      if(!cand.has(v)||k<cand.get(v))cand.set(v,k)}
    const nf=[];for(const [v,k] of cand){key.set(v,k);depth.set(v,L);nf.push(v)}
    out.push([...cand.values(),...clos].sort().join('|'));front=nf;if(!nf.length){for(let j=L+1;j<=maxL;j++)out.push('');break}}
  const c=centerTok(G,i);const res=[c];let acc=c;for(let L=0;L<maxL;L++){acc+='#'+out[L];res.push(acc)}return res}
function fnv(s){let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h>>>0}
// tables: {keys:Uint32Array sorted, val:Int16Array (ppm*scale), cnt:Uint8Array, scale}
function lookup(T,h){const K=T.keys;let lo=0,hi=K.length-1;while(lo<=hi){const m=(lo+hi)>>1,v=K[m];if(v===h)return m;if(v<h)lo=m+1;else hi=m-1}return -1}
function predictAtom(T,cs){for(let L=cs.length-1;L>=0;L--){const j=lookup(T,fnv(L+':'+cs[L]));if(j>=0)return {ppm:T.val[j]/T.scale,n:T.cnt[j],level:L}}return null}
function decode(b64){const bin=typeof atob==='function'?atob(b64):Buffer.from(b64,'base64').toString('binary');const u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u}
function loadTable(o){const u=decode(o.data);const n=o.n;const buf=u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength);const keys=new Uint32Array(buf,0,n),val=new Int16Array(buf,n*4,n),cnt=new Uint8Array(buf,n*6,n);return {keys,val,cnt,scale:o.scale}}
// compact form: deflate-raw of [varint key deltas][Int16 values][Uint8 counts]
function parseVZ(u,o){const n=o.n,keys=new Uint32Array(n);let p=0,prev=0;for(let i=0;i<n;i++){let d=0,m=1,b;do{b=u[p++];d+=(b&127)*m;m*=128}while(b&128);prev+=d;keys[i]=prev}
  const rest=u.slice(p);const val=new Int16Array(rest.buffer,0,n),cnt=new Uint8Array(rest.buffer,n*2,n);return {keys,val,cnt,scale:o.scale}}
async function loadTableAsync(o){if(o.enc!=='vz')return loadTable(o);const z=decode(o.data);let u;
  if(typeof DecompressionStream!=='undefined'){const ds=new DecompressionStream('deflate-raw');const r=new Blob([z]).stream().pipeThrough(ds);u=new Uint8Array(await new Response(r).arrayBuffer())}
  else u=new Uint8Array(require('zlib').inflateRawSync(Buffer.from(z)));return parseVZ(u,o)}
const api={prep,loadTableAsync,codes,fnv,lookup,predictAtom,loadTable,centerTok,tok};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ODNMR=api})(typeof window!=='undefined'?window:globalThis);
