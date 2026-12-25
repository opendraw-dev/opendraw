import pandas as pd,numpy as np,lightgbm as lgb,sys,json,os
d=pd.read_csv(sys.argv[2] if len(sys.argv)>2 else 'feat_h.csv',low_memory=False);F=[c for c in d.columns if c.startswith('f') and c not in os.environ.get('DROP','').split(',')]
BC=json.loads(sys.argv[3]) if len(sys.argv)>3 else ['f10','f8','f6','f4','f2','f0']
base=lambda X:X[BC].bfill(axis=1).iloc[:,0]  # deepest available level ppm
EXF=int(os.environ.get('EX','0'))
tr=d[(d.set=='train')&(d.ex==EXF)];va=tr[tr.fold==0];tr2=tr[tr.fold!=0]
dev=d[(d.set=='dev')&(d.ex==EXF)];
import os
P=dict(objective=sys.argv[1] if len(sys.argv)>1 else 'huber',alpha=0.3,learning_rate=float(os.environ.get('LR','0.05')),num_leaves=int(os.environ.get('NL','63')),min_data_in_leaf=20,feature_fraction=0.8,bagging_fraction=0.8,bagging_freq=1,verbose=-1,num_threads=4)
m=lgb.train(P,lgb.Dataset(tr2[F],tr2.y),int(os.environ.get('NR','3000')),valid_sets=[lgb.Dataset(va[F],va.y)],callbacks=[lgb.early_stopping(100,verbose=False)])
def rep(name,X):
    p=m.predict(X[F],num_iteration=m.best_iteration);b=base(X)
    e=np.abs(p-X.y);eb=np.abs(b-X.y)
    print(f'{name:6s} n={len(X)} model hit {np.mean(e<=0.3)*100:.1f}% MAE {e.mean():.3f} | table hit {np.mean(eb<=0.3)*100:.1f}% MAE {eb.mean():.3f}')
print('best iter',m.best_iteration);rep('valid',va);rep('dev',dev)
m.save_model(sys.argv[4] if len(sys.argv)>4 else 'h_model.txt',num_iteration=m.best_iteration)
