import {suspended,gameAudio} from "./activity.js";
import {art,button,decorateFrame,node} from "./native-ui.js";
import {assetURL} from "./resources.js";
import {effectsVolume} from "./story-sound.js";
import {limit} from "./pawnshop.js";

// Logical board is 800x600, +Y up. The hand's contact area is asymmetric.
const clamp=(n,max)=>Math.max(-max,Math.min(max,n));
const radius=24;
export class FlyRound {
  constructor(health,random=Math.random) {
    this.random=random;
    this.cost=health>0?Math.max(1,Math.floor(health/100)):0;
    this.killed=this.money=0;
    this.settled=this.finished=false;
    const count=random()<.1?3:1;
    this.flies=Array.from({length:count},(_,i)=>{
      const gold=count===3 && !i;
      return {gold,x:0,y:0,tx:0,ty:0,edges:0,angle:0,
        speed:(.2+Math.floor(random()*12)/10)*(gold?1.6:1),
        reward:gold?100+Math.floor(random()*100):1+Math.floor(random()*20)};
    });
  }
  swat(x,y) {
    if (this.finished) return;
    for (const f of this.flies) {
      if (f.dead || f.gone || f.x+radius<=x-32 || f.x-radius>=x+13 ||
          f.y+radius<=y-16 || f.y-radius>=y+29) continue;
      f.dead=true;f.speed=.3;
    }
  }
  tick(dt) {
    if (this.finished) return;
    for (const f of this.flies) {
      if (f.gone) continue;
      if (f.dead) {
        f.y-=f.speed*60*dt;
        f.speed+=.01*60*dt;
        if (f.y<=-244) {f.gone=true;this.money+=f.reward;this.killed++;}
        continue;
      }
      if (Math.hypot(f.tx-f.x,f.ty-f.y)<2) {
        f.tx=this.random()*800-400;
        f.ty=this.random()*600-300;
      }
      const step=f.speed*60*dt,dx=f.tx-f.x,dy=f.ty-f.y;
      const vx=clamp(dx,step),vy=clamp(dy,step);
      f.x+=vx;f.y+=vy;
      if (vx || vy) f.angle=Math.atan2(vx,vy);
      if (Math.abs(dx)<=step || Math.abs(dy)<=step) {f.tx=f.x;f.ty=f.y;}
      if (vx>0 && f.x>372 || vx<0 && f.x<=-372 || vy>0 && f.y>=272 || vy<0 && f.y<=-272) {
        f.tx=f.ty=0;
        if (++f.edges===2) f.gone=true;
        else {f.x=clamp(f.x,372);f.y=clamp(f.y,272);}
      }
    }
    this.finished=this.flies.every(f=>f.gone);
  }
  settle(state,game,discard=false) {
    if (this.settled) return true;
    this.finished=true;
    if (!discard && state.money+this.money>limit) return false;
    if (!discard) state.money+=this.money;
    const vital=state.vitals(game,0);
    if (vital[0]>0) vital[0]=Math.max(1,vital[0]-this.cost);
    this.settled=true;
    return true;
  }
}

export function flyGame(host,game,state,play) {
  const round=new FlyRound(state.vitals(game,0)[0]);
  const dialog=node(host,"dialog","flyGame");
  dialog.setAttribute("aria-label","打苍蝇");
  const surface=node(dialog,"div","flySurface"),board=node(surface,"div","flyBoard");
  function sprite(parent,name) {
    return art(game,parent,"subgame/killflyer/"+name);
  }
  const swarm=round.flies.map(f=>{
    const el=node(board,"span",f.gold?"flyBug gold":"flyBug");
    el.style.width=el.style.height=2*radius+"px";
    sprite(el,f.gold?"flyer_gold":"flyer_nor");
    return el;
  });
  const cost=node(board,"span","flyCost","精减少 "+round.cost);
  const hand=node(board,"span","flyHand");
  sprite(hand,"kill");sprite(hand,"kill_pa");
  const controls=node(dialog,"div","flyControls");
  node(controls,"span","","点按挥拍 · 方向键移动 · 空格拍打");
  const confirm=button(controls,"挥拍",()=>swat());
  const leave=button(controls,"离开",()=>close());
  const buzz=gameAudio(assetURL("story/sound/wa039"));
  const master=document.getElementById(location.hash==="#game"?"gameMusic":"audio");
  const volume=()=>{buzz.volume=effectsVolume;buzz.muted=master.muted;};
  master.addEventListener("volumechange",volume);
  volume();buzz.loop=true;
  window.addEventListener("pal3effects",volume);
  const keys=new Set();
  let x=0,y=0,last,elapsed=0,pressed=0,resultTime=0,frame,result,overflow=false;
  const resize=new ResizeObserver(()=>{board.style.transform="scale("+surface.clientWidth/800+")";});
  resize.observe(surface);
  function close() {
    if (!dialog.open) return;
    if (!round.settle(state,game,overflow)) {finish();return;}
    dialog.close();
  }
  function finish() {
    if (result) return;
    buzz.pause();hand.hidden=cost.hidden=true;
    overflow=!round.settle(state,game);
    result=node(board,"div","flyResult");
    decorateFrame(game,node(result,"span","nativeFrame"),"note");
    node(result,"span","noteText",game.fly.killed+" "+round.killed+" 只\n"+game.fly.money+" "+round.money);
    confirm.textContent="继续";
    confirm.disabled=true;
    if (overflow) {
      controls.firstChild.textContent="金钱已满";
      leave.textContent="放弃奖励并离开";
    }
  }
  function swat() {
    if (result) {if (resultTime>.5 && !overflow) close();return;}
    round.swat(x,y);pressed=.1;hand.hidden=false;
    play("wa040");
    if (round.flies.every(f=>f.dead || f.gone)) buzz.pause();
  }
  function point(e) {
    const bounds=surface.getBoundingClientRect();
    x=(e.clientX-bounds.left)*800/bounds.width-400;
    y=300-(e.clientY-bounds.top)*600/bounds.height;
    if (!result) hand.hidden=false;
  }
  surface.onpointermove=point;
  surface.onpointerleave=()=>{hand.hidden=true;};
  surface.onpointerdown=e=>{if (e.button===0) {e.preventDefault();point(e);swat();}};
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if (e.code==="Escape") {e.preventDefault();if (!e.repeat) close();}
    else if (e.code.startsWith("Arrow")) {e.preventDefault();keys.add(e.code);}
    else if (["Space","Enter"].includes(e.code) && e.target!==leave) {
      e.preventDefault();if (!e.repeat) swat();
    }
  };
  dialog.onkeyup=e=>{keys.delete(e.code);e.stopPropagation();};
  dialog.oncancel=e=>{e.preventDefault();close();};
  function visibility() {
    keys.clear();last=null;
    pressed=0;
  }
  document.addEventListener("pal3activity",visibility);
  function animate(now) {
    if (!dialog.open) return;
    if (suspended) {frame=requestAnimationFrame(animate);return;}
    const dt=last?Math.min(.1,(now-last)/1000):0;
    last=now;
    if (result) {
      resultTime+=dt;
      confirm.disabled=overflow || resultTime<=.5;
    } else {
      elapsed+=dt;
      if (keys.size) {
        hand.hidden=false;
        x=clamp(x+280*dt*(keys.has("ArrowRight")-keys.has("ArrowLeft")),400);
        y=clamp(y+280*dt*(keys.has("ArrowUp")-keys.has("ArrowDown")),300);
      }
      cost.hidden=!round.cost || elapsed>2.2;
      hand.style.transform="translate("+(368+x)+"px,"+(271-y)+"px)";
      hand.classList.toggle("pressed",pressed>0);
      pressed-=dt;
      round.tick(dt);
      round.flies.forEach((f,i)=>{
        const el=swarm[i];
        el.hidden=!!f.gone;
        if (f.dead && !el.dataset.dead) {
          el.dataset.dead="1";el.replaceChildren();sprite(el,"flyerdie");
        }
        el.style.transform="translate("+(400-radius+f.x)+"px,"+(300-radius-f.y)+"px) rotate("+f.angle+"rad)";
      });
      if (!buzz.paused && round.flies.every(f=>f.dead || f.gone)) buzz.pause();
      if (round.finished) finish();
    }
    frame=requestAnimationFrame(animate);
  }
  dialog.showModal();
  buzz.play().catch(()=>{});
  frame=requestAnimationFrame(animate);
  return new Promise(resolve=>{
    dialog.onclose=()=>{
      cancelAnimationFrame(frame);
      document.removeEventListener("pal3activity",visibility);
      window.removeEventListener("pal3effects",volume);
      master.removeEventListener("volumechange",volume);
      buzz.pause();resize.disconnect();dialog.remove();resolve();
    };
  });
}
