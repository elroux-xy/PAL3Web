import {gameTime} from "./activity.js";
import {overlayScale} from "./fullscreen.js";
import {battleValue} from "./favor.js";
import {toggleProfile,automaticBit} from "./combat-orders.js";
import {assetURL} from "./resources.js";
import {art as atlasSprite} from "./native-ui.js";
import {commandDenial,skillDenial,skillCost,techniques,itemDenial} from "./combat-techniques.js";
import {prepareSwordSpark,swordSpark} from "./combat-sword.js";
import {VitalProgress} from "./vital-progress.js";
import {has,icons,poison,poisonFilters,stateNames,statusTurns} from "./combat-status.js";
import {battleItem,orb} from "./field-use.js";
import {scrollList} from "./menu-scroll.js";
import {attackRange,magics,elementIndex,full,swordReady} from "./combat-rules.js";

const names=["jingtian","xuejian","longkui","zixuan","changqing"];
const buttons=[
  ["Attack","attack","攻击",63,381],["Skill","skill","特技",67,322],["Cast","magic","仙术",12,378],
  ["Item","item","物品",66,433],["Guard","defence","防御",121,378],["Flee","flee","逃跑",100,417],
  ["Formation","lineup","阵法",29,417],["Ai","ai","个人自动策略",29,346],["Protect","protect","援护",100,346]
];
const position=[[104,188],[46,148],[136,87],[65,87],[156,148],[104,131]];
const ranges={single:"单体",column:"纵列",row:"横排",all:"全体"};
const $=id=>document.getElementById(id);

// 鬼遁水 uses an enemy group target in the table but only attempts to flee.
const abilityTarget=s=>s.id===6114?"":["","我方单体","我方全体","敌方单体","敌方全体"][s.target];
function abilityHint(s) {
  // Retail GDB separates prose and the short effect with one or more '$'.
  const effect=s.description.split("\n").slice(1).join(" ").trim().replace(/^[单全]\s+/,"").replace(/。$/,"");
  return [abilityTarget(s),effect].filter(Boolean).join("　");
}

// PAL3 type 2 includes all seven summon items. The other tabs independently
// test type 1 effects. Removing dying/death alone isn't a status remedy.
function matchesItem(s,tab) {
  if (tab===1) return s.kind===2;
  if (s.kind!==1) return false;
  if (tab===0) return s.removes.includes(24) || s.bonus.slice(0,3).some((v,i)=>v>0 || s.modes[i]===2);
  const status=id=>id<=22 || id===25;
  return s.adds.some(status) || s.removes.some(status);
}

export function battleHud(root,catalog,game,actors,handlers) {
  const texture=id=>assetURL("texture/"+catalog.pack+"/"+id);
  const url=id=>"url("+texture(id)+")";
  const art=key=>url(catalog.hud[key]);
  const team=actors.filter(a=>a.ally);
  const sprite=(key,x,y,w,h)=>`<i style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background-image:${art(key)}"></i>`;
  function card(a) {
    const name=names[a.role],sword=a.sword;
    return `<button data-card="${a.index}" aria-label="${a.name}">
      ${sprite("state/statepanel"+(sword?"0":""),0,0,157,106)}
      ${sprite("state/"+name,sword?43:33,14,64,82)}
      ${sprite("state/"+name+"name",sword?38:23,40,21,33)}
      ${sword?sprite("state/swordbar",12,17,30,86)+`<i class="swordFill" style="background-image:${art("state/sword")}"></i>`:""}
      <em class="buffIcons"></em>
      ${["hp","gp","mp"].map((key,i)=>{
        const x=[107,116,109][i]+(sword?12:0),y=[28,54,82][i];
        return sprite("state/progbar",x,y,80,16)+
          `<span style="left:${x}px;top:${y+6}px;background-image:${art("state/progbar_"+key)}"></span><b style="left:${x}px;top:${y-11}px"></b>`;
      }).join("")}</button>`;
  }
  // GDB pairs use 武防运速. The HUD reserves fixed slots in 武防速运 order.
  // Each TGA is padded above and to the right. Preserve the lower-left crop.
  function statusRow(row,a) {
    if (!a.states.size && row.dataset.active==="") return;
    const keys=a.hp?[...a.states.keys()].filter(id=>(icons[id-5] || id===25) &&
      a.states.get(id).rounds>0).sort((x,y)=>statusSlot(x)-statusSlot(y)):[];
    const signature=keys.join();
    const labels=keys.map(id=>statusTurns(id,a.states.get(id).rounds));
    const timers=labels.join();
    if (row.dataset.active!==signature) {
      row.dataset.active=signature;
      let offset=0;
      row.innerHTML=keys.map(id=>{
        const [w,h]=id<=12?[22,23]:id<=18?[16,16]:id===25?[37,17]:
          [[20,17],[18,18],[19,17],[18,17]][id-19];
        const x=a.ally?[15,39,63,87,111,131][statusSlot(id)]:offset;
        offset+=id<=12?24:id===25?37:20;
        return sprite("state/specstate/"+(icons[id-5]??"immunity"),x,id<=12?0:3,w,h);
      }).join("");
      if (!a.ally) row.style.width=offset+"px";
    } else if (row.dataset.timers===timers) return;
    row.dataset.timers=timers;
    keys.forEach((id,i)=>{
      const icon=row.children[i],label=labels[i];
      icon.dataset.rounds=label;
      icon.title=stateNames[id]+(label==="∞"?"":" · "+label+" 回合");
    });
  }
  function statusSlot(id) {
    return id===25?5:id>=13?4:[0,0,1,1,3,3,2,2][id-5];
  }
  const bodyLabel='<i></i><span><strong></strong><em class="buffIcons"></em></span>';
  root.innerHTML=`${poisonFilters("simPoison")}
    <div id="simSequence" aria-label="行动条和施法条" style="background-image:${url(catalog.icons.back)}">
      ${actors.map(a=>`<button data-face="${a.index}" aria-label="${a.name}" style="background-image:${url(catalog.icons[a.model])}"></button>`).join("")}
    </div>
    <div id="simBodies">${actors.map(a=>`<button data-body="${a.index}" aria-label="${a.name}">${bodyLabel}</button>`).join("")}</div>
    <div id="simCards">${team.map(card).join("")}</div>
    <div id="simSparks" aria-hidden="true"></div>
    <div id="simWheel" hidden style="background-image:${art("control/back")}">
    <button id="simSword" data-command="sword" hidden style="--base:${art("control/mj0")};--over:${art("control/mj1")};--down:${art("control/mj2")}"></button>
    ${buttons.map(([id,key,label,x,y])=>`<button id="sim${id}" data-command="${key}" aria-label="${label}" title="${label}"
       style="left:${x-10}px;top:${y-225}px;--base:${art("control/"+key+"0")};--over:${art("control/"+key+"1")};--down:${art("control/"+key+"2")};--locked:${art("control/"+key+"3")}"></button>`).join("")}
    </div>
    <div id="simPanel" hidden></div>
    <button id="simStopAuto" hidden>停止自动 · F5</button>
    <button id="simFormationOK" hidden>收阵</button>
    <button id="simCancel" hidden>返回</button>`;
  const screen=root.parentNode;
  const observer=new ResizeObserver(()=>{
    const scale=Math.min(root.clientWidth/846,root.clientHeight/600);
    root.style.setProperty("--unit",scale);
    root.style.setProperty("--panel",Math.max(.76,scale));
  });
  observer.observe(root);
  const faces=[...root.querySelectorAll("[data-face]")],bodies=[...root.querySelectorAll("[data-body]")];
  for (const a of actors) if (!a.ally) faces[a.index].dataset.enemy="";
  const sparks=$("simSparks");
  if (team.some(a=>a.sword)) prepareSwordSpark(sparks,texture(catalog.hud["state/swordstar"]));
  const cards=[...root.querySelectorAll("[data-card]")].map(el=>({
    el,portrait:el.children[1],buffs:el.querySelector(".buffIcons"),bars:el.querySelectorAll("span"),labels:el.querySelectorAll("b"),progress:Array.from({length:3},()=>new VitalProgress())
  }));
  const wheel=$("simWheel"),panel=$("simPanel"),cancel=$("simCancel");
  let press,revision=0,all=false,current,aiming=false,marked=[],valid=[],mode="idle",drag,ghost,slot,tab=0;
  function display(card,at) {
    for (const [j,v] of card.progress.entries()) {
      v.advance(at);
      card.bars[j].style.width=v.ratio*v.width+"px";
      card.labels[j].textContent=v.value;
    }
    const [hp,sp,mp]=card.progress;
    card.el.title=card.describe(hp.value,sp.value,mp.value,hp.max);
  }
  function vitals() {
    const now=gameTime();
    team.forEach((a,i)=>{
      const card=cards[i],{el,progress}=card;
      let suffix="";
      if (a.sword) {
        suffix="　"+a.sword.spell.name+"　魔剑 "+Number(a.sword.energy.toFixed(2))+"/200";
        el.querySelector(".swordFill").style.height=75*a.sword.energy/200+"px";
      }
      el.classList.toggle("fallen",!a.hp);
      const weak=a.hp>0 && a.hp<Math.floor(a.stats[0]/4);
      el.classList.toggle("weak",weak);
      if (weak) suffix+=has(a,23)?"　濒死":"　精不足";
      card.describe=(hp,sp,mp,max)=>a.name+"　精 "+hp+"/"+max+"　气 "+sp+"　神 "+mp+suffix;
      // Screen readers get the settled values once, not every frame of the animation.
      el.setAttribute("aria-description",card.describe(a.hp,a.sp,a.mp,a.stats[0]));
      [a.hp,a.sp,a.mp].forEach((value,j)=>progress[j].set(value,a.stats[j],now,true));
      display(card,now);
    });
  }
  function locks(a) {
    for (const [id,key,label] of buttons) {
      const el=$("sim"+id),reason=commandDenial(key,a,team,game);
      if (el.dataset.reason===reason) continue;
      el.dataset.reason=reason;
      el.setAttribute("aria-disabled",String(!!reason));
      el.title=reason||label;
    }
  }
  function ready(a) {
    if (!a.ally) return;
    // Draw outside the clipped portrait. The TGA atlas stores light on opaque
    // black. Use its luminance as coverage even over the transparent HUD.
    const burst=document.createElement("span");
    burst.className="simReady";
    $("simSequence").append(burst);
    function particle(name,size,color) {
      const dot=atlasSprite(game,burst,"ui/gamemainui/par_effect/"+name);
      const style=dot.style;
      style.maskImage=style.backgroundImage;
      style.maskPosition=style.backgroundPosition;
      style.maskSize=style.backgroundSize;
      style.backgroundImage="none";
      style.width=style.height=size+"px";
      style.backgroundColor=color;
      return dot;
    }
    const glow=particle("flare",78,"#ffb586");
    const flash=glow.animate([{opacity:1},{offset:.25,opacity:.75},{offset:.65,opacity:.45},{opacity:0}],720);
    flash.onfinish=()=>burst.remove();
    particle("spark",68,"white").animate([{opacity:1},{opacity:0}],{duration:440,fill:"forwards"});
    const colors=["#ffcc77","#fff59c","#ff9ab5","#98faff","#acff68","#fff6ed"];
    // Keep visual variation independent of combat rolls.
    const noise=crypto.getRandomValues(new Uint8Array(48*4));
    for (let i=0;i<48;i++) {
      // Vary the launch speed and let the sparks drop below the action bar.
      const angle=i*2.4,range=24+noise[4*i]*.19;
      const dx=range*Math.cos(angle),dy=range*Math.sin(angle)*.78;
      const dot=particle(i%4?"star":"spark",10+noise[4*i+1]*.036,colors[i%colors.length]);
      const point=(t,opacity)=>({
        transform:`translate(${dx*t}px,${dy*t+32*t*t}px)`,opacity
      });
      dot.animate([point(.08,1),point(.72,.8),point(1,0)],
        {duration:260+noise[4*i+2]*.63,delay:-noise[4*i+3]*.13,fill:"both"});
    }
  }
  function update(now=gameTime()) {
    if (mode==="command" && current) locks(current);
    // Read geometry once before writing the per-actor overlays.
    const {clientWidth:width,clientHeight:height}=screen;
    const size=overlayScale(width,height);
    const labels=[];
    for (const a of actors) {
      const p=a.projection,b=bodies[a.index],face=faces[a.index];
      if (a.ally) {
        const card=cards[a.index],tint=poison(a);
        if (a.sword) swordSpark(sparks,card,a,now);
        if (card.progress.some(v=>v.moving)) display(card,now);
        if (card.tint!==tint) {
          card.tint=tint;
          card.portrait.style.filter=tint==null?"":"url(#simPoison"+tint+")";
        }
        statusRow(card.buffs,a);
      }
      const focus=marked.includes(a),off=aiming&&!valid.includes(a);
      const inactive=!a.hp || !!a.escaped;
      if (face.hidden!==inactive) face.hidden=inactive;
      const x=a.pending?199+90*a.castGauge/full:197*a.gauge/full;
      face.style.transform="translateX("+x+"px)";
      face.classList.toggle("charging",!!a.pending);
      face.style.zIndex=focus?"3":a===current?"2":"1";
      let title=a.name+" · "+(a.pending?(a.pending.spell?.name??"逃跑")+" "+Math.floor(a.castGauge*100/full):"行动 "+Math.floor(a.gauge*100/full))+"%";
      if (a.states.size) title+=" · "+[...a.states.keys()].map(id=>stateNames[id]).join("、");
      if (!a.ally) title+=" · 精 "+(a.invincible?"???":a.hp+"/"+a.stats[0])+" · 神 "+a.mp;
      if (face.title!==title) face.title=title;
      if (!p) continue;
      const hidden=!p.visible || (!a.hp && off) || mode==="formation";
      const disabled=off && !all || !aiming;
      const cls=(focus?"lit ":"")+(a===current&&!aiming?"acting":"");
      if (b.hidden!==hidden) b.hidden=hidden;
      if (b.disabled!==disabled) b.disabled=disabled;
      if (b.className!==cls) b.className=cls;
      b.style.left=p.x+"%";
      b.style.top=p.y+"%";
      b.style.height=Math.max(6,p.height)+"%";
      b.style.width=Math.max(34,p.width?p.width*width/100:p.height*height*.006)+"px";
      b.style.zIndex=String(Math.round(p.y+p.height));
      if (focus || a===current) {
        const span=b.querySelector("span");
        const hp=a.ally?cards[a.index].progress[0]:null;
        if (!a.ally) statusRow(span.lastElementChild,a);
        const value=a.invincible?"???":hp?hp.value+"/"+hp.max:a.hp+"/"+a.stats[0];
        if (span.firstElementChild.textContent!==value) span.firstElementChild.textContent=value;
        // Keep a pair of close silhouettes readable in the same column.
        const x=p.x*width/100;
        let y=p.y*height/100;
        while (labels.some(pos=>Math.abs(pos.x-x)<90*size && Math.abs(pos.y-y)<22*size)) y-=22*size;
        labels.push({x,y});
        span.style.marginBottom=(p.y*height/100-y)+"px";
      }
    }
  }
  let refreshItems;
  function page(next,a) {
    refreshItems=null;
    endPreview();
    mode=next;
    revision++;
    current=a;
    aiming=mode==="target" || mode==="protect";
    wheel.hidden=mode!=="command";
    $("simSword").hidden=!swordReady(a);
    if (a?.sword) $("simSword").title="魔剑技 · "+a.sword.spell.name;
    panel.hidden=mode!=="formation" && mode!=="list" && mode!=="protect";
    cancel.hidden=mode==="idle" || mode==="command";
    $("simFormationOK").hidden=mode!=="formation";
    cancel.textContent=mode==="formation"?"取消":"返回";
    if (panel.hidden) panel.replaceChildren();
    root.classList.toggle("targeting",aiming);
    for (const {el} of cards) el.classList.toggle("current",Number(el.dataset.card)===a?.index);
    if (a) locks(a);
    if (a) $("simAttack").title="攻击 · "+ranges[attackRange(a)];
    if (!aiming) highlight([],[]);
    endDrag();
    slot=null;
  }
  function highlight(choices,group,entire=false) {
    all=entire;
    valid=choices;
    marked=group;
    for (const el of [...faces,...cards.map(c=>c.el)]) {
      const a=actors[+(el.dataset.face??el.dataset.card)];
      el.classList.toggle("highlight",marked.includes(a));
      el.disabled=aiming&&!entire&&!choices.includes(a);
    }
  }
  function describeRow(row) {
    const hint=panel.querySelector(".spellHint");
    if (hint) hint.textContent=row?.getAttribute("aria-description")??"";
  }
  function scrollControls(rows) {
    const bar=document.createElement("div");
    bar.className="spellScroll";
    const images=n=>["base","over","down"].map((name,i)=>
      "--"+name+":"+art("control/scrollbar/scrollbar"+(n+i))).join(";");
    bar.innerHTML=`<button aria-label="向上滚动" style="${images(4)}"></button>
      <input type="range" min="0" value="0" aria-label="列表滚动位置" aria-orientation="vertical" style="${images(0)}">
      <button aria-label="向下滚动" style="${images(7)}"></button>`;
    panel.append(bar);
    const [up,slider,down]=bar.children;
    const limit=rows.scrollHeight-rows.clientHeight;
    slider.hidden=up.disabled=down.disabled=!limit;
    if (!limit) return;
    slider.max=limit;
    slider.oninput=()=>{rows.scrollTop=slider.valueAsNumber;};
    function step(direction) {
      const height=rows.scrollHeight/rows.childElementCount;
      const next=Math.round((Math.round(rows.scrollTop/height)+direction)*height);
      scrollList(rows.scrollTop,next-rows.scrollTop,limit,handlers.sound,y=>{rows.scrollTop=y;},true);
    }
    up.onclick=()=>step(-1);
    down.onclick=()=>step(1);
    bar.onwheel=e=>{
      if (!e.deltaY || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      step(Math.sign(e.deltaY));
    };
    return slider;
  }
  function list(a,kind) {
    page("list",a);
    const magic=kind==="magic",skill=kind==="skill",item=kind==="item",bag=handlers.bag;
    const entries=magic?magics(game,a.role).filter(s=>a.trial || a.ranks.get(s.id)!==0):
      skill?techniques(game,a):
      Object.values(game.items).filter(battleItem);
    const groups=[0,1,3,2,4,5];
    const keys=magic?["water","fire","thunder","wind","earth","double"]:skill?[]:["recover","attack","treasure"];
    const labels=magic?[..."水火雷风土双"].map(s=>s+"系"):["恢复","攻击","状态"];
    tab=magic && entries.length?groups.indexOf(elementIndex(entries[0])):0;
    const ranks=a.ranks??=new Map();
    panel.className="abilityList "+kind;
    panel.style.backgroundImage=art("control/"+kind+"list/"+kind+"panel");
    let previous,pointer;
    function fill(refresh=false) {
      const shown=entries.filter(s=>item ? matchesItem(s,tab) && (!bag.field || bag.items.get(s.id)>0) &&
        (s.id!==6113 || bag.gu>0) : skill || groups.indexOf(elementIndex(s))===tab);
      const html=`<div class="spellTabs">${keys.map((key,i)=>`<button data-tab="${i}" aria-label="${labels[i]}" style="background-image:${art("control/"+kind+"list/"+key+(tab===i?1:0))}"></button>`).join("")}</div>
        <div class="spellRows">${shown.map(s=>{
          const cost=magic?s.shen:skill?s.qi:0;
          const reason=skill?skillDenial(a,s,team,bag):magic && cost>a.mp?"神不足":
            magic?"":itemDenial(s,bag);
          const required=skill?skillCost(a,s,team).required:0;
          const suffix=required?" · 需 "+required+" 文":s.extra===16?" · 蛊 ×1":"";
          const rank=ranks.get(s.id)??1;
          let value,note=magic && !rank?"试用":skill && reason?reason.split(" · ")[0]:"";
          if (item) {
            // Practice has no stock limit except for gu and summon charges.
            value=bag.field?bag.items.get(s.id):s.id===6113?bag.gu:"∞";
            if (orb(s.id)) {
              const charges=bag.treasureUses.get(s.id)??3;
              if (bag.field) note="余"+charges+"次";
              else value=charges+"次";
            } else if (s.id===6230) note="无毒致死";
          } else value=cost||"—";
          const title=[(reason||s.name)+(item && note?" · "+note:"")+suffix,abilityTarget(s),s.revive?"可选存活或倒地队友":""].filter(Boolean).join(" · ");
          return `<div><button data-spell="${s.id}" title="${title}" data-reason="${reason}" aria-disabled="${!!reason}">
              <span>${s.name}${note?`<small>${note}</small>`:""}</span><span>${value}</span>${magic?`<span class="simRank">${rank||1}/${a.spellUses?.get(s.id)??0}</span>`:""}</button></div>`;
        }).join("")}</div>
        <div class="spellHint" aria-hidden="true"></div>`;
      // A different party member can finish an action while this list is open.
      if (refresh && html===previous) return;
      previous=html;
      const offset=refresh?panel.querySelector(".spellRows").scrollTop:0;
      const focused=refresh && panel.querySelector("[data-spell]:focus")?.dataset.spell;
      endPreview();
      revision++;
      panel.innerHTML=html;
      const rows=panel.querySelector(".spellRows");
      const slider=skill?null:scrollControls(rows);
      rows.querySelectorAll("button").forEach((row,i)=>row.setAttribute("aria-description",abilityHint(shown[i])));
      rows.onpointermove=rows.onpointerover=e=>{
        if (e.pointerType==="touch") return;
        pointer=[e.clientX,e.clientY];
        if (e.type==="pointerover") describeRow(e.target.closest("button"));
      };
      rows.onpointerleave=e=>{
        if (e.pointerType!=="touch") {pointer=null;describeRow(null);}
      };
      rows.addEventListener("focusin",e=>{pointer=null;describeRow(e.target);});
      rows.addEventListener("focusout",()=>describeRow(null));
      // The pointer can stay still while the wheel or a party member's
      // queued item use moves a different row underneath it.
      rows.onscroll=()=>{
        if (slider) slider.value=rows.scrollTop;
        if (!pointer) return;
        const row=document.elementFromPoint(...pointer)?.closest("[data-spell]");
        describeRow(rows.contains(row)?row:null);
      };
      if (offset) rows.scrollTop=offset;
      if (focused) panel.querySelector(`[data-spell="${focused}"]`)?.focus({preventScroll:true});
      if (refresh) rows.onscroll();
      else pointer=null;
      panel.onchange=null;
      panel.onclick=e=>{
        const b=e.target.closest("button");
        if (!b) return;
        if (b.dataset.reason) return handlers.reject(b.dataset.reason);
        if (b.dataset.tab!=null) {if (+b.dataset.tab!==tab) handlers.sound("wa001");tab=+b.dataset.tab;fill();return;}
        const s=shown.find(s=>s.id===+b.dataset.spell);
        if (s) {handlers.sound("wa002");handlers.ability(kind,s,ranks.get(s.id)||1);}
      };
    }
    if (item) refreshItems=()=>fill(true);
    fill();
  }
  const stop=$("simStopAuto");
  stop.onclick=handlers.stopAuto;
  function automation(global,personal) {
    stop.hidden=!global && !personal;
    team.forEach((a,i)=>cards[i].el.classList.toggle("simAutomatic",global || !!(a.ai&automaticBit)));
  }
  function strategy(a) {
    page("strategy",a);
    panel.hidden=false;
    panel.className="strategyPanel";
    const image=key=>art("control/ai/"+key);
    panel.style.backgroundImage=image("back");
    const entries=[["attack","普通攻击",7,48],["magic","使用仙术",78,73],["skill","使用特技",7,73],
      ["item","使用物品",78,48],["affirmative","优先救援",7,98],["ai","个人自动",78,98]];
    let flags=a.ai;
    panel.innerHTML='<i></i>'+entries.map(([,label,x,y],bit)=>
      `<button data-bit="${bit}" aria-label="${label}" title="${label}" style="left:${x}px;top:${y}px"></button>`).join("")+
      '<button id="simStrategyOK" aria-label="确定策略"></button>';
    panel.firstChild.style.backgroundImage=image(names[a.role]);
    const ok=$("simStrategyOK");
    ok.style.backgroundImage=image("ok0");
    const fields=[...panel.querySelectorAll("[data-bit]")];
    function refresh() {
      fields.forEach((el,i)=>{
        const on=!!(flags&(1<<i));
        el.disabled=i!==5 && !(flags&automaticBit);
        el.setAttribute("aria-pressed",String(on));
        el.style.backgroundImage=image(entries[i][0]+Number(i===4?!on:on));
      });
    }
    panel.onclick=e=>{
      if (e.target===ok) {handlers.sound("wa002");handlers.commitStrategy(flags);}
      else if (e.target.dataset.bit!=null) {
        handlers.sound("wa001");
        flags=toggleProfile(flags,+e.target.dataset.bit);
        refresh();
      }
    };
    refresh();
  }
  function protection(a,choices,draft,focus) {
    page("protect",a);
    panel.className="protectPanel";
    panel.style.backgroundImage=art("control/protect/back");
    panel.onclick=panel.onchange=null;
    const icon=id=>art("control/protect/"+id);
    panel.innerHTML=[1,2,3].map((role,i)=>{
      const ally=team.find(t=>t.role===role),selectable=choices.includes(ally);
      const value=ally?battleValue(ally.favor):0;
      const y=[57,94,132][i],w=121*Math.min(100,value)/100;
      const selected=selectable && draft===ally;
      const label=game.heroes[role].name+" · 好感 "+value;
      return sprite("control/protect/progressbar",27,y,184,38)+
        sprite("control/protect/progress",77,y+24,w,7)+sprite("control/protect/ball",72+w,y+23,10,9)+
        `<button data-guard="${role}" aria-pressed="${selected}" aria-label="${label}" title="${label}"
          ${selectable?"":"disabled"} class="${selectable && focus===ally?"focus":""}"
          style="top:${y}px;background-image:${icon(names[role]+(selectable?+selected:3))}"></button>`;
    }).join("")+`<button id="simGuardOK" aria-label="确定援护" style="--base:${icon("ok0")};--hover:${icon("ok1")};--down:${icon("ok2")}"></button>`;
  }
  function formation(a) {
    page("formation",a);
    panel.className="lineupPanel";
    panel.style.backgroundImage=art("control/lineup/back");
    panel.onclick=null;
    panel.onchange=null;
    redraw();
  }
  function redraw() {
    panel.innerHTML=position.map(([x,y],i)=>{
      const a=team.find(a=>a.element===i+1);
      const face=a?art("control/lineup/"+names[a.role]+(a.hp?"":"_d")):"none";
      const label="水火风雷土中"[i]+"位"+(a?.name??"");
      return `<button data-slot="${i+1}" class="${slot===i+1?"held":""}" title="${label}" aria-label="${label}"
        style="left:${x}px;top:${y}px;background-image:${face}" ${a&&!a.hp?"disabled":""}></button>`;
    }).join("");
  }
  panel.onpointerdown=e=>{
    if (drag || mode!=="formation" || e.button!==0 || !e.target.dataset.slot) return;
    const from=+e.target.dataset.slot;
    if (!slot && !team.some(a=>a.element===from && a.hp)) return;
    drag={from,id:e.pointerId,x:e.clientX,y:e.clientY};
    e.target.setPointerCapture(e.pointerId);
  };
  panel.onpointermove=e=>{
    if (drag?.id!==e.pointerId || mode!=="formation") return;
    if (!ghost && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4) {
      ghost=document.createElement("i");
      ghost.className="dragFace";
      ghost.style.backgroundImage=panel.querySelector('[data-slot="'+(slot??drag.from)+'"]').style.backgroundImage;
      panel.append(ghost);
    }
    if (ghost) {
      const rect=panel.getBoundingClientRect();
      ghost.style.left=(e.clientX-rect.left)*256/rect.width-20+"px";
      ghost.style.top=(e.clientY-rect.top)*256/rect.height-19+"px";
    }
    const target=document.elementFromPoint(e.clientX,e.clientY);
    for (const el of panel.children) el.classList.toggle("over",target===el);
  };
  function endDrag() {
    ghost?.remove();
    ghost=drag=null;
  }
  panel.onpointerup=e=>{
    if (drag?.id!==e.pointerId || mode!=="formation") return;
    const from=slot??drag.from,to=+document.elementFromPoint(e.clientX,e.clientY)?.dataset.slot;
    endDrag();
    if (to && from!==to) {
      slot=null;
      handlers.sound("wa001");
      handlers.swap(from,to);
    } else slot=!to || slot===to?null:to;
    redraw();
  };
  panel.onpointercancel=panel.onlostpointercapture=e=>{
    if (mode==="formation" && drag?.id===e.pointerId) {endDrag();redraw();}
  };
  function actorByTarget(el) {
    const n=el.closest("[data-body],[data-card],[data-face]");
    return n && actors[+(n.dataset.body??n.dataset.card??n.dataset.face)];
  }
  // Guard a complete gesture, including a down/up pair crossing the edge of
  // a body. A new target list or a death/revival invalidates a held tap.
  const gesture=new AbortController();
  const capture={capture:true,signal:gesture.signal};
  const preview=document.createElement("div");
  preview.className="simTouchPreview";preview.hidden=true;
  root.append(preview);
  function endPreview() {
    clearTimeout(press?.timer);
    if (!preview.hidden) describeRow(null);
    preview.hidden=true;
  }
  function cancelPress() {
    endPreview();
    if (press) {press.invalid=true;press.list=null;}
  }
  function previewRow(row) {
    describeRow(row);
    preview.hidden=!row;
    if (!row) return;
    const name=row.firstElementChild.textContent;
    preview.textContent=(row.dataset.reason?name+" · ":"")+row.title;
  }
  // A normal click transfers button focus. Only window blur cancels it.
  window.addEventListener("blur",cancelPress,{signal:gesture.signal});
  document.addEventListener("pal3activity",cancelPress,capture);
  screen.addEventListener("pointerdown",e=>{
    if (!e.isPrimary) {cancelPress();return;}
    endPreview();
    press=null;
    const listTouch=mode==="list" && e.pointerType==="touch";
    if (e.button!==0 || !aiming && mode!=="command" && !listTouch) return;
    press={id:e.pointerId,x:e.clientX,y:e.clientY,revision,
      listTouch,row:listTouch && e.target.closest("[data-spell]"),
      roster:valid.map(a=>[a,a.deaths,!!a.hp]),field:!panel.contains(e.target) && e.target!==cancel && e.target!==stop};
    const list=listTouch && e.target.closest(".spellRows");
    if (list) Object.assign(press,{list,start:e.timeStamp,scroll:list.scrollTop,
      scale:list.getBoundingClientRect().height/list.clientHeight});
    if (press.row) press.timer=setTimeout(()=>{
      if (!press?.row?.isConnected || press.invalid || press.revision!==revision) return;
      previewRow(press.row);
      press.invalid=true;
    },350);
  },capture);
  function checkPress(e) {
    if (!press || e.pointerId!==press.id) return;
    if (e.type==="pointercancel" || press.revision!==revision) return cancelPress();
    const {list,scroll}=press,dy=e.clientY-press.y;
    if (press.motion || Math.hypot(e.clientX-press.x,dy)>(press.listTouch?8:10)) {
      if (!list || !list.isConnected) return cancelPress();
      clearTimeout(press.timer);
      press.invalid=true;
      // Claim the gesture once, even if the finger returns to its starting row.
      if (!press.motion) {
        const edge=dy>0?scroll<=0:scroll+list.clientHeight>=list.scrollHeight-1;
        press.motion=e.timeStamp-press.start>=150 || edge?"browse":"scroll";
      }
      if (press.motion==="scroll") list.scrollTop=scroll-dy/press.scale;
      else {
        const row=document.elementFromPoint(e.clientX,e.clientY)?.closest("[data-spell]");
        previewRow(row && list.contains(row)?row:null);
      }
    }
    if (e.type==="pointerup") endPreview();
  }
  for (const type of ["pointermove","pointerup","pointercancel"]) screen.addEventListener(type,checkPress,capture);
  screen.addEventListener("click",e=>{
    const held=press;
    press=null;
    if (e.detail && held && (held.invalid || held.revision!==revision ||
        held.row && held.row!==e.target.closest("[data-spell]") ||
        held.roster.some(([a,deaths,live])=>!valid.includes(a) || a.deaths!==deaths || live!==!!a.hp))) {
      e.stopImmediatePropagation();
      return;
    }
    if (aiming && all && e.target!==cancel && e.target!==stop && (!held || held.field)) {
      e.stopImmediatePropagation();
      handlers.navigate("Enter");
    }
  },capture);
  root.onpointerover=e=>{
    const a=actorByTarget(e.target);
    if (aiming && a && valid.includes(a)) handlers.hover(a);
  };
  root.onclick=e=>{
    if (e.target===stop) return;
    if (mode==="command" && e.target.closest("[data-card]") && actorByTarget(e.target)===current) {
      const rect=cards[current.index].portrait.getBoundingClientRect();
      if (e.clientX>=rect.left && e.clientX<=rect.right && e.clientY>=rect.top && e.clientY<=rect.bottom)
        return handlers.shortcut(true);
    }
    if (mode==="protect" && e.target!==cancel) {
      if (e.target.id==="simGuardOK") return handlers.commitGuard();
      const t=actorByTarget(e.target)??team.find(t=>t.role===+e.target.dataset.guard);
      if (valid.includes(t)) handlers.chooseGuard(t);
      return;
    }
    const cmd=e.target.closest("[data-command]");
    if (cmd?.dataset.reason) return handlers.reject(cmd.dataset.reason);
    if (cmd) {handlers.sound("wa001");handlers.command(cmd.dataset.command);}
    else if (e.target.id==="simFormationOK") handlers.commitFormation();
    else if (e.target===cancel) handlers.cancel();
    else if (aiming) {
      const a=actorByTarget(e.target);
      if (valid.includes(a)) handlers.confirm(a);
    }
  };
  screen.onclick=e=>{
    if (mode==="protect" && e.target.tagName==="CANVAS") return handlers.cancel();
    if (aiming && e.target.tagName==="CANVAS") handlers.ground(e.clientX,e.clientY);
  };
  screen.oncontextmenu=e=>{
    e.preventDefault();
    if (!press?.listTouch || !panel.contains(e.target)) handlers.cancel();
  };
  function key(e) {
    if (e.altKey || e.metaKey || e.ctrlKey || !screen.getClientRects().length) return;
    if (e.code==="F5") {
      e.preventDefault();
      if (!stop.hidden && !e.repeat) handlers.stopAuto();
      return;
    }
    if (e.repeat || e.target.tagName==="SELECT") return;
    if (e.code==="KeyR" || e.code==="KeyF") {
      e.preventDefault();
      if (press) press.invalid=true;
      return handlers.shortcut(e.code==="KeyR");
    }
    if (e.key==="Escape") handlers.cancel();
    if (mode==="protect" && e.key==="Enter" && e.target.id==="simGuardOK") return;
    const dir=({KeyW:"ArrowUp",KeyA:"ArrowLeft",KeyS:"ArrowDown",KeyD:"ArrowRight",Space:"Enter"})[e.code]??e.key;
    if (dir==="Enter" && e.target.closest?.("button,input") && !root.contains(e.target)) return;
    if (mode==="idle" && dir.startsWith("Arrow")) handlers.cancelRepeat();
    if (aiming && ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Enter"].includes(dir)) {
      e.preventDefault();
      return handlers.navigate(dir);
    }
    if (mode==="command") {
      const id=({ArrowUp:"Skill",ArrowLeft:"Cast",ArrowDown:"Item",ArrowRight:"Guard",
        q:"Ai",e:"Protect",z:"Formation",c:"Flee",x:"Attack"})[dir];
      if (id || dir==="Tab") {
        handlers.cancelRepeat();
        if (id) {e.preventDefault();$("sim"+id).focus({preventScroll:true});}
      } else if (dir==="Enter") {
        e.preventDefault();
        (wheel.contains(e.target)?e.target:$("simAttack")).click();
      }
    }
  }
  window.addEventListener("keydown",key);
  vitals();
  function enemy(a) {
    const i=a.index;
    if (!faces[i]) {
      faces[i]=document.createElement("button");
      bodies[i]=document.createElement("button");
      faces[i].dataset.face=i;
      faces[i].dataset.enemy="";
      bodies[i].dataset.body=i;
      bodies[i].innerHTML=bodyLabel;
      root.querySelector("#simSequence").append(faces[i]);
      root.querySelector("#simBodies").append(bodies[i]);
    }
    faces[i].setAttribute("aria-label",a.name);
    bodies[i].setAttribute("aria-label",a.name);
    bodies[i].hidden=true;
    faces[i].style.backgroundImage=url(catalog.icons[a.model]);
  }
  return {enemy,page,protection,highlight,ready,update,vitals,list,formation,redraw,strategy,automation,
    inventoryChanged(){refreshItems?.();},
    destroy(){endPreview();gesture.abort();window.removeEventListener("keydown",key);observer.disconnect();root.hidden=true;screen.onclick=screen.oncontextmenu=null;}};
}
