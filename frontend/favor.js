// PAL3 stores six signed values. Saves in this project store offsets from 20.
// Script changes are not limited to the 0..999 battle snapshot.
export const favorNames=["景天","雪见","龙葵","紫萱","徐长卿","花楹"];
export const candidates=[1,2,3,5];
export const favor=(state,id)=>(20+(state.favor[id]??0))|0;

export function changeFavor(state,id,delta,source) {
  if (!Number.isInteger(id) || id<0 || id>=favorNames.length || !delta) return false;
  state.favor[id]=((state.favor[id]??0)+delta)|0;
  const log=state.favorLog??=[];
  log.push({id,delta,value:favor(state,id),source});
  if (log.length>64) log.shift();
  return true;
}

export const favorSound=n=>n<0?"wa048":!n?null:n<=3?"wa008":n<=5?"wa009":"wa010";

export function extremeFavor(state,most) {
  let result=most?1:0,best=most?-10000:10000;
  for (const id of candidates) {
    const value=favor(state,id);
    if (most?value>best:value<best) { result=id;best=value; }
  }
  return result;
}

// Clamp each battle change independently. A later KO can cancel a previous
// protection bonus. Nothing is committed until the field encounter returns.
export const battleValue=value=>Math.max(0,Math.min(999,value??20));

export function commitBattleFavor(state,actor) {
  const start=favor(state,actor.role);
  const delta=battleValue(actor.favor)-battleValue(start)-(actor.favorLoss??0);
  const finish=Math.min(2147483647,Math.max(-2147483648,start+delta));
  changeFavor(state,actor.role,finish-start,"战斗结算");
}
