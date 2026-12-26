import {physicalPower,receiveHit} from "./combat-rules.js";
import {has,warp,stateNames} from "./combat-status.js";

const role=id=>[101,104,106,107,102].indexOf(id===105?106:id);
const places=pos=>pos===7?[2,3,4]:pos===8?[1,2,5]:pos?[pos]:[1,2,3,4,5,6];
export const triggerName=(game,c)=>game.skills.find(s=>s.id===c.trigger)?.name??"普通攻击";
export function requirements(game,c) {
  return c.actors.map((id,i)=>{
    const slots=places(c.positions[i]),state=c.required[i-1];
    return game.heroes[role(id)].name+" · "+(slots.length===6?"任意":slots.map(n=>"水火风雷土中"[n-1]).join("/"))+
      "位 · "+["","枪","剑","杖","刀","弓","刺","镰刀"][c.weapons[i]]+(state>=0?" · "+stateNames[state]:"");
  });
}

// Use the same constraint sets as the actual trigger. Presets only edit
// the lineup. The command must still pass all checks when it is submitted.
export function preset(c,member) {
  const used=new Set();
  return c.actors.map((id,i)=>{
    const element=places(c.positions[i]).find(n=>!used.has(n));
    used.add(element);
    const m=member(role(id),element);
    m.gear[0]=[0,82007,m.role===0?6603:82001,82301,82308,82101,82201,82113][c.weapons[i]];
    if (i && c.required[i-1]>=0) m.initial.add(c.required[i-1]===26?i-1:c.required[i-1]);
    return m;
  });
}

export function comboCommand(game,actors,source,cmd) {
  if (!source.ally || !source.hp || !["attack","cast","skill"].includes(cmd.kind)) return;
  const trigger=cmd.kind==="attack"?0:cmd.spell.id;
  for (const combo of game.combos) {
    if (combo.trigger!==trigger || role(combo.actors[0])!==source.role) continue;
    const members=combo.actors.map(id=>actors.find(a=>a.ally && a.role===role(id)));
    if (!members.every((a,i)=>a && !a.escaped && places(combo.positions[i]).includes(a.element) &&
      a.weaponType===combo.weapons[i] && (!i || combo.required[i-1]<0 || has(a,combo.required[i-1])))) continue;
    const own=combo.range===1,single=combo.range===2;
    let targets=actors.filter(a=>a.ally===own && !a.escaped && a.hp);
    if (single) {
      const target=cmd.targets[0];
      // A friendly trigger (灵血咒) redirects to the first boss or highest HP enemy.
      targets.sort((a,b)=>a.slot-b.slot);
      const chosen=targets.includes(target)?target:targets.find(a=>a.model.startsWith("b"))??
        targets.sort((a,b)=>b.hp-a.hp)[0];
      targets=chosen?[chosen]:[];
    }
    if (targets.length) return {kind:"combo",spell:combo,own,members,targets,range:single?"single":"all"};
  }
}

// All ten PAL3 combinations have a single nonzero resource field (HP).
// Its sign selects healing/damage. Each participant and the sum roll separately.
export function comboHit(cmd,target,random=Math.random) {
  if (!target.hp || has(target,21) || has(target,22)) return {amount:0};
  const sum=cmd.members.reduce((n,a)=>n+physicalPower(a,target,"single",random),0);
  const amount=Math.abs(warp(2*sum,.1,random));
  if (cmd.spell.values[0]>0) {
    const heal=Math.min(target.stats[0]-target.hp,amount);
    target.hp+=heal;
    return {amount:0,heal,sounds:heal?["wd001"]:[]};
  }
  return receiveHit(target,{amount:Math.min(target.hp*(target.guard?2:1),amount)},cmd);
}
