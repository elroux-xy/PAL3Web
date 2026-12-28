import {assetURL} from "./resources.js";
import {VitalProgress} from "./vital-progress.js";
import {poisonOf} from "./field-use.js";
import {poisonColors as tints} from "./combat-status.js";
import {grid} from "./campaign.js";

const $=id=>document.getElementById(id);
const frameOrder=[0,7,3,4,8,6,1,5,2];

// Each layer has its own origin. Keep the map north-up while the outer ring
// follows the camera and the arrow follows the actor.
function terrainMap(layer,maze) {
  const {w,h}=layer,values=atob(layer.distance);
  const canvas=document.createElement("canvas");
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext("2d"),pixels=ctx.createImageData(w,h);
  for (let i=0;i<values.length;i++) {
    const d=values.charCodeAt(i);
    if (d===0) pixels.data.set([0,128,128,200],4*i);
    else pixels.data.set([255,128,0,156],4*i);
  }
  if (!maze) ctx.putImageData(pixels,0,0);
  return {canvas,reveal(x,y) {
    if (maze) ctx.putImageData(pixels,0,0,x-16,y-16,33,33);
  }};
}

function drawMap(ctx,art,map,x,y,angle,progress) {
  const size=Math.round(182*(.5-.5*Math.cos(Math.PI*progress)));
  ctx.clearRect(0,0,182,182);
  if (!size) return;
  const edge=Math.min(32,size/2),pos=[0,edge,size-edge],len=[edge,size-2*edge,edge];
  const top=182-size;
  for (let i=0;i<9;i++) {
    const a=i%3,b=Math.floor(i/3);
    ctx.drawImage(art["flex/map"+frameOrder[i]],pos[a],top+pos[b],len[a],len[b]);
  }
  const width=size-10,height=size-15;
  if (height<=0) return;
  ctx.save();
  ctx.beginPath();ctx.rect(5,top+10,width,height);ctx.clip();
  ctx.translate(size/2,top+10+height/2);
  const span=.4*map.width;
  ctx.drawImage(map,x-span/2,y-span/2,span,span,-width/2,-height/2,width,height);
  if (progress===1) {
    ctx.rotate(-angle);
    ctx.drawImage(art["scene/role"],-8,-7);
  }
  ctx.restore();
}

// All the standalone TGA sheets include transparent padding above the image.
const poisonColors=tints.map(hex=>hex.match(/../g).map(x=>parseInt(x,16)));
const tinted=new WeakMap();
function portrait(ctx,art,id,frame,hp,mp,poison) {
  ctx.clearRect(0,0,71,90);
  ctx.drawImage(art["scene/face/bk"],0,-38);
  const image=art["scene/face/face"+id+"/face0"+frame];
  if (poison!=null && tinted.get(image)?.poison!==poison) {
    const temp=document.createElement("canvas");
    temp.width=image.width;temp.height=image.height;
    const tint=temp.getContext("2d"),color=poisonColors[poison];
    tint.drawImage(image,0,0);
    const pixels=tint.getImageData(0,0,temp.width,temp.height);
    for (let i=0;i<pixels.data.length;i+=4)
      for (let c=0;c<3;c++) pixels.data[i+c]*=color[c]/255;
    tint.putImageData(pixels,0,0);
    tinted.set(image,{poison,temp});
  }
  ctx.drawImage(poison==null?image:tinted.get(image).temp,16,-1);
  function bar(name,ratio,top,sign) {
    if (!ratio) return;
    ctx.save();
    if (ratio<1) {
      ctx.beginPath();ctx.moveTo(41,42);
      const angle=sign>0?ratio*1.84:.19+ratio*1.77;
      ctx.arc(41,42,65,Math.PI,Math.PI+sign*angle,sign<0);
      ctx.closePath();ctx.clip();
    }
    ctx.drawImage(art["scene/face/"+name],5,top);
    ctx.restore();
  }
  // FieldControlView maps the upper mp texture to health and lower hp to magic.
  bar("mp",hp,-22,1);
  bar("hp",mp,13,-1);
}

const faceFrame=el=>el.matches(":active")?2:el.matches(":hover,:focus-visible")?1:0;

// FieldControlView order and colors. These are timed field effects, not
// battle states. Use the existing timer so pausing and loading stay in sync.
const badges=[[6405,"紫幽诱敌","#ee984a"],[6403,"极目探敌","#6ad6ee"],
  [6406,"神炼经验","#fad466"],[6402,"辟邪避敌","#82e09a"],[6404,"退魔驱敌","#b6a8f4"]];
function fieldBadges(head) {
  const root=head.querySelector(".fieldEffects")??document.createElement("span");
  root.replaceChildren();
  root.className="fieldEffects";
  head.append(root);
  const entries=badges.map(([id,label,color])=>{
    const el=document.createElement("span");
    el.style.borderLeftColor=color;
    root.append(el);
    return {id,el,label,seconds:-1};
  });
  return effects=>{
    for (const entry of entries) {
      const left=effects.get(entry.id)??0,seconds=Math.ceil(left/1000);
      if (entry.seconds===seconds) continue;
      entry.seconds=seconds;
      entry.el.hidden=!seconds;
      entry.el.textContent=seconds?entry.label+" "+seconds+"s":"";
      entry.el.style.opacity=.15+.85*Math.min(1,left/60000);
    }
  };
}

function animatedPortrait(game,head,art,suffix="") {
  const drawBadges=fieldBadges(head);
  const ctx=head.firstElementChild.getContext("2d");
  let member,max,hp,mp,last;
  function update(state,id) {
    drawBadges(state.effects);
    const now=performance.now(),values=state.vitals(game,id);
    if (member!==state.members[id]) {
      member=state.members[id];
      hp=new VitalProgress();
      mp=new VitalProgress();
      max=last=null;
    }
    max??=state.attributes(game,id);
    hp.set(values[0],max[0],now);
    mp.set(values[2],max[2],now);
    hp.advance(now);
    mp.advance(now);
    const poison=poisonOf(member),frame=faceFrame(head);
    if (last && last.frame===frame && last.poison===poison && last.health===hp.ratio && last.magic===mp.ratio &&
        last.maxHp===hp.max && last.maxMp===mp.max) return;
    last={frame,poison,health:hp.ratio,magic:mp.ratio,maxHp:hp.max,maxMp:mp.max};
    portrait(ctx,art,id,frame,hp.ratio,mp.ratio,poison);
    head.title=game.heroes[id].name+" · 精 "+hp.value+"/"+hp.max+" · 神 "+mp.value+"/"+mp.max+suffix;
  }
  update.invalidate=()=>{max=null;};
  update.reset=()=>{member=null;};
  return update;
}

export function explorerPortrait(game,head) {
  const art={},draw=animatedPortrait(game,head,art);
  let ready=false;
  Promise.all(Object.entries(game.field).filter(([key])=>key.startsWith("scene/face/")).map(([key,index])=>{
    const img=art[key]=new Image();
    img.src=assetURL("texture/"+game.pack+"/"+index);
    return img.decode();
  })).then(()=>{ready=true;});
  const update=(state,id)=>{if (ready) draw(state,id);};
  update.invalidate=draw.invalidate;
  return update;
}

export function fieldHud(game) {
  const hint=$("jumpHint"),arrow=hint.getContext("2d");
  let phase=0,lastArrow,lastYaw,lastFace,lastHeading;
  const head=$("partyHead"),map=$("fieldMap"),sheet=$("mapSheet"),button=$("compass");
  const compass=button.firstElementChild.getContext("2d");
  const ctx=sheet.getContext("2d"),art={};
  const drawPortrait=animatedPortrait(game,head,art," · 队伍菜单（Esc）");
  let ready=false,elapsed=0,currentLayer,lastTile,terrain;
  const maps=new WeakMap();
  const images=Object.entries(game.field??{}).map(([key,index])=>{
    const img=art[key]=new Image();
    img.src=assetURL("texture/"+game.pack+"/"+index);
    const cursor={"cursor/jt":"sword","cursor/sb_n":"check","cursor/sb_s":"talk"}[key];
    if (cursor) $("story").style.setProperty("--"+cursor,"url("+img.src+") 0 0, auto");
    return img.decode();
  });
  Promise.all(images).then(()=>{ready=!!game.field;}).catch(e=>console.error("场景界面贴图加载失败",e));
  function expand(on) {
    elapsed=0;sheet.hidden=!on;
    button.setAttribute("aria-expanded",String(on));
    ctx.clearRect(0,0,182,182);
  }
  button.onclick=()=>{
    expand(sheet.hidden);
    $("storyCanvas").focus({preventScroll:true});
  };
  function hide() {
    head.hidden=map.hidden=hint.hidden=true;
    drawPortrait.invalidate();
  }
  function update(state,id,info,layer,actor,yaw,dt,camera,canJump) {
    if (!ready || game.error) return;
    const hideJump=!canJump;
    if (hint.hidden!==hideJump) hint.hidden=hideJump;
    if (canJump) {
      const p=actor.position.clone();
      p.y+=78;
      p.project(camera);
      hint.style.left=(1+p.x)*50+"%";
      hint.style.top=(1-p.y)*50+"%";
      if (lastArrow!==Math.floor(phase)) {
        lastArrow=Math.floor(phase);
        arrow.clearRect(0,0,hint.width,hint.height);
        arrow.drawImage(art["scene/tiao"+lastArrow],0,0);
      }
      phase=(phase+dt*4)%4;
    } else phase=0;
    if (head.hidden) head.hidden=false;
    drawPortrait(state,id);
    map.hidden=info.indoor || !layer.distance;
    if (map.hidden) return;
    const face=faceFrame(button);
    if (lastYaw!==yaw || lastFace!==face) {
      lastYaw=yaw;lastFace=face;
      compass.clearRect(0,0,68,70);
      compass.drawImage(art["scene/map/base"],0,38);
      compass.save();
      compass.translate(34,35);
      compass.rotate(-yaw*Math.PI/180);
      compass.drawImage(art["scene/map/compass"],-29,-35);
      compass.restore();
      compass.drawImage(art["scene/map/probe"+face],4,1);
    }
    if (layer!==currentLayer) {
      currentLayer=layer;lastTile=null;
      if (!maps.has(layer)) maps.set(layer,terrainMap(layer,info.maze));
      terrain=maps.get(layer);
    }
    const [x,y]=grid(layer,actor.position),tile=x+y*layer.w;
    const changed=tile!==lastTile;
    if (changed) {
      terrain.reveal(x,y);
      lastTile=tile;
    }
    if (sheet.hidden || elapsed>=1.15 && !changed && actor.rotation.y===lastHeading) return;
    lastHeading=actor.rotation.y;
    elapsed=Math.min(1.15,elapsed+dt);
    drawMap(ctx,art,terrain.canvas,x,y,actor.rotation.y,elapsed/1.15);
  }
  return {hide,update,invalidate:drawPortrait.invalidate,reset(){hide();drawPortrait.reset();expand(false);}};
}
