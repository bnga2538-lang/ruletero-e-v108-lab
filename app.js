import {color, pockets, limits, replayDozens, shadowDecision, wheelOrder} from './motor106.mjs';
import {VERSION, INITIAL_BANK, d6OffsetsForWheel, D6_SCALE, DEFAULT_THRESHOLD, validateThreshold, replayLab} from './lab.mjs?revision=serie-e-108-lab-d6eu01';
const cls = color;
const $=id=>document.getElementById(id);
const KEY='ruletero-e-v108-lab-session';
const ARCHIVE_KEY=KEY+'-archive';
const RULES=10801;
const PREF_KEY=KEY+'-threshold';
let preference=DEFAULT_THRESHOLD;
let session=null,result=null;
const text=(id,v)=>$(id).textContent=v;
const node=(tag,value,cl)=>{
  const e=document.createElement(tag);
  e.textContent=value;
  if(cl)e.className=cl;
  return e;
};
const put=(id,items)=>$(id).replaceChildren(...items);
const stamp=()=>new Date().toISOString();
const validStamp=s=>typeof s==='string'&&!Number.isNaN(Date.parse(s));
function save(){
  try{localStorage.setItem(KEY,JSON.stringify(session));$('status').hidden=true;}
  catch{ $('status').hidden=false;text('status','Error de guardado. Exporta un respaldo.');}
}
function validate(raw){
  if(!raw||!Object.hasOwn(wheelOrder,raw.mode)||typeof raw.machine!=='string'||!raw.machine.trim()||
    !Array.isArray(raw.hist)||raw.hist.some(n=>!pockets(raw.mode).includes(n)))throw Error('Respaldo inválido');
  const own=raw.rules===RULES;
  if(own && Array.isArray(raw.wheelOrder) && raw.wheelOrder.join(',')!==wheelOrder[raw.mode].join(','))
    throw Error('El orden de rueda del respaldo no corresponde a esta revisión');
  const hasLabTimes=own||raw.rules===10702;
  const times=hasLabTimes&&Array.isArray(raw.spinTimes)?raw.spinTimes:[];
  const threshold=validateThreshold(own?raw.threshold:preference);
  return {
    mode:raw.mode,machine:raw.machine.trim(),hist:[...raw.hist],settings:limits,rules:RULES,version:VERSION,threshold,
    shadow:raw.shadow===true,neuralActive:raw.neuralActive===true,
    id:typeof raw.id==='string'?raw.id:(crypto.randomUUID?.() ?? String(Date.now())),
    startedAt:validStamp(raw.startedAt)?raw.startedAt:null,
    spinTimes:raw.hist.map((_,i)=>validStamp(times[i])?times[i]:null),
    corrections:hasLabTimes&&Array.isArray(raw.corrections)?raw.corrections:[],
    source:own?raw.source??'captura_lab':(raw.version??'registro_importado'),
  };
}
function init(){
  $('setup').hidden=!!session;$('work').hidden=!session;
  $('d6Threshold').disabled=!!session;
  $('saveThreshold').disabled=!!session;
  if(!session){$('neuralActive').checked=false;$('d6Threshold').value=String(preference);return;}
  $('d6Threshold').value=String(session.threshold);
  const numbers=pockets(session.mode);
  const keys=[];
  for(const n of numbers){
    const button=node('button',n,cls(n));
    if(n==='0'&&session.mode==='EU')button.style.gridColumn='span 3';
    if(n==='00')button.style.gridColumn='span 2';
    button.dataset.number=n;
    button.onclick=()=>{
      session.hist.push(n);session.spinTimes.push(stamp());render();
    };
    keys.push(button);
  }
  put('keys',keys);render();
}
function render(){
  result=replayLab(session.hist,session.mode,{neuralActive:session.neuralActive,threshold:session.threshold});
  const {base,summaries:s,rows,pending}=result;
  const {dozen,d6}=pending.proposals;
  const d=pending.d6State;
  $('activePolicy').hidden=!session.neuralActive;
  $('shadowMode').checked=session.shadow;
  $('shadowStats').hidden=!session.shadow;
  if(session.shadow){
    const shadow=replayDozens(session.hist,session.mode,limits,session.neuralActive?undefined:shadowDecision);
    text('shadowStats',(session.neuralActive?'Docena regla 7/10':'Docena con red en sombra')+' · Neto '+shadow.net);
  }
  renderHistory();renderChips();
  $('undo').disabled=!session.hist.length;
  const next=(dozen?.exposure??0)+(d6?.exposure??0);
  const change=base.photo?(' · Foto '+base.photo.hits+'/10 · '+(base.photo.applied===false?'Mantiene '+base.photo.previous:base.photo.selected)):'';
  text('pendingList',next?'Próximo giro · Total: '+next+' fichas'+change:'Próximo giro · Pasar');
  text('activeSteps',[
    dozen?'Docena: paso '+dozen.step+'/11 · '+dozen.exposure+' fichas':'Docena: sin propuesta',
    d6?'D6: paso '+d6.step+'/24 · '+d6.exposure+' fichas':'D6: paso pendiente '+d.step+'/24'
  ].join('  |  '));
  const state=!d.candidate?'observando · espera el primer resultado':d.status;
  text('d6State','D6 '+state+' · Umbral '+d.threshold+' · Ausencia '+d.streak+
    (d.inSeries?' · Pérdidas de la serie '+d.losses:''));
  text('activeFamily','Familia activa: '+(pending.family??'ninguna'));
  const metrics=[['Caja simulada',INITIAL_BANK+s.combined.net],['Neto',s.combined.net],['Giros',rows.length],['Exposición',next]];
  put('ledger',metrics.map(([label,value])=>{
    const item=node('div','');item.append(node('b',value),node('small',label));return item;
  }));
  text('familyBalances','Neto docena '+s.dozen.net+' · Neto D6 '+s.d6.net);
  text('engines',session.machine+' · '+session.mode+' · Exposición ejecutada '+s.combined.exposure+
    ' · Capital mínimo '+s.combined.capitalRequired+' · Retroceso '+s.combined.maxDrawdown+
    ' · Dobles aciertos '+s.simultaneousHits+' · Agotes docena/D6 '+s.dozen.exhaustions+'/'+s.d6.exhaustions);
  const last=rows.at(-1);
  text('ops',last?[
    'Giro '+last.spin+' · salió '+last.actual,
    'Δ docena '+last.delta.dozen+' · Δ D6 '+last.delta.d6+' · Δ total '+last.delta.combined,
    last.hits.both?'Acierto simultáneo':'',
    last.exhausted.dozen?'Docena agotada':'',last.exhausted.d6?'D6 agotada':'',
  ].filter(Boolean).join(' · '):'');
  save();
}
function renderHistory() {
  const history = $('history');
  const chips = session.hist.slice().reverse().map((number, index) => {
    const chip = node('span', number, cls(number));
    if (index === 0) chip.classList.add('latest');
    return chip;
  });
  put('history', chips);
  history.scrollLeft = 0;
}


function renderChips(){
  if(!session||!result)return;
  const board=$('tableboard').getBoundingClientRect();
  if(!board.width)return;
  const keys=new Map([...$('keys').children].map(key=>[key.dataset.number,key]));
  put('overlay',Object.entries(result.pending.stakes).map(([number,stake])=>{
    const rect=keys.get(number).getBoundingClientRect();
    const chip=node('span',String(stake.total),'simchip');
    chip.dataset.pocket=number;
    chip.style.left=(rect.right-board.left-16)+'px';
    chip.style.top=(rect.top+rect.height/2-board.top)+'px';
    chip.title='Pleno '+number+' · Docena '+stake.dozen+' · D6 '+stake.d6;
    return chip;
  }));
}
window.addEventListener('resize',renderChips);
if(typeof ResizeObserver!=='undefined')new ResizeObserver(renderChips).observe($('tableboard'));
$('shadowMode').onchange=()=>{session.shadow=$('shadowMode').checked;render();};
$('start').onclick=()=>{
  try{
    session=validate({mode:$('mode').value,machine:$('machine').value,hist:[],rules:RULES,
      startedAt:stamp(),threshold:preference,neuralActive:$('neuralActive').checked});
    init();
  }catch(error){alert(error.message);}
};
$('undo').onclick=()=>{
  if(!session.hist.length)return;
  session.corrections.push({spin:session.hist.length,removed:session.hist.pop(),
    recordedAt:session.spinTimes.pop(),correctedAt:stamp()});
  render();
};
$('reset').onclick=()=>{
  if(!confirm('¿Nueva sesión? La actual quedará en Respaldos automáticos.'))return;
  try{archive(session);localStorage.setItem(KEY,'null');session=null;init();}
  catch(error){alert(error.message);}
};
function download(name,data,mime){
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type:mime}));
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportSession(saved){
  const computed=replayLab(saved.hist,saved.mode,{neuralActive:saved.neuralActive,threshold:saved.threshold});
  return {...saved,exportedAt:stamp(),wheelOrder:[...wheelOrder[saved.mode]],
    parameters:{threshold:11,d6Threshold:saved.threshold,d6Offsets:d6OffsetsForWheel(saved.mode),d6Scale:D6_SCALE,mode:'sin_limite',displayBank:INITIAL_BANK},
    rows:computed.rows.map(row=>({...row,recordedAt:saved.spinTimes[row.spin-1]??null})),
    summaries:computed.summaries,pending:computed.pending};
}
const csv=rows=>rows.map(row=>row.map(value=>'"'+String(value??'').replaceAll('"','""')+'"').join(',')).join('\n');
const name='RULETERO_E_V108_LAB_';
function exportJSON(saved){
  download(name+saved.id+'.json',JSON.stringify(exportSession(saved),null,2),'application/json');
}
$('json').onclick=()=>exportJSON(session);
$('csv').onclick=()=>download(name+'numeros.csv',csv([['giro','numero'],...session.hist.map((n,i)=>[i+1,n])]),'text/csv');
$('tech').onclick=()=>download(name+'tecnico.csv',csv([
  ['giro','hora_utc','resultado','docena','paso_docena','D6','paso_D6','estado_D6','ausencia_D6','acierto_teorico_D6','fichas_por_numero','delta_docena','delta_D6','neto_combinado'],
  ...result.rows.map(r=>[r.spin,session.spinTimes[r.spin-1],r.actual,
    r.proposals.dozen?.nums.join(' '),r.proposals.dozen?.step,r.proposals.d6?.nums.join(' '),r.proposals.d6?.step,
    r.d6Observation.status,r.d6Observation.streak,r.d6Observation.theoreticalHit,
    JSON.stringify(r.stakes),r.delta.dozen,r.delta.d6,r.balances.combined]),
]),'text/csv');
$('import').onclick=()=>$('file').click();
$('file').onchange=async()=>{
  try{
    const file=$('file').files[0];if(!file)return;
    const raw=await file.text();
    let next;
    if(file.name.toLowerCase().endsWith('.json'))next=validate(JSON.parse(raw));
    else{
      const lines=raw.trim().split(/\r?\n/);
      if(lines[0].replaceAll('"','')!=='giro,numero')throw Error('CSV no reconocido');
      const hist=lines.slice(1).map((line,i)=>{
        const [spin,number]=line.replaceAll('"','').split(',');
        if(Number(spin)!==i+1)throw Error('Cronología inválida');
        return number;
      });
      next=validate({mode:session.mode,machine:session.machine,hist,rules:RULES,source:'CSV importado',neuralActive:session.neuralActive,threshold:session.threshold});
    }
    if(confirm('¿Recalcular este historial en V1.0.8 LAB? La sesión actual quedará archivada.')){
      archive(session);session=next;init();
    }
  }catch(error){alert(error.message);}
  finally{$('file').value='';}
};
const readArchives=()=>JSON.parse(localStorage.getItem(ARCHIVE_KEY)??'[]');
function archive(current){
  if(!current?.hist.length)return;
  const entries=readArchives().filter(item=>item.session.id!==current.id);
  entries.unshift({savedAt:stamp(),session:current});
  localStorage.setItem(ARCHIVE_KEY,JSON.stringify(entries));
  renderArchives();
}
function renderArchives(){
  try{
    const entries=readArchives();
    text('archiveStatus',entries.length?'':'Todavía no hay sesiones archivadas.');
    put('archives',entries.map(({session:saved,savedAt})=>{
      const row=node('section',saved.machine+' · '+saved.hist.length+' giros · '+new Date(savedAt).toLocaleString('es-CL'));
      const button=node('button','Descargar JSON');button.onclick=()=>exportJSON(saved);
      row.append(document.createElement('br'),button);return row;
    }));
  }catch(error){text('archiveStatus',error.message);}
}
$('thresholdForm').onsubmit=event=>{
  event.preventDefault();
  if(session)return;
  try{
    const input=$('d6Threshold').value.trim();
    if(!/^\d+$/.test(input))throw Error('Umbral D6: ingresa un entero de 0 a 10.');
    const value=validateThreshold(Number(input));
    localStorage.setItem(PREF_KEY,String(value));preference=value;
    text('settingsStatus','Umbral guardado para la siguiente permanencia.');
  }catch(error){text('settingsStatus',error.message);}
};
renderArchives();
try{
  const value=localStorage.getItem(PREF_KEY);
  if(value!==null)preference=validateThreshold(Number(value));
}catch{preference=DEFAULT_THRESHOLD;}
try{
  const saved=JSON.parse(localStorage.getItem(KEY)??'null');
  if(saved)session=validate(saved);
}catch(error){
  text('settingsStatus','Error al recuperar: '+error.message);
  $('start').disabled=true;
}
init();
if('serviceWorker'in navigator&&(location.protocol==='https:'||location.hostname==='localhost')){
  navigator.serviceWorker.register('./sw.js').catch(console.warn);
}
