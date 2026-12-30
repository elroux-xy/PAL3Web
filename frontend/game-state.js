import {memberRank,nextSpell,recordUse} from "./spell-progress.js";
import {attributes as battleAttributes} from "./combat-rules.js";
import {fieldSkill,fieldItem,instantItem,recovery,taughtSpell,transferPoison} from "./field-use.js";
import {equipmentBonus} from "./equipment.js";
import {swordId} from "./magic-sword.js";

// One session per opening run. GDB role masks use portrait order, not actor IDs.
export const slots=[
  [11,"武器","weapon"],[8,"头部","hat"],[7,"衣着","cloth"],
  [9,"足部","shoes"],[10,"饰品一","adorn"],[10,"饰品二","adorn"]
];
export const storyModels=new Map([[-1,"101"],[1,"104"],[2,"105"],[3,"107"],[4,"102"],[11,"101"],[5,"109"]]);
export const categories=["全部","恢复","攻击","辅助","古董","矿石","剧情","衣着","头部","足部","饰品","武器","尸块"];
export const stats=[..."精气神武防速运水火风雷土"];
export const positions=[..."水火雷风土中"];

// PAL3 (not PAL3A), PlayerProgressManager.StartingProgress. All five
// start exactly at their level's experience threshold. The GDB has level 1
// for every actor and supplies growth inputs, equipment and proficiency tiers.
const starting=[
  {level:1,weapon:null,uses:[[301,0]]},
  {level:1,weapon:82201,uses:[[321,0]]},
  {level:14,weapon:82101,uses:[[311,45],[312,0]]},
  {level:10,weapon:82301,uses:[[316,45],[317,15],[318,0]]},
  {level:13,weapon:82001,uses:[[306,45],[307,15],[308,0]]}
];

// Test data never enters the SCE inventory. Keep the team's missing HP/MP
// large enough to exercise fixed and percentage healing separately.
export function menuTestState(data) {
  const demo=new GameState();
  demo.party=[0,1,2,3];
  demo.money=1000;
  demo.formation=new Map([[0,"风"],[1,"土"],[2,"水"],[3,"火"]]);
  for (const item of Object.values(data.items)) {
    if (item.id!==6408) demo.inventory.set(item.id,item.kind<=3?5:1);
  }
  demo.party.forEach((id,i)=>{
    const member=demo.members[id];
    member.levels=13-data.heroes[id].level;
    member.boost.splice(0,3,380,65,205);
    member.current=[185+40*i,40+i*4,72+24*i];
    member.learned.add([301,321,311,316][i]);
    for (const spell of data.skills)
      if (fieldSkill(spell,id)) member.learned.add(spell.id);
  });
  demo.members[3].conditions.add(3);
  return demo;
}

export class GameState {
  constructor() {
    this.money=0;
    this.swordPurifying=false;
    this.justiceBook=false;
    this.defeatedMonsters=new Set();
    this.collectedCorpses=new Set();
    this.stolenFrom=new Set();
    this.unreadMonsters=new Set();
    this.unreadCorpses=new Set();
    this.unreadThefts=new Set(); // Item IDs, unlike the monster IDs in stolenFrom.
    this.caveWins=0;
    this.waterMagic=false;
    this.swordFlight=null; // No SCE 138 yet. Explicit false must survive reload.
    this.worldRegions={};
    this.newRegions=[];
    this.favor={}; // Signed changes from the native starting value of 20.
    this.recipes=new Set();
    this.switches=new Set();
    this.cleared=new Set();
    this.journey=false;
    this.globals=new Map();
    this.inventory=new Map();
    this.effects=new Map();
    this.treasureUses=new Map();
    this.purified=new Set();
    this.party=[0];
    this.formation=new Map([[0,"风"]]);
    this.members=[0,1,2,3,4].map(i=>({
      equipment:slots.map(()=>null),boost:stats.map(()=>0),current:null,levels:0,conditions:new Set(),
      learned:new Set(i===0 ? [301] : [])
    }));
  }

  beginJourney(data) {
    if (this.rosterReady) return;
    const legacy=this.journey;
    this.journey=true;
    starting.forEach(({level,weapon,uses},role)=>{
      const m=this.members[role];
      // Older campaigns already owned the first two records. Never reissue a
      // removed weapon or overwrite a previously played companion on load.
      // Viewing the old album could cache a full level-one HP/qi/MP triple.
      const pristine=!m.current || this.attributes(data,role).slice(0,3).every((v,i)=>m.current[i]===v);
      const untouched=!this.party.includes(role) && pristine && !m.levels && !m.progress && !m.poison &&
        !m.learned.size && !m.spellUses?.size && !m.ranks?.size && !m.equipment.some(Boolean) &&
        !m.boost.some(Boolean) && !m.conditions.size;
      if (!legacy || role>=2 && untouched) {
        m.current=null;
        m.levels=level-data.heroes[role].level;
        m.equipment[0]=weapon;
        for (const [id,n] of uses) this.learn(data,role,id,n);
      }
      m.progress??=0;
      for (const id of m.learned) this.learn(data,role,id);
      this.learnByLevel(data,role);
    });
    this.rosterReady=true;
  }

  learn(data,role,id,count=0) {
    const m=this.members[role],s=data.skills.find(s=>s.id===id);
    if (!m || !s) return false;
    const fresh=!m.learned.has(id);
    m.learned.add(id);
    if (s.kind!==0) {
      m.ranks??=new Map();
      m.spellUses??=new Map();
      if (!m.spellUses.has(id)) m.spellUses.set(id,count);
      m.ranks.set(id,memberRank(m,s));
    }
    return fresh;
  }

  // Escape and knocked-out allies retain uses without a victory growth pass.
  // Refresh their displayed tier, leaving successor checks to settlement.
  acceptBattleSkills(data,actor) {
    const m=this.members[actor.role];
    m.ranks=new Map(actor.ranks);
    m.spellUses=new Map(actor.spellUses);
    for (const [id,rank] of actor.ranks) if (rank) this.learn(data,actor.role,id);
  }

  learnByLevel(data,role) {
    const m=this.members[role],level=data.heroes[role].level+m.levels;
    for (const s of data.skills)
      if (s.kind===0 && s.id>4100 && s.id<4600 && s.roles.includes(role) && s.level>0 && s.level<=level)
        m.learned.add(s.id);
  }

  // The five member records belong to the save, not the active party array.
  membership(role,join) {
    const m=this.members[role];
    if (!m || this.party.includes(role)===!!join) return;
    if (!join) {
      m.lastPosition=this.formation.get(role);
      this.formation.delete(role);
      this.party.splice(this.party.indexOf(role),1);
      return;
    }
    const free=[..."水火风雷土中"].find(p=>!this.party.some(id=>this.formation.get(id)===p));
    if (!free) return;
    delete m.lastPosition;
    this.party.push(role);
    this.formation.set(role,free);
  }

  partyCommand(data,op,[role,value,amount]) {
    if (op===44 || op===202) return this.membership(role,value);
    if (op===145) {
      const others=this.party.filter(id=>id!==role);
      if (!others.length || !this.members[role]) return;
      const sum=others.reduce((n,id)=>n+data.heroes[id].level+this.members[id].levels,0);
      const m=this.members[role],base=data.heroes[role].level,level=base+m.levels;
      const target=Math.max(level,Math.min(100,Math.floor(sum/others.length)+value));
      // SCE 145 sets the level directly. Keep any cumulative XP above its floor.
      const experience=data.experience[level]+(m.progress??0);
      m.levels=target-base;
      m.progress=Math.max(0,experience-data.experience[target]);
      m.current=null;
      this.learnByLevel(data,role);
      return;
    }
    const ids=op===153 || role===6?this.party:[role];
    for (const id of ids) {
      const m=this.members[id];
      if (!m) continue;
      if (op===153) {m.current=null;continue;}
      if (value<0 || value>2) continue;
      const max=this.attributes(data,id)[value],current=this.vitals(data,id);
      current[value]=op===54?max:Math.max(0,Math.min(max,op===45?current[value]+amount:amount));
    }
  }

  gainExperience(data,role,amount) {
    const member=this.members[role],base=data.heroes[role].level;
    let level=base+member.levels;
    const total=Math.min(data.experience[100],data.experience[level]+(member.progress??0)+amount);
    while (level<100 && total>=data.experience[level+1]) level++;
    member.levels=level-base;
    member.progress=total-data.experience[level];
    this.learnByLevel(data,role);
  }

  equipmentBonus(data,id) {
    return equipmentBonus(data.items[id],this);
  }

  baseAttributes(data,role) {
    const member=this.members[role];
    if (!this.journey) return data.heroes[role].stats.map((v,i)=>v+member.boost[i]);
    return battleAttributes(data,{role,level:data.heroes[role].level+member.levels,gear:[],boosts:member.boost});
  }

  attributes(data,role) {
    if (this.journey) {
      const m=this.members[role];
      return battleAttributes(data,{role,level:data.heroes[role].level+m.levels,gear:m.equipment,
        boosts:m.boost,cultivation:this});
    }
    const values=this.baseAttributes(data,role);
    for (const id of this.members[role].equipment) {
      if (id) this.equipmentBonus(data,id).forEach((delta,i)=>values[i]+=delta);
    }
    return values;
  }

  vitals(data,role) {
    const member=this.members[role];
    member.current??=this.attributes(data,role).slice(0,3);
    return member.current;
  }

  take(id) {
    const count=this.inventory.get(id);
    if (!(count>0)) return false;
    if (count===1) this.inventory.delete(id);
    else this.inventory.set(id,count-1);
    return true;
  }

  // The selected portrait confirms an all-party cast. Costs always belong
  // to the caster, even when the caster also receives a heal.
  castPlan(data,role,s,target,roll=false) {
    if (!this.party.includes(role) || !fieldSkill(s,role)) return;
    const m=this.members[role],level=data.heroes[role].level+m.levels;
    if (!m.learned.has(s.id) && !(s.kind===0 && s.level>0 && level>=s.level)) return;
    // The field menu checks the caster's qi and shen, even at zero HP.
    const [,qi,shen]=this.vitals(data,role);
    if (qi<s.qi || shen<s.shen) return;
    return recovery(this,data,s,target,role,roll);
  }

  canCast(data,role,s) {
    return s?.target===2?!!this.castPlan(data,role,s,null):this.party.some(id=>this.castPlan(data,role,s,id));
  }

  cast(data,role,spell,target,feedback) {
    const apply=this.castPlan(data,role,spell,target,true);
    if (!apply) return false;
    const targets=apply(),current=this.vitals(data,role);
    current[1]-=spell.qi;
    current[2]-=spell.shen;
    const m=this.members[role],magic=spell.kind!==0;
    const before=magic?memberRank(m,spell):0;
    recordUse(m,spell.id);
    this.learn(data,role,spell.id);
    const rank=magic?memberRank(m,spell):0;
    // PAL3's field menu checks the zero-based tier only on reaching rank 4.
    // Victory uses the displayed rank and rechecks all mastered spells.
    const next=rank>before && rank===4 && rank-1>=spell.nextRank &&
      data.heroes[role].level+m.levels>=spell.level && nextSpell(data,role,spell);
    const learned=next && this.learn(data,role,next.id)?next.name:undefined;
    feedback?.(targets,rank>before?rank:0,learned);
    return true;
  }

  // Explorer's fourth slot is shared by Zixuan and Changqing.
  alignExplorer(id) {
    if (!this.party.includes(id)) {
      const index=this.party.findIndex(n=>n===3 || n===4);
      if (index<0) return;
      const old=this.party[index];
      this.formation.set(id,this.formation.get(old));
      this.formation.delete(old);
      this.party[index]=id;
    }
    this.setLeader(id);
  }

  setLeader(id) {
    const i=this.party.indexOf(id);
    if (i>0) {
      transferPoison(this.members[this.party[0]],this.members[id]);
      [this.party[0],this.party[i]]=[id,this.party[0]];
    }
  }

  canEquip(data,role,slot,id) {
    const item=data.items[id];
    return this.party.includes(role) && this.inventory.get(id)>0 && item?.kind===slots[slot]?.[0]
      && item.roles.includes(role) && this.members[role].equipment[slot]!==id;
  }

  // Return an executable effect only if the selected target would benefit.
  // The UI queries this same plan for availability, then rechecks at use time.
  plan(data,item,role,maze=false) {
    if (!fieldItem(item,maze) || !(this.inventory.get(item.id)>0)) return;
    if (item.kind===1) return recovery(this,data,item,role);
    if (instantItem(item.id) && role==null) {
      return ()=>{
        this.effects.set(item.id,60000);
        for (const id of this.effects.keys()) this.effects.set(id,60000);
        return this.party;
      };
    }
    if (item.target!==1 || !this.party.includes(role)) return;
    const member=this.members[role],skill=taughtSpell(item);
    if (skill) {
      if (member.learned.has(skill) || !data.skills.find(s=>s.id===skill)?.roles.includes(role)) return;
      return ()=>{this.learn(data,role,skill);return [role];};
    }
    if (item.special===15 && data.heroes[role].level+member.levels<99) return ()=>{
      this.vitals(data,role);
      member.levels++;
      member.progress=0;
      this.learnByLevel(data,role);
      return [role];
    };
    const boosts=item.bonus.map((v,i)=>item.modes[i]===3 && v>0?Math.max(0,Math.min(9999-member.boost[i],v)):0);
    if (!boosts.some(Boolean)) return;
    return ()=>{
      this.vitals(data,role);
      boosts.forEach((v,i)=>member.boost[i]+=v);
      return [role];
    };
  }

  canUse(data,item,maze=false) {
    return item?.target===2?!!this.plan(data,item,null,maze):this.party.some(role=>this.plan(data,item,role,maze));
  }

  use(data,item,role,maze=false,feedback) {
    const apply=this.plan(data,item,role,maze);
    if (!apply || !this.take(item.id)) return false;
    const targets=apply();
    feedback?.(targets);
    return true;
  }

  canUnequip(role,slot) {
    return Number.isInteger(slot) && slot>0 && slot<slots.length && this.party.includes(role)
      && !!this.members[role].equipment[slot];
  }

  equip(data,role,slot,id) {
    if (id===null ? !this.canUnequip(role,slot) : !this.canEquip(data,role,slot,id)) return false;
    return this.#swapGear(data,role,slot,id);
  }

  #swapGear(data,role,slot,id) {
    const old=this.members[role].equipment[slot];
    if (id===old || (id!==null && !this.take(id))) return false;
    if (old) this.inventory.set(old,(this.inventory.get(old)||0)+1);
    this.#setGear(data,role,slot,id);
    return true;
  }

  #setGear(data,role,slot,id) {
    const current=this.vitals(data,role);
    this.members[role].equipment[slot]=id;
    const max=this.attributes(data,role);
    current.forEach((v,i)=>current[i]=Math.min(max[i],v));
  }

  // PAL3 script awards can also grant equipment and the field version of 土灵珠.
  scriptCompanions(id) {
    const companions={6119:[8146],6120:[8147],6122:[8149],6123:[8150,6427],6124:[8151],6125:[8152]};
    for (const key of companions[id]??[]) this.inventory.set(key,(this.inventory.get(key)??0)+1);
  }

  // Script inventory changes can affect equipment even while the owner is absent.
  scriptEquipment(data,op,id) {
    const item=data.items[id];
    if (op===46 && item?.kind===11 && item.roles.includes(0)) {
      const weapon=this.members[0].equipment[0];
      if (weapon===swordId || (weapon===6602 && id!==swordId)) return;
      this.#swapGear(data,0,0,id);
    }
    if (op===47 && item?.kind>=7 && item.kind<=11) {
      let removed=0;
      this.members.forEach((m,role)=>m.equipment.forEach((worn,slot)=>{
        if (worn!==id) return;
        this.#setGear(data,role,slot,null);
        removed++;
      }));
      return removed;
    }
  }

  move(role,element) {
    if (!this.party.includes(role) || !positions.includes(element)) return;
    const old=this.formation.get(role);
    const other=this.party.find(i=>this.formation.get(i)===element);
    if (other!==undefined) this.formation.set(other,old);
    this.formation.set(role,element);
  }
}
