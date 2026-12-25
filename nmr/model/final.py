import pandas as pd,numpy as np,lightgbm as lgb,json
d=pd.read_csv('feat_h4.csv',low_memory=False);DROP={'f2','f5','f8','f11','f14','f17'}
import re
F=[c for c in d.columns if re.fullmatch(r'f\d+',c) and c not in DROP]
tr=d[(d.set=='train')&(d.ex==0)]
P=dict(objective='huber',alpha=0.3,learning_rate=0.1,num_leaves=63,min_data_in_leaf=20,feature_fraction=0.8,bagging_fraction=0.8,bagging_freq=1,verbose=-1,num_threads=4,seed=1)
m=lgb.train(P,lgb.Dataset(tr[F],tr.y),800);m.save_model('h_final.txt');json.dump(F,open('h_final_feats.json','w'))
R=json.load(open('rows_final.json'));rule={(r['drug'],str(r['id']),str(r['atom'])):r for r in R if r['nuc']=='h'}
out=[]
for s in ['test','dev']:
  X=d[(d.set==s)].copy();X['p']=m.predict(X[F])
  hits={'all':[],'nonex':[],'ex':[]}
  for _,r in X.iterrows():
    name,rid,atom=r.key.strip('"').split('|');rr=rule[(name,rid,atom)]
    if r.ex==1: pred=rr['pred'];
    else: pred=r.p
    h=pred is not None and abs(pred-r.y)<=0.3
    hits['all'].append(h);hits['ex' if r.ex==1 else 'nonex'].append(h)
    rr2=dict(rr);rr2['pred_model']=None if pred is None else round(float(pred),2);rr2['hit_model']=bool(h);out.append(rr2)
  print(s,{k:'%.1f%% of %d'%(100*np.mean(v),len(v)) for k,v in hits.items()})
json.dump(out,open('rows_model_h.json','w'))
