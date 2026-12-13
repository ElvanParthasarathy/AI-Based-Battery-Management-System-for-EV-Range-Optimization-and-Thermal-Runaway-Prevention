"""Demo forest trained from fictional trajectories. No hardware control."""
import json, math, random
from pathlib import Path

FEATURES = ["V","A","cell_C","ambient_C","delta_C","slope_C_s","W"]
MODEL = Path(__file__).resolve().parent / "src" / "forestData.json"
TREE_COUNT = 100

def trajectory(seed=1977):
    rng = random.Random(seed)
    for run in range(100):
        hot = run % 2
        ta = rng.uniform(20,35)
        start = ta + rng.uniform(0,4)
        current = rng.uniform(.03,.29)
        rate = rng.uniform(.12,.98) if hot else rng.uniform(-.05,.07)
        ocv = rng.uniform(3.48,4.17)
        prev = start
        for k in range(1,15):
            tc = start + rate*k + rng.uniform(-.03,.03)
            i = current + rng.uniform(0,.008)
            v = ocv - .11*i
            yield run, [v,i,tc,ta,tc-ta,tc-prev,v*i], hot
            prev = tc

def impurity(n,y):
    return y*(n-y)/n

def grow(rows,rng,depth=0):
    n = len(rows)
    y = sum(r[2] for r in rows)
    if depth == 6 or n<10 or y in (0,n):
        return int(y*2 >= n)
    best = impurity(n,y)
    split = None
    for j in rng.sample(range(7),3):
        ordered = sorted(rows,key=lambda r:r[1][j])
        left = 0
        for k in range(1,n):
            left += ordered[k-1][2]
            lo,hi = ordered[k-1][1][j],ordered[k][1][j]
            if k<4 or n-k<4 or lo==hi:
                continue
            value = impurity(k,left)+impurity(n-k,y-left)
            if value<best:
                best,split = value,(j,(lo+hi)/2)
    if not split:
        return int(y*2>=n)
    j,t = split
    return (j,t,grow([r for r in rows if r[1][j]<=t],rng,depth+1),
                grow([r for r in rows if r[1][j]>t],rng,depth+1))

def features(a,b):
    if not a or not a['valid'] or not b['valid'] or b['seq']!=a['seq']+1:
        return None
    dt=(b['ms']-a['ms'])/1000
    if not .5<=dt<=1.6:
        return None
    return [b['v'],b['i'],b['tc'],b['ta'],b['tc']-b['ta'],(b['tc']-a['tc'])/dt,b['w']]


def predict(trees,x):
    votes=0
    for node in trees:
        while isinstance(node,(list,tuple)):
            node=node[2 if x[node[0]]<=node[1] else 3]
        votes+=node
    return votes


def train_model(train,test,origin):
    train_ids={r[0] for r in train}
    test_ids={r[0] for r in test}
    if train_ids & test_ids:
        raise ValueError('Whole runs must be kept separate.')
    if any({r[2] for r in group}!={0,1} for group in [train,test]):
        raise ValueError('Each partition needs both classes.')
    rng=random.Random(3521)
    trees=[grow(rng.choices(train,k=len(train)),rng) for _ in range(TREE_COUNT)]
    def evaluate(fn):
        scores=dict(tp=0,tn=0,fp=0,fn=0)
        for _,x,y in test:
            prediction=fn(x)
            scores[('t' if prediction==y else 'f')+('p' if prediction else 'n')]+=1
        return scores
    report=dict(trees=len(trees),train=len(train),test=len(test),trainRuns=len(train_ids),
                testRuns=len(test_ids),origin=origin,
                forest=evaluate(lambda x:predict(trees,x)>len(trees)/2),
                rule=evaluate(lambda x:x[5]>.15))
    return dict(version=1,features=FEATURES,trees=trees,report=report)


def demo_model():
    rows=list(trajectory())
    return train_model([r for r in rows if r[0]<80],[r for r in rows if r[0]>=80],'synthetic')


def validate_node(node,depth=0):
    if type(node) is int and node in (0,1):
        return
    if depth>=6 or not isinstance(node,list) or len(node)!=4 or type(node[0]) is not int or not 0<=node[0]<7:
        raise ValueError('Unsupported decision tree')
    if type(node[1]) not in (int,float) or not math.isfinite(node[1]):
        raise ValueError('Invalid split')
    for child in node[2:]:
        validate_node(child,depth+1)


class Forest:
    def __init__(self,path=MODEL):
        path=Path(path)
        if path.stat().st_size>2_000_000:
            raise ValueError('Model too large')
        data=json.loads(path.read_text(encoding='utf-8'))
        self.trees=data['trees']
        self.report=data['report']
        if (data['version']!=1 or data['features']!=FEATURES or len(self.trees)!=TREE_COUNT or
            self.report['trees']!=TREE_COUNT or self.report['origin']!=('synthetic' if path==MODEL else 'research')):
            raise ValueError('Incompatible model')
        for tree in self.trees:
            validate_node(tree)
        for k in ['train','test','trainRuns','testRuns']:
            if type(self.report[k]) is not int or self.report[k]<=0:
                raise ValueError('Missing evaluation')
        for k in ['forest','rule']:
            scores=[self.report[k][m] for m in ('tp','fp','tn','fn')]
            if any(type(v) is not int or v<0 for v in scores) or sum(scores)!=self.report['test']:
                raise ValueError('Inconsistent evaluation')

    def vote(self,x):
        return predict(self.trees,x)

    def advise(self,a,b):
        x=features(a,b)
        if x is None:return None
        return dict(votes=self.vote(x),trees=len(self.trees),slope=round(x[5],3),origin=self.report['origin'])


if __name__=='__main__':
    import sys
    if '--refresh' in sys.argv:
        MODEL.write_text(json.dumps(demo_model(),separators=(',',':'))+'\n',encoding='utf-8')
    print(Forest().report)

