import {gameTime} from "./activity.js";
import {assetURL} from "./resources.js";
// SCE 76 returns 1 for a response before four active seconds, 0 on timeout.
// The real-time clock is independent of story speed, frame rate and auto text.
export function reactionTimer(game,line) {
  const frame=line.querySelector("#reaction"),label=line.querySelector("#reactionTime");
  for (const key of ["timebk","timep"]) {
    const src=assetURL("texture/"+game.pack+"/"+game.field["scene/"+key]);
    new Image().src=src;
    frame.style.setProperty("--"+key,"url("+src+")");
  }
  const duration=4000;
  let remaining=0,last=null;
  function update() {
    if (last!==null) {
      const now=gameTime();
      remaining=Math.max(0,remaining-(now-last));
      last=now;
    }
    frame.style.setProperty("--remaining",100*remaining/duration+"%");
    const text="限时 "+Math.ceil(remaining/1000)+" 秒";
    if (label.textContent!==text) label.textContent=text;
    return remaining>0;
  }
  function close() {
    last=null;
    frame.hidden=true;
    line.classList.remove("timed");
  }
  return {
    get active(){return !frame.hidden;},
    start(suspended) {
      remaining=duration;
      frame.hidden=false;
      line.classList.add("timed");
      last=suspended?null:gameTime();
      update();
    },
    suspend(off) {
      if (frame.hidden) return;
      update();
      last=off?null:gameTime();
    },
    update,close
  };
}

export function dialoguePages(text,timed=false) {
  const lines=text.replaceAll("\\n","\n").replace(/\n+$/,"").split("\n");
  const speaker=lines.length>1 && /^.+[：:]\s*$/.test(lines[0]) ? lines.shift().trimEnd().slice(0,-1) : "";
  const size=timed?lines.length:speaker?2:3;
  const pages=[];
  for(let i=0;i<lines.length;i+=size) pages.push(lines.slice(i,i+size).join("\n"));
  return {speaker,pages};
}
