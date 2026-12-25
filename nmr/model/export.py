import lightgbm as lgb,json,numpy as np,zlib,base64,pandas as pd
m=lgb.Booster(model_file='h_final.txt');F=json.load(open('h_final_feats.json'))
full=[int(c[1:]) for c in F]
J=m.dump_model()
fs,ts,ls,rs,ms,vs,noff,loff=[],[],[],[],[],[],[],[]
types=set()
for t in J['tree_info']:
    nodes=[];leaves=[]
    def walk(nd):
        if 'leaf_value' in nd or 'leaf_index' in nd and 'split_feature' not in nd:
            leaves.append(nd['leaf_value']);return ~(len(leaves)-1)
        k=len(nodes);nodes.append(None)
        l=walk(nd['left_child']);r=walk(nd['right_child'])
        mt=nd['missing_type'];types.add((nd['decision_type'],mt))
        flag=(1 if nd['default_left'] else 0)|(2 if mt=='NaN' else 0)|(4 if mt=='Zero' else 0)
        nodes[k]=(full[nd['split_feature']],nd['threshold'],l,r,flag);return k
    s=t['tree_structure']
    if 'split_feature' not in s: leaves.append(s['leaf_value'])
    else: walk(s)
    noff.append(len(fs));loff.append(len(vs))
    for (f,th,l,r,fl) in nodes: fs.append(f);ts.append(th);ls.append(l);rs.append(r);ms.append(fl)
    vs.extend(leaves)
print('types',types,'trees',len(noff),'nodes',len(fs),'leaves',len(vs))
buf=np.array(fs,np.int16).tobytes()+np.array(ts,np.float32).tobytes()+np.array(ls,np.int32).tobytes()+np.array(rs,np.int32).tobytes()+np.array(ms,np.uint8).tobytes()+np.array(vs,np.float32).tobytes()
c=zlib.compressobj(9,zlib.DEFLATED,-15);z=c.compress(buf)+c.flush()
o={'ver':1,'nn':len(fs),'nl':len(vs),'noff':noff,'loff':loff,'nfeat':len(J['feature_names']) and max(full)+1,'enc':'zraw','data':base64.b64encode(z).decode()}
hdr='/* OpenDraw 1H shift model (gradient-boosted trees). Trained on nmrshiftdb2 experimental data (https://nmrshiftdb.nmr.uni-koeln.de); available under the nmrshiftdb2 Database License: https://nmrshiftdb.nmr.uni-koeln.de/nmrshiftdbhtml/nmrshiftdb2datalicense.txt */\n'
open('/work/nmr/nmrml.js','w').write(hdr+'window.ODNMRML='+json.dumps(o,separators=(',',':'))+';\n')
import os;print('size',os.path.getsize('/work/nmr/nmrml.js'))
# reference predictions for check
d=pd.read_csv('feat_h4.csv',low_memory=False);X=d[d.set=='dev'].head(200)
import re
Fall=[c for c in d.columns if re.fullmatch(r'f\d+',c)]
json.dump({'x':X[Fall].astype(float).where(X[Fall].notna(),None).values.tolist(),'p':m.predict(X[F]).tolist()},open('/tmp/mlcheck.json','w'))
