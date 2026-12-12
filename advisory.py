"""Demo forest trained from fictional trajectories. No hardware control."""
import random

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

class Forest:
    def __init__(self):
        rng=random.Random(3521)
        all_rows = list(trajectory())
        train = [r for r in all_rows if r[0]<80]
        test = [r for r in all_rows if r[0]>=80]
        self.trees=[grow(rng.choices(train,k=len(train)),rng) for _ in range(21)]
        def evaluate(fn):
            scores=dict(tp=0,tn=0,fp=0,fn=0)
            for _,x,y in test:
                prediction = fn(x)
                scores[('t' if prediction==y else 'f')+('p' if prediction else 'n')] += 1
            return scores
        self.report={'trees':len(self.trees),'train':len(train),'test':len(test),
                     'forest':evaluate(lambda x:self.vote(x)>10),
                     'rule':evaluate(lambda x:x[5]>.15)}
    def vote(self,x):
        votes=0
        for node in self.trees:
            while isinstance(node,tuple):
                node=node[2 if x[node[0]]<=node[1] else 3]
            votes+=node
        return votes

    def advise(self,a,b):
        if not a or not a['valid'] or not b['valid'] or b['seq']!=a['seq']+1:
            return None
        dt=(b['ms']-a['ms'])/1000
        if not .5<=dt<=1.6:
            return None
        slope=(b['tc']-a['tc'])/dt
        x=[b['v'],b['i'],b['tc'],b['ta'],b['tc']-b['ta'],slope,b['w']]
        return {'votes':self.vote(x),'slope':round(slope,3)}

if __name__=='__main__':
    print(Forest().report)

