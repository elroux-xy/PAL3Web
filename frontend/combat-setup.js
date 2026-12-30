import {fullscreenButton} from "./fullscreen.js";
import {assetURL} from "./resources.js";
import {modelSelector} from "./model-quality.js";
import {trainedRank} from "./spell-progress.js";
import {startingRank} from "./combat-rewards.js";
import {lootHint} from "./combat-techniques.js";
import {swordEditor} from "./combat-sword.js";
import {stateNames,toggleInitial} from "./combat-status.js";
import {preset,requirements,triggerName} from "./combat-combo.js";
import {slots} from "./game-state.js";
import {attributes,elements,magics} from "./combat-rules.js";

const html=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const option=(value,text,current,disabled=false)=>
  `<option value="${value}"${current===value?" selected":""}${disabled?" disabled":""}>${html(text)}</option>`;
const number=(label,key,value,min=1,max=100)=>
  `<input aria-label="${label}" type="number" data-key="${key}" required min="${min}" max="${max}" value="${value}">`;
const select=(label,key,options,disabled=false)=>
  `<select aria-label="${label}" data-key="${key}"${disabled?" disabled":""}>${options}</select>`;

export function configure(form,game,catalog,tracks,start) {
  const {heroes,items}=game;
  const monsters=game.monsters.filter(m=>m.stats[0]>0 && catalog.actions[m.model.toLowerCase()]?.z1);
  const cultivation={purified:new Set(),sword:{sync:10},energy:0};
  const member=(role,element)=>({role,element,cultivation:role===0?cultivation:null,level:25,progress:0,
    ranks:new Map(magics(game,role).map(s=>[s.id,startingRank(s.id)])),practice:new Map(),initial:new Set(),gear:[[6603,82201,82101,82301,82007][role],0,0,0,0,0]});
  const party=[member(0,3),member(1,5),member(2,4),member(3,1)];
  const moves=Array(6).fill(0);
  const foes=[7306,7361,0,0,0,0];
  const events=[
    {type:"level",label:"角色升级",role:0,value:26,on:true},
    {type:"improve",label:"法术升级",role:1,spellId:321,value:2,on:true},
    {type:"learn",label:"习得法术",role:2,spellId:311,on:true}
  ];
  const settings={arena:"z22",music:tracks.find(t=>t.title==="仗剑")?.id??-1,encounter:"normal",enemyPolicy:"native"};
  const portrait=model=>catalog.icons[model]?`<i><img alt="" src="${assetURL("texture/"+catalog.pack+"/"+catalog.icons[model])}"></i>`:"<i></i>";
  const members=()=>party.filter(Boolean);
  const gearList=Object.values(items).filter(i=>i.kind>=7 && i.kind<=11);
  function equip(m,i,j) {
    const [kind,label]=slots[j];
    return select(heroes[m.role].name+label,"gear-"+i+"-"+j,option(0,"不装备",m.gear[j])+
      gearList.filter(it=>it.kind===kind && it.roles.includes(m.role)).map(it=>option(it.id,it.name,m.gear[j])).join(""));
  }
  function progressLimit(level) {
    return level===100?0:catalog.experience[level+1]-catalog.experience[level]-1;
  }
  function training(m,i,s) {
    const rank=m.ranks.get(s.id),lo=s.thresholds[rank-1]??0,hi=rank===4?255:s.thresholds[rank]-1;
    const range=rank?lo+"～"+hi+" 次":"未学";
    return `<div title="${range}">
      <span>${s.name}</span>${select(s.name+"等级","rank-"+i+"-"+s.id,
      [0,1,2,3,4].map(n=>option(n,["未学","一级","二级","三级","四级"][n],rank)).join(""))}
      <input type="number" aria-label="${s.name}累计次数" data-key="uses-${i}-${s.id}" min="${lo}" max="${rank?hi:0}"
        value="${m.practice.get(s.id)??lo}" ${rank?"required":"disabled"}><small>${rank && rank<4?"/ "+(hi+1):rank?"满级":"—"}</small>
    </div>`;
  }
  function team(m,i) {
    const choose=select("角色"+(i+1),"role-"+i,option(-1,"空位",m?.role??-1)+
      heroes.map((h,r)=>option(r,h.name,m?.role,r!==m?.role && members().some(a=>a.role===r))).join(""));
    if (!m) return `<div class="simMember"><div><i>＋</i>${choose}<small>未出战</small></div></div>`;
    const hero=heroes[m.role],stats=attributes(game,m);
    return `<div class="simMember">
      <div>${portrait(hero.id)}${choose}
        ${number(hero.name+"等级","level-"+i,m.level)}
        ${select(hero.name+"阵位","element-"+i,[...elements+"中"].map((e,j)=>option(j+1,e,m.element)).join(""))}
        ${equip(m,i,0)}
        <button type="button" data-more="${i}" aria-expanded="${!!m.open}">${m.open?"收起":"编辑"} ${m.open?"−":"＋"}</button>
      </div>
      ${m.open?`<div class="simGear">
        ${slots.slice(1).map((slot,j)=>`<label>${slot[1]}${equip(m,i,j+1)}</label>`).join("")}
        <small>精 ${stats[0]}　气 ${stats[1]}　神 ${stats[2]}　武 ${stats[3]}　防 ${stats[4]}　速 ${stats[5]}　运 ${stats[6]}</small>
        <label class="simProgress">本级已有经验 ${number(hero.name+"本级已有经验","progress-"+i,m.progress,0,progressLimit(m.level))}
          <span>${m.level===100?"已满级":"/ "+(progressLimit(m.level)+1)}</span></label>
        <details class="simCustomize" ${m.spellsOpen?"open":""}><summary>仙术等级与累计次数</summary>
          <small>右侧为累计次数 / 升阶门槛。切换等级后从该级最低次数开始。</small>
          <div class="simRanks">${magics(game,m.role).map(s=>training(m,i,s)).join("")}</div></details>
        <details class="simCustomize" ${m.statesOpen?"open":""}><summary>初始状态 · ${[...m.initial].map(v=>stateNames[v]).join("、")||"无"}</summary>
          <div class="simStates">${stateNames.slice(0,26).map((name,k)=>`<label><input data-key="state-${i}-${k}" type="checkbox" ${m.initial.has(k)?"checked":""}>${name}</label>`).join("")}</div></details></div>`:""}
    </div>`;
  }
  function monster(id,i) {
    const foe=monsters.find(m=>m.id===id),model=foe?.model.toLowerCase();
    const rule=foe?.corpse;
    const hint=rule?items[rule.item].name+" · "+game.skills.find(s=>s.id===rule.skill).name+"击杀 "+rule.chance+"%":"";
    return `<div>${portrait(model)}<small>${["中","中左","中右","前左","前右","后"][i]}</small>${select("怪物"+(i+1),"foe-"+i,option(0,"空位",id)+
      monsters.map(m=>option(m.id,m.name+" · "+Math.max(1,m.level)+"级",id)).join(""))}
      ${foe?.casts.length?select("怪物"+(i+1)+"优先招式","move-"+i,option(0,"按敌方策略行动",moves[i])+
        foe.casts.map(c=>{
          const s=game.skills.find(s=>s.id===c.id);
          return option(c.id,"优先 · "+(c.id===7711?"随机五毒":s.name)+" "+c.rank+"级 · 神 "+s.shen,moves[i]);
        }).join("")):""}
      ${rule?`<small class="simLoot simCorpse">尸块 · ${hint} · ${members().some(a=>a.element===6)?"请空出阵心":"阵心已空"}</small>`:""}
      ${foe?`<small class="simLoot">飞龙 · ${lootHint(foe.steal,items)}</small>`:""}</div>`;
  }
  function eventRow(e,i) {
    const roles=members();
    if (!roles.some(m=>m.role===e.role)) e.role=roles[0]?.role;
    const actor=roles.find(m=>m.role===e.role);
    const choices=magics(game,e.role);
    if (!choices.some(s=>s.id===e.spellId)) e.spellId=choices[0]?.id;
    const min=(actor?.level||0)+1;
    if (e.type==="level") e.value=Math.min(100,Math.max(min,e.value));
    return `<div class="simEvent">
      <label><input type="checkbox" data-key="on-${i}" ${e.on?"checked":""}>${e.label}</label>
      <fieldset ${e.on&&actor?"":"disabled"}>
        ${select(e.label+"角色","recipient-"+i,roles.map(m=>option(m.role,heroes[m.role].name,e.role)).join(""))}
        ${e.type==="level" ? '<span>升至</span>'+number("升级目标等级","value-0",e.value,Math.min(min,100))+" 级":
          select(e.label+"名称","spell-"+i,choices.map(s=>option(s.id,s.name,e.spellId)).join(""))+
          (e.type==="improve"?select("法术目标等级","value-1",[2,3,4].map(n=>option(n,n+" 级",e.value)).join("")):"")}
      </fieldset>
    </div>`;
  }
  form.innerHTML=`<div class="simHeading"><div><h2>战斗模拟器</h2><small>独立演练 · 不影响剧情和存档</small></div>
    <button id="simFull" type="button"></button>
    <select id="simModels" aria-label="参战角色模型"></select>
    <button class="simPrimary" id="simStart">开始战斗<span aria-hidden="true">▶</span></button></div>
    <div class="simConfig">
      <div><h3>参战角色 <small>最多 4 人</small></h3>
        <div class="simLabels"><i></i><span>角色</span><span>等级</span><span>阵位</span><span>武器</span></div>
        <div id="simTeam"></div>
        <details id="simSwordSetup"></details>
        <h3>敌方阵容 <small>空位保留</small><button type="button" id="simSample">载入五怪试阵</button></h3>
        <div id="simFoes"></div>
      </div>
      <div><h3>战场设置</h3>
        <div class="simOptions">
          <label>战斗场景${select("战斗场景","arena",catalog.arenas.map(a=>option(a.code,a.name+" · "+elements[a.element-1]+" · "+a.code.toUpperCase(),settings.arena)).join(""))}</label>
          <label>遭遇方式${select("遭遇方式","encounter",["正常遭遇","我方偷袭","敌方偷袭"].map((s,i)=>option(["normal","ally","enemy"][i],s,settings.encounter)).join(""))}</label>
          <label>敌方行动${select("敌方行动","enemyPolicy",option("native","原版策略",settings.enemyPolicy)+option("heal","普攻与恢复",settings.enemyPolicy)+
            option("magic","仙术优先",settings.enemyPolicy)+option("physical","仅普攻",settings.enemyPolicy))}</label>
          <label>背景音乐${select("背景音乐","music",option(-1,"无音乐",settings.music)+tracks.map(t=>option(t.id,t.title,settings.music)).join(""))}</label>
        </div>
        <details id="simTechniqueSetup"><summary>特技演练 · 金钱与蛊</summary>
          <div class="simOptions">
            <label>初始金钱（文）${number("初始金钱","money",10000,0,2147483647)}</label>
            <label>蛊（只）${number("初始蛊","gu",10,0,99)}</label>
          </div>
          <label><input type="checkbox" id="simLimitSkills" checked>按原版习得等级限制特技</label>
          <small>取消勾选可演练高等级招式。气、金钱和蛊仍需足够。剧情习得的招式视为已学。</small>
        </details>
        <h3>合击演练 <small>可选 · 载入会替换我方阵容</small></h3>
        <div class="simComboPick"><select id="simCombo" aria-label="合击技预设">${game.combos.map(c=>option(c.id,c.name,501)).join("")}</select>
          <button type="button" id="simComboLoad">载入条件</button></div>
        <div id="simComboHint"></div>
        <h3>成长与胜利提示</h3>
        <div class="simGrowth">
          <label><input id="simBoost" type="checkbox"> 神炼水 · 经验增加 20%</label>
          <label><input id="simTrial" type="checkbox"> 允许试用未学仙术</label>
          <small>试用按一级施放，不累计熟练度。可在角色编辑中调整已学仙术。</small>
          <label><input id="simManual" type="checkbox"> 手动预演胜利提示</label>
          <small>默认按实际战果提示。预演只替换弹窗，结算与成长仍按实战计算。</small>
        </div>
        <fieldset id="simEvents" hidden disabled></fieldset>
        <small class="simTip">点「击」后在场上选目标，右键返回。战前点「编辑」设置装备、状态和仙术等级，四级瞬发。「阵」可交换站位。五怪试阵会重设双方阵容，方便对比横排、纵列和遮挡。</small>
      </div>
    </div>`;
  fullscreenButton(form.querySelector("#simFull"));
  modelSelector(form.querySelector("#simModels"));
  const updateSword=swordEditor(form.querySelector("#simSwordSetup"),game,cultivation,members,()=>refresh());
  const refresh=()=>{
    updateSword();
    form.querySelector("#simTeam").innerHTML=party.map(team).join("");
    form.querySelector("#simEvents").innerHTML=events.map(eventRow).join("");
    form.querySelector("#simFoes").innerHTML=foes.map(monster).join("");
  };
  const combos=form.querySelector("#simCombo"),hint=form.querySelector("#simComboHint");
  const selectedCombo=()=>game.combos.find(c=>c.id===+combos.value);
  function showCombo() {
    const c=selectedCombo();
    hint.innerHTML=`<strong>${heroes.find(h=>h.id===c.actors[0]).name} · ${c.trigger?(c.trigger<4000?"术":"技")+" → ":"击 · "}${triggerName(game,c)}</strong>
      <div>${requirements(game,c).join("<br>")}</div>`;
  }
  combos.onchange=showCombo;
  showCombo();
  refresh();
  form.onclick=({target})=>{
    if (target.id==="simComboLoad") {
      const chosen=selectedCombo(),rows=preset(chosen,member);
      // A loaded combo must work without enabling unrelated trial spells.
      if (rows[0].ranks.has(chosen.trigger)) rows[0].ranks.set(chosen.trigger,1);
      party.splice(0,4,...rows,...Array(4-rows.length).fill(null));
      settings.encounter="ally";
      form.querySelector('[data-key="encounter"]').value="ally";
      refresh();
      hint.querySelector("strong").prepend("已载入 · ");
      return;
    }
    if (target.id==="simSample") {
      party.splice(0,4,member(0,6),member(1,4),member(2,5),member(3,1));
      party[2].gear[0]=82113;
      moves.fill(0);
      foes.splice(0,6,7340,7340,7339,7339,0,7339);
      settings.arena="z10";
      settings.encounter="ally";
      for (const k of ["arena","encounter"]) form.querySelector('[data-key="'+k+'"]').value=settings[k];
      refresh();
      return;
    }
    if (target.dataset.more==null) return;
    const i=+target.dataset.more;
    party[i].open=!party[i].open;
    refresh();
    form.querySelector('[data-more="'+i+'"]').focus({preventScroll:true});
  };
  const manual=form.querySelector("#simManual"),prompts=form.querySelector("#simEvents");
  manual.onchange=()=>{prompts.disabled=prompts.hidden=!manual.checked;};
  form.onchange=({target})=>{
    const key=target.dataset.key;
    if (!key || !target.validity.valid) return;
    const [field,index,slot]=key.split("-"),i=+index,n=+target.value;
    const m=party[i],e=events[i];
    switch(field) {
      case "role":
        party[i]=n<0?null:member(n,m?.element??[3,5,4,1,2].find(el=>!members().some(a=>a.element===el)));
        break;
      case "element": {
        const other=members().find(a=>a.element===n);
        if (other) other.element=m.element;
        m.element=n;
        break;
      }
      case "level":
        m.level=n;
        m.progress=0;
        if (m.open) {
          const xp=target.closest(".simMember").querySelector(".simProgress input");
          xp.value=0;
          xp.max=progressLimit(n);
          xp.nextElementSibling.textContent=n===100?"已满级":"/ "+(progressLimit(n)+1);
        }
        if (events[0].role===m.role) {
          events[0].value=n+1;
          form.querySelector("#simEvents").innerHTML=events.map(eventRow).join("");
        }
        if (m.open) target.closest(".simMember").querySelector(".simGear small").textContent=
          attributes(game,m).slice(0,7).map((v,j)=>"精气神武防速运"[j]+" "+v).join("　");
        return;
      case "progress":m.progress=n;return;
      case "uses":m.practice.set(+slot,n);return;
      case "rank":
      case "state": {
        const details=target.closest(".simGear").querySelectorAll("details");
        m.spellsOpen=details[0].open;
        m.statesOpen=details[1].open;
        if (field==="rank") {
          const s=game.skills.find(s=>s.id===+slot);
          m.ranks.set(s.id,n);
          m.practice.set(s.id,s.thresholds[n-1]??0);
          target.parentElement.outerHTML=training(m,i,s);
        } else {
          toggleInitial(m.initial,+slot,target.checked);
          details[1].querySelectorAll("input").forEach((el,j)=>{el.checked=m.initial.has(j);});
          details[1].querySelector("summary").textContent="初始状态 · "+([...m.initial].map(v=>stateNames[v]).join("、")||"无");
        }
        return;
      }
      case "gear":m.gear[slot]=n;break;
      case "foe":foes[i]=n;moves[i]=0;break;
      case "move":moves[i]=n;return;
      case "on":e.on=target.checked;break;
      case "recipient":
        e.role=n;
        if (!i) e.value=members().find(a=>a.role===n).level+1;
        break;
      case "spell":e.spellId=n;break;
      case "value":e.value=n;return;
      default:settings[field]=field==="music"?n:target.value;return;
    }
    refresh();
    form.querySelector('[data-key="'+key+'"]')?.focus({preventScroll:true});
  };
  form.onsubmit=event=>{
    event.preventDefault();
    const options={...settings,limitSkills:form.querySelector("#simLimitSkills").checked,
      money:+form.querySelector('[data-key="money"]').value,gu:+form.querySelector('[data-key="gu"]').value,members:members(),foes:foes.slice(),moves:moves.slice(),
      arena:catalog.arenas.find(a=>a.code===settings.arena),
      boost:form.querySelector("#simBoost").checked,trial:form.querySelector("#simTrial").checked,
      events:manual.checked?events.filter(e=>e.on).map(e=>({...e,spell:game.skills.find(s=>s.id===e.spellId)})):null,
      carry(roles) {
        for (const a of roles) {
          const m=members().find(m=>m.role===a.role);
          m.ai=a.ai;
          m.level=a.level;
          m.progress=a.level===100?0:a.experience-catalog.experience[a.level];
          m.practice=new Map(a.spellUses);
          m.ranks=new Map(magics(game,a.role).map(s=>[s.id,
            trainedRank(s,m.practice.get(s.id)??0,a.ranks.get(s.id))]));
        }
        refresh();
      }};
    start(options);
  };
}
