import {gameTime} from "./activity.js";
import {changeFavor} from "./favor.js";
import {node,decorateFrame} from "./native-ui.js";
import {travelScreen,pictures} from "./travel-ui.js";
import {campScene} from "./camp-scene.js";

export function recovery(angle) {
  return angle<=180?0:angle<=270?30:angle<=318.6?50:angle<=354.2?75:angle<=359?100:0;
}

export function portraits(party,seed) {
  if (!party.some(id=>Number.isInteger(id) && id>=0 && id<=4)) throw Error("没有可宿营的队员");
  const result=[];
  while (result.length<4) {
    seed=(Math.imul(seed,214013)+2531011)>>>0;
    const actor=((seed>>>16)&32767)%5;
    if (party.includes(actor)) result.push(actor);
  }
  return result;
}

export function settle(game,state,faces,percent,play) {
  const t=game.camp.text;
  const same=faces.length===4 && faces.every(id=>id===faces[0]) && state.party.includes(faces[0])?faces[0]:-1;
  function heal(id) {
    const current=state.vitals(game,id),max=state.attributes(game,id)[0];
    current[0]=Math.min(max,current[0]+Math.floor(max*percent/100));
  }
  let bonus="";
  if (same===0 || same===4) {
    const current=state.vitals(game,same);
    state.attributes(game,same).slice(0,3).forEach((value,i)=>current[i]=value);
    bonus=t[64+same]+t[154]+"\n";
    play("wd003");
  } else if (same>=1) {
    heal(same);
    changeFavor(state,same,10,"四方四象枢");
    bonus=t[64+same]+t[155]+"+10\n";
    play("wa009");
  }
  for (const id of new Set(state.party)) heal(id);
  play("wd001");
  return bonus+t[185]+t[156]+t[14]+percent+"%";
}

export async function encamp(game,state,direction) {
  const ui=travelScreen(game,"四方四象枢");
  const {dialog,hud,play}=ui,party=[...state.party].sort((a,b)=>a-b);
  ui.busy=true;
  play("wa032");
  const canvas=node(hud,"canvas"),ctx=canvas.getContext("2d");
  canvas.width=800;canvas.height=600;
  let art,stage;
  try {
    const atlas=game.sprites["ui/gamemainui/communal/attframehead0"][0];
    [art,stage]=await Promise.all([pictures(ui,{...game.camp.images,atlas}),campScene(ui,game,party,direction)]);
  } catch(e) {ui.close();throw e;}
  const phase=name=>dialog.dataset.phase=name;
  phase("intro");
  let note,loop,faces,stopping=false,speed=0,angle=0,elapsed=0,last=gameTime(),pending=0;
  const draw=(key,x,y,w,h)=>{
    const img=art[key];
    ctx.drawImage(img,0,img.height-h,w,h,x,y,w,h);
  };
  function advance() {
    switch (dialog.dataset.phase) {
      case "intro":
        phase("prompt");elapsed=0;
        note=node(hud,"div","campNote");
        decorateFrame(game,node(note,"div","nativeFrame"),"note");
        node(note,"span","",game.camp.text[380]).style.position="relative";
        break;
      case "prompt":
        if (elapsed<.5) return;
        note.remove();
        phase("spin");loop=play("wa033",true);
        faces=portraits(party,gameTime());
        break;
      case "spin":
        if (speed>0) stopping=true;
        break;
      case "stats":
        if (elapsed>=.6) ui.close();
        break;
    }
  }
  dialog.onclick=advance;
  dialog.addEventListener("keydown",e=>{
    if (!ui.asking && ["Enter","Space","Escape"].includes(e.code)) {
      e.preventDefault();
      if (!e.repeat && (e.code!=="Escape" || dialog.dataset.phase==="prompt")) advance();
    }
  });
  function spin() {
    speed=Math.min(5,Math.max(0,speed+(stopping?-1:1)*.08*36.6/60));
    faces=portraits(party,gameTime());
    if (stopping && !speed) {
      loop.pause();
      faces=portraits(party,gameTime());
      phase("result");
      const message=settle(game,state,faces,recovery(360-angle),play);
      ui.ask(message,()=>{phase("stats");elapsed=0;});
    } else {
      angle-=speed;
      if (angle<0) angle=359;
    }
  }
  function statistics(id,i) {
    const x=i*202,current=state.vitals(game,id),max=state.attributes(game,id);
    draw("blancebk",x,0,193,256);
    const [,u,v,w,h,,height,flip]=game.sprites["ui/gamemainui/communal/attframehead"+id];
    ctx.save();
    ctx.translate(x+58,33+(flip?h:0));
    if (flip) ctx.scale(1,-1);
    ctx.drawImage(art.atlas,u,flip?height-v-h:v,w,h,0,0,w,h);
    ctx.restore();
    for (const [key,k,y] of [["jing",0,138],["shen",2,164]]) {
      const value=Math.min(current[k],Math.floor(elapsed*36*max[k]/70));
      const length=max[k]?70*value/max[k]:0;
      draw(key+"text",x+40,y-6,22,19);
      draw("barbk",x+56,y,76,12);
      if (length) draw(key+"progress",x+58,y+3,length,6);
      ctx.fillStyle="#51f7ee";ctx.font="14px serif";
      ctx.fillText(value+"/"+max[k],x+66,y-1);
    }
  }
  function frame(now) {
    now=gameTime(now);
    if (!dialog.open) return;
    const dt=Math.max(0,Math.min(.15,(now-last)/1000));
    last=now;elapsed+=dt;
    stage(dt);
    ctx.clearRect(0,0,800,600);
    if (dialog.dataset.phase==="intro") {
      draw("remark",125,172,550,256);
      ctx.fillStyle="#47f7ef";ctx.font="16px SimSun,serif";
      Array.from(game.camp.intro).forEach((ch,i)=>ctx.fillText(ch,193+i%25*16,238+Math.floor(i/25)*21));
    } else if (faces) {
      pending+=dt;
      while (pending>=1/60 && dialog.dataset.phase==="spin") {pending-=1/60;spin();}
      [[371,160],[201,329],[368,497],[543,329]].forEach(([x,y],i)=>draw("head"+faces[i],x,y,76,78));
      draw("turntable",200,160,418,418);
      ctx.save();ctx.translate(405,367);ctx.rotate(-angle*Math.PI/180);
      draw("pointer",-23,-96,46,192);ctx.restore();
      if (dialog.dataset.phase==="stats") party.forEach(statistics);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return ui.result;
}
