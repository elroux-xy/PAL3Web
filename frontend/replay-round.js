import {suspended,watchRenderer} from "./activity.js";
import * as THREE from "three";
import {actorFactory} from "./story-actors.js";
import {node} from "./native-ui.js";
import {caveRound} from "./replay-cave.js";
import {skiRound} from "./replay-ski.js";

// Title and story share the renderer and controls. Only the caller can grant rewards.
export async function playRound({api,panel,game,music,signal,status,dialog,story=false,paused=()=>false,data},choice,hint) {
  data??=await api(choice===0?"title/cave":"title/ski");
  if (signal.aborted) return;
  const actor=await actorFactory(api,{pack:game.pack,skins:{},actions:data.actions});
  if (signal.aborted) return;
  const camera=new THREE.PerspectiveCamera(30,1,5,6000);
  const round=await (choice===0?caveRound:skiRound)({api,actor,data,camera,game,signal,story});
  if (signal.aborted) {round?.dispose();return;}
  const renderer=new THREE.WebGLRenderer({antialias:true});
  const canvas=renderer.domElement;
  canvas.className="roundCanvas";
  dialog.prepend(canvas);
  const unwatch=watchRenderer(renderer,()=>renderer.render(round.scene,camera));
  const resize=new ResizeObserver(()=>{
    const {clientWidth:w,clientHeight:h}=dialog;
    if (!w || !h) return;
    renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
  });
  resize.observe(dialog);
  try {
    // M18/1001 already selected PI29. Only the standalone replay uses the
    // cave's default scene music.
    if (!story || choice!==0) music(choice===0?data.room.song:"PI24");
    status.remove();
    return await panel.open(ui=>{
      const {root,note,clear,finish,prompt}=ui;
      root.classList.add("replayHUD");
      const keys=new Set(),events=new AbortController();
      const listen=(el,name,fn)=>el.addEventListener(name,fn,{signal:events.signal});
      let running=false,last=performance.now(),frame,step,finished=false;
      function quit() {
        if (finished) return finish();
        running=false;keys.clear();round.release?.();
        prompt("真的要退出游戏吗？",()=>finish({won:false,items:[]}),begin);
      }
      function begin() {
        clear(quit);
        root.oncontextmenu=null;
        step=round.bind(ui);
        running=true;last=performance.now();
        dialog.focus({preventScroll:true});
      }
      function settle(text,w,h,outcome) {
        const accept=()=>finish(outcome);
        running=false;finished=true;clear(accept,accept);
        const el=note(text,accept,w,h);
        el.classList.add("roundResult");
        el.style.top=(300-h/2)+"px";
        canvas.hidden=true;
      }
      listen(document,"keydown",e=>{
        if (!running || paused() || !["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","KeyW","KeyA","KeyS","KeyD","Space","KeyE"].includes(e.code)) return;
        e.preventDefault();e.stopPropagation();
        keys.add(e.code);
        if (!e.repeat) round.key?.(e.code);
      });
      listen(document,"keyup",e=>keys.delete(e.code));
      listen(document,"pal3activity",()=>{keys.clear();round.release?.();last=performance.now();});
      listen(window,"blur",()=>{keys.clear();round.release?.();});
      // The canvas and the scaled HUD are siblings. Right clicks may target either.
      listen(dialog,"contextmenu",e=>e.preventDefault());
      if (round.wheel) listen(dialog,"wheel",e=>{if (running) round.wheel(e,canvas);});
      listen(dialog,"pointerdown",e=>{
        if (!running || e.target.closest("button")) return;
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        round.press(e,canvas);
      });
      listen(dialog,"pointermove",e=>{if (running) round.move?.(e,canvas);});
      for (const event of ["pointerup","pointercancel"]) listen(dialog,event,()=>round.release?.());
      function animate(now) {
        const dt=Math.max(0,Math.min(.25,(now-last)/1000));
        last=now;
        if (paused() || suspended) {
          keys.clear();round.release?.();
        } else if (running) {
          step(dt,keys,settle);
          if (!finished) renderer.render(round.scene,camera);
        }
        if (!finished) frame=requestAnimationFrame(animate);
      }
      if (choice===0) begin();
      else {
        renderer.setSize(dialog.clientWidth,dialog.clientHeight,false);
        camera.aspect=dialog.clientWidth/dialog.clientHeight;
        camera.updateProjectionMatrix();
        renderer.render(round.scene,camera);
        root.classList.add("skiIntro");
        const el=note(hint,begin,428,128);
        el.classList.add("skiInstructions");
      }
      frame=requestAnimationFrame(animate);
      return ()=>{finished=true;cancelAnimationFrame(frame);events.abort();};
    });
  } finally {
    unwatch();resize.disconnect();round.dispose();renderer.dispose();renderer.forceContextLoss();canvas.remove();
  }
}
