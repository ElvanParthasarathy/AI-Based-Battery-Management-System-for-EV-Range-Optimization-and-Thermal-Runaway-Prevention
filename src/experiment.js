// Reproducible classroom exercise. Keep complete runs in one partition.
export function random(seed){
  let x=seed>>>0
  return ()=>{x=(Math.imul(1664525,x)+1013904223)>>>0;return x/4294967296}
}
export function samples(seed){
 const r=random(seed),u=(a,b)=>a+(b-a)*r(),data=[]
 for(let run=0;run<100;run++){
   const y=run%2,ta=u(20,35),start=ta+u(0,4),i0=u(.03,.29),rate=y?u(.12,.98):u(-.05,.07),ocv=u(3.48,4.17)
   let last=start
   for(let t=1;t<=14;t++){
     const tc=start+rate*t+u(-.03,.03),amp=i0+u(0,.008),v=ocv-.11*amp
     data.push({run,t,x:[v,amp,tc,ta,tc-ta,tc-last,v*amp],y})
     last=tc
   }
 }
 return data
}
function grow(rows,r,depth=0){
 const n=rows.length,y=rows.reduce((s,v)=>s+v.y,0),leaf=+(y*2>=n)
 if(depth===6||n<10||!y||y===n)return leaf
 const g=(n,k)=>k*(n-k)/n
 let score=g(n,y),j=-1,threshold=0
 const cols=[0,1,2,3,4,5,6]
 for(let count=0;count<3;count++){
   const [k]=cols.splice(Math.floor(r()*cols.length),1)
   const ordered=rows.slice().sort((a,b)=>a.x[k]-b.x[k])
   let sum=0
   for(let i=1;i<n;i++){
     sum+=ordered[i-1].y
     const lo=ordered[i-1].x[k],hi=ordered[i].x[k]
     if(i<4||n-i<4||lo===hi)continue
     const s=g(i,sum)+g(n-i,y-sum)
     if(s<score){score=s;j=k;threshold=(lo+hi)/2}
   }
 }
 if(j<0)return leaf
 return [j,threshold,grow(rows.filter(v=>v.x[j]<=threshold),r,depth+1),grow(rows.filter(v=>v.x[j]>threshold),r,depth+1)]
}
export function votes(trees,x){
 return trees.reduce((n,node)=>{while(Array.isArray(node))node=node[x[node[0]]<=node[1]?2:3];return n+node},0)
}
export function train(seed){
 const data=samples(seed)
 const train=data.filter(v=>v.run<80),test=data.filter(v=>v.run>=80),r=random(seed+101)
 const trees=Array.from({length:100},()=>grow(Array.from({length:train.length},()=>train[Math.floor(r()*train.length)]),r))
 const check=fn=>{
   const c={tp:0,tn:0,fp:0,fn:0}
   for(const {x,y} of test){const p=+fn(x);c[(p===y?'t':'f')+(p?'p':'n')]++}
   return c
 }
 return {version:1,origin:'synthetic-experiment',seed,features:['V','A','cell_C','ambient_C','delta_C','slope_C_s','W'],trees,
  report:{train:train.length,test:test.length,forest:check(x=>votes(trees,x)>50),rule:check(x=>x[5]>.15)}}
}
