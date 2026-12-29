import {menuEffect} from "./ios-effects.js";
import {gameAudio} from "./activity.js";
import {assetURL} from "./resources.js";
import {node,question} from "./native-ui.js";
import {effectsVolume} from "./story-sound.js";

export function travelScreen(game,title,theme) {
  const dialog=node(document.fullscreenElement||document.body,"dialog","travelScreen");
  dialog.setAttribute("aria-label",title);
  const texture=id=>assetURL("texture/"+game.pack+"/"+id);
  dialog.style.cursor="url("+texture(game.field["cursor/jt"])+") 0 0, auto";
  const hud=node(dialog,"div","travelHUD"),audio=document.getElementById(location.hash==="#game"?"gameMusic":"audio");
  const resume=!audio.paused,voices=new Map();
  audio.pause();
  function play(name,loop=false) {
    if (name==="wa001" && !loop && menuEffect(name,()=>audio.muted?0:effectsVolume)) return;
    if (!voices.has(name)) voices.set(name,gameAudio(typeof name==="number"?assetURL("audio/"+name):assetURL("story/sound/"+name)));
    const v=voices.get(name);
    v.muted=audio.muted;v.volume=typeof name==="number"?audio.volume:effectsVolume;
    v.loop=loop;v.currentTime=0;v.play().catch(()=>{});
    return v;
  }
  if (theme!=null) play(theme,true);
  let resolve;
  const result=new Promise(r=>resolve=r);
  function close(target=null) {
    if (!dialog.open) return;
    // Same-city flights can finish on the confirmation frame. Let WA001 ring out.
    for (const [name,v] of voices) if (name!=="wa001") v.pause();
    dialog.close();dialog.remove();
    if (resume && !target) audio.play().catch(()=>{});
    resolve(target);
  }
  let cancel;
  function ask(text,yes,no) {
    const answer=action=>()=>{
      if (performance.now()<unlock) return;
      cancel=null;panel.remove();play("wa001");action();
    };
    const unlock=performance.now()+601;
    cancel=answer(no||yes);
    const panel=question(game,hud,text,answer(yes),no && cancel);
    panel.onclick=e=>e.stopPropagation();
  }
  dialog.onkeydown=e=>e.stopPropagation();
  dialog.oncancel=e=>{e.preventDefault();if (cancel) cancel();else if (!ui.busy) close();};
  dialog.oncontextmenu=e=>{e.preventDefault();if (cancel) cancel();else if (!ui.busy) close();};
  dialog.showModal();
  const ui={hud,dialog,texture,play,ask,close,result,busy:false,get asking(){return !!cancel;}};
  return ui;
}

export async function pictures(ui,images) {
  const output={};
  await Promise.all(Object.entries(images).map(async ([key,id])=>{
    const img=new Image();
    img.src=ui.texture(id);
    await img.decode();
    output[key]=img;
  }));
  return output;
}
