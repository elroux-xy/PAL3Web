import {ScriptMachine} from "./sce.js";
import {tilePoint} from "./exploration.js";
import {ground} from "./navigation.js";

// Only test the guards of the room entry script. Preserve offsets for jumps
// without executing cutscenes, script calls, inventory changes or mechanisms.
const allowed=new Set([2,3,4,5,6,7,8,9,10,11,12,18,19,21,22,23,24,28,29,42,78,85,126,137,203,209,210]);
function eventKey(op,x,y) {
  if (op===126) return "机关 "+x.toLowerCase()+":"+y;
  if (op===137) return "在队 "+["景天","雪见","龙葵","紫萱","长卿"][x];
  if (op===78) return "持有 "+x;
}

export function conditions(init) {
  const values=new Map();
  function add(key,...choices) {
    if (!values.has(key)) values.set(key,new Set([0]));
    for (const n of choices) values.get(key).add(n);
  }
  for (const [,op,[x,y,z]] of init?.program.ops??[]) {
    if ((op>=6 && op<=11 || op===19) && x>=32768) {
      add(x,y);
      if ([6,8,9,11].includes(op)) add(x,y+1);
      if (op===19) add(x,z+1);
    }
    const key=eventKey(op,x,y);
    if (key) add(key,1);
  }
  return values;
}

export async function previewNpcs(data,layers,city,party,stage,overrides=new Map(),mechanisms=[]) {
  const {program,reserve,talks}=data.npcInit;
  const globals=new Map(party.globals),inventory=new Map(party.inventory),switches=new Set([...party.switches,...mechanisms]);
  const team=new Set(party.party);
  const scope=city.toLowerCase();
  const progress=stage??party.flightPreview??globals.get(32768);
  // No invented story progress for a fresh free-roam session.
  if (progress==null && !overrides.size && !program.ops.some(([,op,[x,y]])=>
      x>=32773 && x<=32812 && globals.has(x) ||
      op===126 && switches.has(scope+"_"+x.toLowerCase()+":"+y))) return data.instances;
  globals.set(32768,progress??0);
  for (const [key,value] of overrides) if (typeof key==="number") globals.set(key,value);
  const ops=program.ops.map(([offset,op,args])=>{
    const [x,y]=args;
    if (op===126 || op===137 || op===78) {
      const key=eventKey(op,x,y);
      if (overrides.has(key)) {
        const on=overrides.get(key);
        if (op===126) {
          const id=scope+"_"+x.toLowerCase()+":"+y;
          if (on) switches.add(id);else switches.delete(id);
        }
        if (op===137) {if (on) team.add(x);else team.delete(x);}
        if (op===78) inventory.set(x,on);
      }
    }
    return allowed.has(op)?[offset,op,args]:[offset,2,[1]];
  });
  const actors=new Map([...data.instances,...reserve].filter(n=>n.npc)
    .map(n=>[n.actorId,{...n,pos:[...n.pos]}]));
  const vm=new ScriptMachine({1:{...program,ops}},(op,[x,y,z])=>{
    if (op===85) {
      const sound=data.ambientSounds?.find(s=>s.id===x);
      if (sound) sound.active=!!y;
      return;
    }
    if (op===42) {
      const a=actors.get(2);
      if (a?.red) {a.role=x?"106":"105";a.key=x?a.red:a.blue;}
      return;
    }
    const a=actors.get(x);
    if (!a) return;
    if (op===203 && layers[y]) a.level=y;
    if (op===21 && layers[a.level]) {
      const layer=layers[a.level],p=tilePoint(layer,[y,z]);
      p.y=ground(layer,p.x,p.z)??a.pos[1];
      a.pos=p.toArray();
    }
    if (op===23 || op===210) a.yaw=y*45;
    if (op===24) a.yaw+=y;
    if (op===209 && actors.has(y)) {
      const [u,,v]=actors.get(y).pos;
      a.yaw=Math.atan2(u-a.pos[0],v-a.pos[2])*180/Math.PI;
    }
    if (op===28) a.dormant=!y;
    if (op===29) a.talk=talks[y];
    if (op===22 && a.poses?.[y.toLowerCase()]) {
      a.key=a.poses[y.toLowerCase()];
      a.previewPose={action:y.toLowerCase(),loopCount:z};
    }
  },Math.random,{globals,inventory,switches,party:[...team]});
  vm.scope=scope;
  await vm.run(1);
  return [...data.instances.filter(o=>!o.npc),...[...actors.values()].filter(a=>!a.dormant)];
}

export function eventControls(panel,init,overrides,change) {
  const rows=[];
  for (const [key,choices] of conditions(init)) {
    if (key===32768) continue;
    const label=document.createElement("label"),select=document.createElement("select");
    label.append(typeof key==="number"?"事件 "+key:key,select);
    select.add(new Option("自动",""));
    for (const n of [...choices].sort((a,b)=>a-b))
      select.add(new Option(typeof key==="number"?String(n):n?"是":"否",n));
    select.value=overrides.get(key)??"";
    select.onchange=()=>change(key,select.value);
    rows.push(label);
  }
  panel.replaceChildren(...rows);
}
