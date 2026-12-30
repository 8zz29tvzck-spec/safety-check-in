// Tries thousands of made-up histories, then lets the person go quiet. Somebody must always get a real alert.
// node test/fuzz.mjs <seed> <how many>
import { actions, advanceAll, blank, nextStep, running, onRun, anyLive } from '../src/tracks.js';
import { actions as rules, isLive, UPDATES } from '../src/rules.js';
const MIN=60000,H=60*MIN;let seed=+process.argv[2]||1;const N=+process.argv[3]||3000;
const R=()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296},pick=a=>a[R()*a.length|0];
const bugs={};const bug=(k,x)=>{(bugs[k]??={n:0,ex:x}).n++};
for(let g=0;g<N;g++){
 let s=blank('Al',pick(['Australia/Sydney','Australia/Perth','Europe/London','America/New_York','Pacific/Auckland','Australia/Lord_Howe'])),now=Date.UTC(2026,pick([2,3,8,9,11]),1+R()*28|0,R()*24|0,R()*60|0),log=[],alerts=[];
 const take=(name,out)=>{if(!out||out.error)return false;if(out.state)s=out.state;for(const m of out.messages||[])if(m.to==='contact')alerts.push({at:now,kind:m.kind,quick:m.quick});log.push(`${new Date(now).toISOString().slice(5,16)} ${name} -> ${s.phase}/${s.side?.phase||'-'}`);return true};
 const act=(name,b={})=>{const c=structuredClone(s);let o;try{o=actions[name](c,now,b)}catch(e){bug('throws '+name+' '+e.message,log.slice(-5));return}if(o&&!o.error){s=c;take(name,o)}};
 const contact=()=>{const t=pick([s,s.side].filter(x=>x&&isLive(x))||[]);if(!t)return;const i=pick(t.told),a=pick(['handle','cant','safe','undo','news']);const c=structuredClone(s);let o;try{o=onRun(c,t.run,x=>rules.contact(x,now,{i,action:a,news:UPDATES[0]}))}catch(e){bug('throws contact '+a+' '+e.message,log.slice(-5));return}if(o&&!o.error){s=c;take('contact '+a,o)}};
 const wait=ms=>{const end=now+ms;let guard=0;while(guard++<4000){const d=nextStep(s);if(!(d<=end)){now=end;return}now=Math.max(now,Math.ceil(d/MIN)*MIN);if(now>end){now=end;return}let o;try{o=advanceAll(s,now)}catch(e){bug('throws advance '+e.message,log.slice(-5));return}take('tick',o);
   for(const[t,l]of[[s,'main'],[s.side,'side']])if(t&&!['off','done'].includes(t.phase)&&!(t.next>0))bug(l+' stuck with no next step in '+t.phase,log.slice(-6))}};
 s.contacts=Array.from({length:1+R()*3|0},(_,i)=>({name:'C'+i,app:R()<.7,user:i+2}));
 act('begin',{time:`${String(R()*24|0).padStart(2,'0')}:${pick(['00','15','30'])}`,grace:pick([15,30,60]),...pick([{},{every:pick([4,6,8,12])},{days:[1,2,3,4,5]}, {every:4,quiet:['22:00','07:00']}])});
 for(let i=0;i<4+R()*14;i++){wait(pick([1,4,9,20,45,120,600,1500])*MIN*R());
  if(R()<.3&&anyLive(s)){contact();continue}
  const a=pick(['checkIn','checkIn','quickTest','sos','pause','resume','startTimer','endTimer','addTime','postpone','settings','method']);
  act(a,{hours:pick([4,24,72]),minutes:pick([30,60,120]),time:pick(['07:00','21:30']),grace:pick([15,30]),method:'tap'});}
 if(s.phase==='off')continue;
 // The person now goes quiet and no contact answers. Somebody must get a real alert.
 const quietAt=now,from=alerts.length,ph=s.phase+(s.quick?' quick':'')+'/'+(s.side?.phase||'-');const limit=Math.max(s.pausedUntil||0,now)+(s.days?96:49)*H;wait(limit-now);
 const real=alerts.slice(from).filter(m=>!m.quick&&['alert','sos','again','update'].includes(m.kind));
 if(!real.length)bug('goes quiet in '+ph+' and no real alert is ever sent',log.slice(-8));
 const last=real.at(-1);if(last&&limit-last.at>2*H)bug('alerts stop',log.slice(-8));
}
for (const k in bugs) console.log(bugs[k].n, k, '\n   ', bugs[k].ex.join('\n    '));
if (Object.keys(bugs).length) process.exit(1);
console.log('No problems in', N, 'histories');
