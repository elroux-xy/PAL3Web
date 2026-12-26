import {swordId,swordSkill,swordStats} from "./magic-sword.js";
import {elements,swordReady} from "./combat-rules.js";

// Battle presets are independent of the campaign and its offering inventory.
export function swordEditor(panel,game,state,members,redraw) {
  const names=[...elements],sides=["阳","阴"];
  const skills=game.skills.filter(s=>s.id>=2201 && s.id<=2224).sort((a,b)=>a.id-b.id);
  const complete=s=>names.filter((_,i)=>s.elements[i]).join("");
  panel.innerHTML=`<summary></summary><fieldset>
    <label>招式预设<select id="simSwordPreset" aria-label="魔剑技预设">
      <option value="" disabled>手动净化</option>
      ${skills.map(s=>`<option value="${s.id}">${s.name} · ${complete(s)||"未净化"}</option>`).join("")}
    </select></label>
    <div class="swordFaces">${[..."水火雷风土"].map(n=>`<div><strong>${n}</strong>${sides.map(x=>
      `<label><input type="checkbox" data-face-name="${n+x}" aria-label="${n+x}">${x}</label>`).join("")}</div>`).join("")}</div>
    <div class="swordValues">
      <label>初始蓄力<input required type="number" min="0" max="200" step="0.01" value="0" id="simSwordEnergy"></label>
      <button type="button" id="simSwordFull">蓄满</button>
      <label>同步率<input required type="number" min="1" max="20" value="10" id="simSwordSync"></label>
      <label title="根据原版镜位插值，默认保持战场视角"><input type="checkbox" id="simSwordPreview">演练运镜</label>
    </div>
    <small></small>
  </fieldset>`;
  const find=selector=>panel.querySelector(selector);
  const preset=find("select"),energy=find("#simSwordEnergy"),sync=find("#simSwordSync");
  const faces=panel.querySelectorAll("[data-face-name]");
  function update() {
    const equipped=members().some(m=>m.role===0 && m.gear[0]===swordId);
    const s=swordSkill(game,state.purified),stats=swordStats(state);
    find("fieldset").disabled=!equipped;
    find("summary").textContent=equipped?"魔剑 · "+s.name+"　净化 "+state.purified.size+"/10　蓄力 "+state.energy+"/200":"魔剑 · 景天装备魔剑后可设置";
    preset.value=state.purified.size===2*complete(s).length?s.id:"";
    for (const el of faces) el.checked=state.purified.has(el.dataset.faceName);
    const amount=s.id===2224?-s.hp*(1+stats.rank*.5):-s.hp;
    const result=s.target===4?"敌全体 −"+amount+" 精":({2207:"我方解毒解控",2210:"我方武防速运提升",2218:"我方回复全部精",2221:"我方复活、回复精和神并解异常"})[s.id];
    find("small").textContent=result+"　·　"+stats.element+"属性　武 +"+stats.attack+"　·　普攻每次判定蓄力 +"+stats.sync;
  }
  preset.onchange=()=>{
    const spell=skills.find(s=>s.id===+preset.value);
    state.purified=new Set([...complete(spell)].flatMap(n=>sides.map(x=>n+x)));
    redraw();
  };
  for (const el of faces) el.onchange=()=>{
    if (el.checked) state.purified.add(el.dataset.faceName);
    else state.purified.delete(el.dataset.faceName);
    redraw();
  };
  energy.oninput=sync.oninput=()=>{
    if (energy.validity.valid) state.energy=+energy.value;
    if (sync.validity.valid) state.sword.sync=+sync.value;
    update();
  };
  find("#simSwordFull").onclick=()=>{energy.value=200;energy.oninput();};
  find("#simSwordPreview").onchange=e=>{state.preview=e.target.checked;};
  return update;
}

// flareblue3 is opaque additive art. Give it a real alpha channel before
// scaling so even a compositor using normal blending cannot draw a black tile.
export async function prepareSwordSpark(layer,src) {
  const image=new Image();
  image.src=src;
  try {
    await image.decode();
    if (!layer.isConnected) return;
    const canvas=document.createElement("canvas");
    canvas.width=image.naturalWidth;
    canvas.height=image.naturalHeight;
    const ctx=canvas.getContext("2d");
    ctx.drawImage(image,0,0);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),rgba=pixels.data;
    for (let i=0;i<rgba.length;i+=4) {
      const peak=Math.max(rgba[i],rgba[i+1],rgba[i+2]);
      // Remove faint DDS compression noise and undo the black matte.
      if (peak<=8) {rgba[i+3]=0;continue;}
      for (let j=i;j<i+3;j++) rgba[j]=rgba[j]*255/peak;
      rgba[i+3]*=(peak-8)/247;
    }
    ctx.putImageData(pixels,0,0);
    layer.style.setProperty("--spark","url("+canvas.toDataURL()+")");
  } catch (error) {
    console.warn("魔剑光点贴图处理失败，使用透明渐变",error);
  }
}

// Particle motion is in 800 x 600 HUD coordinates. Keep it off the battle RNG.
export function swordSpark(layer,card,a,now) {
  const energy=a.sword.energy;
  // Existing sparks fade independently of the next charge.
  card.stars??=[];
  const dt=(now-(card.lastFrame??now))/1000;
  card.lastFrame=now;
  card.stars=card.stars.filter(s=>{
    s.v-=dt*s.accel;
    s.y+=dt*s.v;
    s.light-=dt*100;
    if (s.light<=1 || s.y< -s.size-494) {
      s.el.remove();
      return false;
    }
    s.el.style.transform="translateY("+s.y+"px)";
    s.el.style.opacity=s.light/255;
    return true;
  });
  if (!a.hp || energy<.1 || now-card.lastSpark<=100) return;
  card.lastSpark=now;
  const rand=n=>crypto.getRandomValues(new Uint32Array(1))[0]%n;
  const size=energy/10,left=card.el.offsetLeft;
  for (let i=0;i<(swordReady(a)?2:1);i++) {
    const star=document.createElement("i");
    star.className="swordSpark";
    const x=left+15+rand(20)-size/2,y=56+rand(40)-size/2;
    star.style.cssText=`left:${x}px;top:0;transform:translateY(${y}px);width:${size}px;height:${size}px`;
    layer.append(star);
    card.stars.push({el:star,size,y,v:-10,accel:rand(size<19?50:100),light:250-rand(50)});
  }
}
