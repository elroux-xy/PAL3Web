import {afterPlay,gameTime} from "./activity.js";
import {assetURL} from "./resources.js";
import {VitalProgress} from "./vital-progress.js";
import {round} from "./combat-status.js";
import {growthMessage} from "./combat-rewards.js";

// The art is anchored at the lower left of power-of-two textures.
function card(a,url,column,levels) {
  const remaining=a.level===100?"已满级":"距升级 "+(levels[a.level+1]-a.experience);
  const label=a.name+"　"+(a.before===a.level?a.level:a.before+" → "+a.level)+" 级";
  const vitals=["#ae472e","#9e831b","#397ecd"].map((color,i)=>`<span class="simVital" style="top:${18+9.8*i}%;--tint:${color}"></span>`).join("");
  const counts=[0,1,3,2,4,5].map((j,i)=>`<span data-school="${j}" style="left:${i%2?65:24}%;top:${42+10.3*Math.floor(i/2)}%">${a.uses[j]}</span>`).join("");
  const wide=a.role===1 || a.role===4;
  return `<div class="simCard" style="background-image:url(${url("back")});animation-delay:${column*.08}s">
    <strong>${label}</strong><img alt="" style="width:${wide?66.66:33.33}%" src="${url("face/"+a.role)}">
    ${vitals}<img alt="" class="simVitalLabels" src="${url("face/hp-gp-mp")}">${counts}<b data-exp="${a.exp}" title="最后一击 +${a.finisher} · 经验加成 ${a.bonus}%">0</b>
    <small>${remaining}</small>
    </div>`;
}

export function results(node,catalog,game,report,allies,events,sound,carry,field=false) {
  const win=!!report,manual=win && events!==null;
  const url=key=>assetURL("texture/"+catalog.pack+"/"+catalog.result[key]);
  const growth=win?report.events.map(e=>growthMessage(game,e)):[];
  const messages=manual?events.map(e=>growthMessage(game,e)):[...growth];
  const loot=new Map();
  if (win) {
    if (!manual && report.money) messages.push({panel:"getitem",text:"得到 "+report.money+" 文钱"});
    for (const {item,count,corpse} of report.drops) {
      const label=(corpse?"尸块 · ":"")+item.name;
      if (!manual) messages.push({panel:"getitem",duration:4000,text:"得到 "+label+(count>1?" ×"+count:"")});
      loot.set(label,(loot.get(label)??0)+count);
    }
  }
  let timer,frame,index=-2;
  node.hidden=false;
  node.innerHTML=`<div class="simBanner" aria-label="${win?"战斗胜利":"战斗失败"}" style="background-image:url(${url(win?"bigwin":"biglose")})"></div>
    <div class="simCards" hidden>${win?report.roles.map((a,i)=>card(a,url,i,catalog.experience)).join(""):""}</div>
    ${manual?'<span class="simPreview">手动预演</span>':""}
    <div id="simPrompt" role="status" hidden></div>
    <button id="simNext">继续　▶</button>
    <div class="simSummary" hidden>
      <div class="simRecap"></div>
      ${win?`<div class="simAwards">
        <strong>获得 ${report.money} 文</strong>　现有 ${report.balance} 文
        ${[...loot].map(([name,count])=>`<span>${name} ×${count}</span>`).join("")}
        ${report.misses.length?`<small>${report.misses.join("　")}</small>`:""}
        <button id="simCarry" title="将实际等级、经验和仙术进度带回配置。金钱、道具与存档不变。">沿用成长再战</button>
      </div>`:""}
    </div>`;
  // The final click is delegated to the panel so clicking the button never
  // commits twice. The simulator still requires explicit consent to carry XP.
  function accept(event) {
    if (!field && !event.target.closest("#simCarry")) return;
    node.onclick=null;
    carry();
  }
  const prompt=node.querySelector("#simPrompt"),next=node.querySelector("#simNext");
  const banner=node.querySelector(".simBanner"),recap=node.querySelector(".simRecap");
  sound(win?"wa012":"wa013");
  const experience=node.querySelectorAll("[data-exp]");
  const bars=[];
  function prepareBars(now) {
    const cards=node.querySelectorAll(".simCard");
    report.roles.forEach((a,i)=>{
      const before=allies.find(actor=>actor.role===a.role);
      cards[i].querySelectorAll(".simVital").forEach((el,j)=>{
        const key=["hp","sp","mp"][j],progress=new VitalProgress();
        progress.set(before[key],before.stats[j],now);
        progress.set(a[key],a.stats[j],now);
        bars.push({el,progress});
      });
    });
  }
  function accumulate(ratio,now=Infinity) {
    for (const {el,progress} of bars) {
      progress.advance(now);
      el.style.setProperty("--bar",100*progress.ratio+"%");
      el.textContent=progress.value+" / "+progress.max;
    }
    for (const counter of experience) counter.textContent=round(+counter.dataset.exp*Math.fround(ratio));
  }
  function advance() {
    timer?.();
    cancelAnimationFrame(frame);
    index++;
    banner.hidden=true;
    if (!win && field) {
      const back=document.createElement("button");
      back.id="simGameOver";
      back.setAttribute("aria-label","胜败乃兵家常事，大侠请重新来过。返回标题");
      back.style.backgroundImage="url("+assetURL("texture/"+catalog.pack+"/"+catalog.hud.gameover)+")";
      node.replaceChildren(back);
      node.onclick=accept;
      back.focus({preventScroll:true});
      return;
    }
    if (win && index===-1) {
      node.querySelector(".simCards").hidden=false;
      const start=gameTime();
      prepareBars(start);
      accumulate(0,start);
      const count=now=>{
        now=gameTime(now);
        const ratio=Math.min(1,Math.max(0,(now-start)/2000));
        accumulate(ratio,now);
        if (ratio<1) frame=requestAnimationFrame(count);
      };
      frame=requestAnimationFrame(count);
      timer=afterPlay(advance,2000);
      return;
    }
    accumulate(1);
    const event=messages[index];
    if (event) {
      prompt.hidden=false;
      prompt.className=event.panel==="getitem"?"simGet":event.panel==="levelup"?"simLevel":"simSpell";
      prompt.style.backgroundImage="url("+url("panel/"+event.panel)+")";
      prompt.textContent=event.text;
      if (event.sound) sound(event.sound);
      timer=afterPlay(advance,event.duration??5000);
      return;
    }
    next.hidden=prompt.hidden=true;
    node.querySelector(".simSummary").hidden=false;
    node.querySelector(".simPreview")?.remove();
    recap.textContent=[win?manual?"实际战果":"战斗胜利":"战斗失败",...growth.map(e=>e.text)].join("　·　");
    if (manual) {
      const sample=document.createElement("small");
      sample.textContent="预演 · "+(messages.map(e=>e.text).join("　·　")||"未选择提示");
      recap.after(sample);
    }
    node.onclick=win?accept:null;
  }
  timer=afterPlay(advance,win?3000:5000);
  node.onclick=advance;
  return ()=>{timer?.();cancelAnimationFrame(frame);node.onclick=null;};
}
