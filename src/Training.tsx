import React,{useState,useRef,useEffect} from 'react'
import {BrainCircuit,Download,Play,RotateCcw} from 'lucide-react'
import {samples} from './experiment.js'
import {panel,saveFile} from './Workshop'
export function Training(){
 const [seed,choose]=useState(1977),[result,show]=useState<any>(null),[running,set]=useState(false),[error,warn]=useState('')
 const task=useRef<Worker|null>(null)
 useEffect(()=>()=>task.current?.terminate(),[])
 function fit(){
   warn('');set(true)
   function fail(){warn('Training could not start. Reload this page and try again.');set(false);task.current?.terminate()}
   try{
    const w=new Worker(new URL('./fit.worker.js',import.meta.url),{type:'module'})
    task.current=w;w.onerror=fail
    w.onmessage=e=>{show(e.data);set(false);w.terminate()}
    w.postMessage(seed)
   }catch{fail()}
 }
 function data(){
   const header='run,second,partition,voltage,current,cell_C,air_C,delta_C,slope_C_s,watts,rising,source'
   const rows=samples(seed).map(s=>[s.run,s.t,s.run<80?'train':'test',...s.x,s.y,'synthetic'].join(','))
   saveFile('training-'+seed+'.csv',[header,...rows].join('\n'))
 }
 const f=result?.report.forest
 return <section className={panel+' training'}>
   <div className="panelhead"><h2 className="cat-title"><BrainCircuit/>Train a practice model</h2><span className="status">Simulated · set {seed}</span></div>
   <p>Generate 100 battery runs. Train 100 trees on the first 80 runs and test on the last 20. Practice models stay separate from live predictions.</p>
   <div className="lab-actions">
    <button className="primary" disabled={running} onClick={fit}><Play/>{running?'Training…':'Train and test'}</button>
    <button disabled={running} onClick={()=>{choose(seed+1);show(null)}}><RotateCcw/>New dataset</button>
    <button onClick={data}><Download/>Dataset CSV</button>
    {result&&<button onClick={()=>saveFile('practice-model-'+seed+'.json',JSON.stringify(result))}><Download/>Model JSON</button>}
   </div>
   {running&&<progress aria-label="Training model"/>}
   {error&&<p role="alert">{error}</p>}
   {f&&<><strong role="status">{f.tp+f.tn} of 280 test intervals correct · {((f.tp+f.tn)/2.8).toFixed(1)}% accuracy</strong>
    <div className="table-scroll"><table><thead><tr><th>Actual pattern</th><th>Predicted rise</th><th>Predicted normal</th></tr></thead>
    <tbody><tr><td>Rising</td><td>{f.tp}</td><td>{f.fn}</td></tr><tr><td>Normal</td><td>{f.fp}</td><td>{f.tn}</td></tr></tbody></table></div>
    <p>The slope rule missed {result.report.rule.fn} rising readings and flagged {result.report.rule.fp} normal readings. This forest missed {f.fn} and flagged {f.fp}. These results apply only to this generated dataset.</p></>}
 </section>
}
