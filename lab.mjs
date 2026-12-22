import {limits, replayDozens, shadowDecision, wheelOrder} from './motor106.mjs';

export const VERSION = 'E V1.0.8 LAB';
export const DEFAULT_THRESHOLD = 10;

export function validateThreshold(value) {
  if (!Number.isInteger(value) || value < 0 || value > 10) throw new Error('Umbral D6: ingresa un entero de 0 a 10.');
  return value;
}
export const D6_OFFSETS = Object.freeze([11,12,13,14,15,16]);
const D6_OFFSETS_EU = Object.freeze([4,5,6,7,8,9]);
export const D6_SCALE = Object.freeze([1,1,1,1,2,2,2,3,3,4,5,6,7,8,10,12,14,17,21,25,30,36,43,52]);
export const INITIAL_BANK = 500;

export function d6OffsetsForWheel(mode) {
  return mode==='EU' ? D6_OFFSETS_EU : D6_OFFSETS;
}

export function d6Proposal(previous, mode, step) {
  if (previous === undefined) return null;
  const wheel = wheelOrder[mode];
  const index = wheel.indexOf(previous);
  const unit = D6_SCALE[step-1];
  if (index < 0 || !unit) throw new Error('Referencia o paso D6 inválido');
  return {
    family:'D6', id:'D6', k:6, step, unit, exposure:6*unit,
    nums:d6OffsetsForWheel(mode).map(offset => wheel[(index+offset)%wheel.length]),
  };
}

export function stakesFor(dozen, d6) {
  const stakes = Object.create(null);
  for (const [family, bet] of [['dozen',dozen],['d6',d6]]) {
    if (!bet) continue;
    for (const pocket of bet.nums) {
      const entry = stakes[pocket] ??= {dozen:0,d6:0,total:0};
      entry[family] += bet.unit;
      entry.total += bet.unit;
    }
  }
  return stakes;
}

function ledger() {
  return {net:0, exposure:0, bets:0, hits:0, exhaustions:0,
    peak:0, minimum:0, maxDrawdown:0, capitalRequired:0};
}
function update(a, cost, delta, hit, exhausted) {
  a.capitalRequired = Math.max(a.capitalRequired,cost-a.net);
  a.net += delta;
  a.exposure += cost;
  a.bets += Number(cost>0);
  a.hits += Number(hit);
  a.exhaustions += Number(exhausted);
  a.peak = Math.max(a.peak,a.net);
  a.minimum = Math.min(a.minimum,a.net);
  a.maxDrawdown = Math.max(a.maxDrawdown,a.peak-a.net);
}

export function prepareLab(hist, mode, neuralActive=false) {
  const base = replayDozens(hist,mode,limits,neuralActive ? shadowDecision : undefined);
  const neighbors = new Map(wheelOrder[mode].map(n=>[n,d6Proposal(n,mode,1).nums]));
  return {hist,base,neighbors};
}

export function settleLab({hist,base,neighbors}, {threshold=DEFAULT_THRESHOLD,capital=null,audit=true}={}) {
  validateThreshold(threshold);
  if(capital!==null&&(!Number.isSafeInteger(capital)||capital<0))throw new Error('Caja inválida');
  const summaries = {dozen:ledger(),d6:ledger(),combined:ledger(),simultaneous:0,
    maxD6Step:0,idle:0,idleBeforeD6:0,shadowHits:0,suspended:0,enabled:0,observing:0};
  const rows = [];
  let step=1, streak=0, losses=0, inSeries=false;
  let stoppedAt=null, lastDozenUnfinished=false;
  function project(dozen,reference) {
    const nums=neighbors.get(reference);
    const status=inSeries ? (dozen?'suspendido':'activo') :
      nums&&streak>=threshold ? (dozen?'habilitado':'activo') : 'observando';
    const unit=D6_SCALE[step-1];
    const candidate=nums?{family:'D6',id:'D6',k:6,step,unit,exposure:6*unit,nums}:null;
    return {status, candidate, d6:status==='activo'?candidate:null};
  }
  for(const row of base.rows){
    const dozen=row.bets[0]??null;
    const {status,candidate,d6}=project(dozen,hist[row.spin-2]);
    const exposure=(dozen?.exposure??0)+(d6?.exposure??0);
    const available=capital===null?null:capital+summaries.combined.net;
    if(stoppedAt===null&&available!==null&&exposure>available){
      stoppedAt={spin:row.spin,available,exposure,shortfall:exposure-available};
    }
    const executed=stoppedAt===null;
    const theory=candidate?candidate.nums.includes(row.actual):null;
    const hitDozen=executed&&!!dozen&&row.delta>0;
    const hitD6=executed&&!!d6&&theory===true;
    const exhaustedDozen=executed&&row.closed.some(item=>item.outcome==='Venció');
    const exhaustedD6=executed&&!!d6&&!hitD6&&step===D6_SCALE.length;
    const deltaDozen=executed?row.delta:0;
    const deltaD6=executed&&d6?(hitD6?30*d6.unit:-d6.exposure):0;
    const before=audit?{threshold,streak,status,step,losses,inSeries}:null;
    if(executed){
      update(summaries.dozen,dozen?.exposure??0,deltaDozen,hitDozen,exhaustedDozen);
      update(summaries.d6,d6?.exposure??0,deltaD6,hitD6,exhaustedD6);
      update(summaries.combined,exposure,deltaDozen+deltaD6,hitDozen||hitD6,
        Number(exhaustedDozen)+Number(exhaustedD6));
      summaries.idle+=Number(exposure===0);
      summaries.idleBeforeD6+=Number(!dozen);
      summaries.suspended+=Number(status==='suspendido');
      summaries.enabled+=Number(status==='habilitado');
      summaries.observing+=Number(status==='observando');
      summaries.shadowHits+=Number(!d6&&theory===true);
      lastDozenUnfinished=!!dozen&&!hitDozen&&!exhaustedDozen;
      if(d6){
        summaries.maxD6Step=Math.max(summaries.maxD6Step,step);
        if(hitD6||exhaustedD6){step=1;streak=0;losses=0;inSeries=false;}
        else{step++;losses+=d6.exposure;inSeries=true;}
      }else if(!inSeries&&candidate){
        streak=theory?0:streak+1;
      }
    }
    if(audit)rows.push({spin:row.spin,actual:row.actual,proposals:{dozen,d6},stakes:stakesFor(dozen,d6),
      d6Observation:{...before,candidate,theoreticalHit:theory,
        after:{streak,step,losses,inSeries}},family:dozen?'docena':d6?'D6':null,
      exposure:{dozen:dozen?.exposure??0,d6:d6?.exposure??0,total:exposure,executed:executed?exposure:0},
      executed,reason:executed?null:'caja_insuficiente_experimento_detenido',
      hits:{dozen:hitDozen,d6:hitD6,both:false},exhausted:{dozen:exhaustedDozen,d6:exhaustedD6},
      delta:{dozen:deltaDozen,d6:deltaD6,combined:deltaDozen+deltaD6},
      balances:{dozen:summaries.dozen.net,d6:summaries.d6.net,combined:summaries.combined.net},
      photo:row.photo??null});
  }
  const dozen=base.bets[0]??null;
  const {status,candidate,d6}=project(dozen,hist.at(-1));
  const pending={spin:hist.length+1,proposals:{dozen,d6},stakes:audit?stakesFor(dozen,d6):null,
    family:dozen?'docena':d6?'D6':null,d6State:{threshold,status,candidate,streak,step,losses,inSeries},
    series:{dozen:stoppedAt?lastDozenUnfinished:Boolean(dozen&&dozen.step>1),d6:inSeries}};
  return {base,rows,summaries,pending,stoppedAt};
}

export function replayLab(hist,mode,{neuralActive=false,...options}={}) {
  return settleLab(prepareLab(hist,mode,neuralActive),options);
}
