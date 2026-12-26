import {Source} from "three";

// Times are seconds from entry, a side change or a successful purification.
// Keep the tip fixed at the foot of the 184 x 365 viewport during the flight.
const tau=Math.PI*2;
const clamp=t=>Math.max(0,Math.min(1,t));

function glow(color,core) {
  const tile=document.createElement("canvas");
  tile.width=tile.height=64;
  const ctx=tile.getContext("2d"),g=ctx.createRadialGradient(32,32,0,32,32,32);
  g.addColorStop(0,core);
  g.addColorStop(.34,color+"a0");
  g.addColorStop(1,color+"00");
  ctx.fillStyle=g;
  ctx.fillRect(0,0,64,64);
  return tile;
}

const orange=glow("#ff6a24","#ffdc81"),green=glow("#32ff7c","#b1ffdc");
const idleMaps=[glow("#8d41e4","#e2acff"),glow("#ff9d52","#fff1a2")];

function effects(ctx,elapsed,mode,side) {
  const burst=mode==="purify";
  const sweep=elapsed-(mode==="enter"?2.29:0);
  const idle=elapsed-(mode==="enter"?4.46:mode==="flip"?1.23:0);
  ctx.save();
  ctx.scale(ctx.canvas.width/184,ctx.canvas.height/365);
  ctx.globalCompositeOperation="lighter";
  function dot(map,x,y,r,alpha,stretch=1) {
    ctx.globalAlpha=clamp(alpha);
    ctx.drawImage(map,x-r*stretch,y-r,2*r*stretch,2*r);
  }
  // The stacked trails travel up the blade only once. Their spacing expands
  // as they leave the tip. The final trails fade over the hilt.
  if (mode!=="back" && sweep>=0 && sweep<1.95) {
    for (let row=0;row<7;row++) {
      const t=(sweep-row*.105)/1.32;
      if (t<=0 || t>=1) continue;
      const y=346-342*t**1.34,alpha=clamp((1-t)*2.5)*(1-row*.07);
      for (let i=0;i<9;i++) {
        const a=i*tau/9+row*1.6+sweep*8+(burst?0.48*Math.sin(row+i*3):0);
        const x=92+(29+23*clamp(t*5))*Math.cos(a);
        const h=y+3*Math.sin(a)+(burst?10*Math.cos(i*5+row*3):0);
        if (burst) {
          dot(green,x,h,14,alpha*.73);
          for (const angle of [a,a+Math.PI/2]) {
            ctx.save();ctx.translate(x,h);ctx.rotate(angle);
            dot(green,0,0,2.2,alpha,6);ctx.restore();
          }
        } else dot(orange,x,h,12,alpha*(.93+.27*Math.sin(a)),1.55);
      }
    }
  }
  // Emit for a short period, let the last particles drift clear, then pause.
  const cycle=idle%3.8;
  if (idle>=0) for (let i=0;i<54;i++) {
    const t=(cycle-i*.033)/1.32;
    if (t<0 || t>1) continue;
    const a=i*2.4+t*2.8;
    const x=92+Math.sin(a)*(28+28*t);
    const y=347-t*(81+39*Math.cos(1.7*i))-7*Math.sin(i);
    dot(idleMaps[side],x,y,10+t*7,clamp(t*9)*(1-t)*.92);
  }
  ctx.restore();
  return idle>=0 && cycle<3.07;
}

// J131 is blank. J131DST holds a vertical strip with the hilt at the bottom
// of the TGA. Repaint only when crossing an edge or revealing new lettering.
function inscriptions(mesh,canvas) {
  const original=mesh.material.map,strip=original.userData.strip;
  const surface=document.createElement("canvas");
  surface.width=512;surface.height=256;
  const ctx=surface.getContext("2d");
  const material=mesh.material=mesh.material.clone();
  const map=material.map=original.clone();
  map.source=new Source(surface);
  let previous=-1;
  return {
    update(side,opacity) {
      const level=Number(canvas.dataset.runes[side]);
      const height=[0,40,63,86,109,132][level];
      const key=height*256+Math.round(opacity*255);
      if (previous===key) return;
      previous=key;
      ctx.clearRect(0,0,512,256);
      ctx.drawImage(original.image,0,0);
      if (height) {
        ctx.globalAlpha=opacity;
        for (const x of [0,256]) ctx.drawImage(strip,40,255-height,30,height,x+113,155-height*.875,30,height*.875);
        ctx.globalAlpha=1;
      }
      map.needsUpdate=true;
      canvas.dataset.visibleRunes=level;
    },
    dispose() {map.dispose();material.dispose();}
  };
}

export function swordMotion(canvas,pivot,camera,reduced) {
  const runes=inscriptions(pivot.children[0].children[0],canvas);
  const distance=camera.position.z;
  let mode=canvas.dataset.entry||"enter",start=performance.now();
  let angle=Number(canvas.dataset.yaw)||0,from=angle,remaining=0;
  function flip(event) {
    from=pivot.rotation.y%tau;
    remaining=-pivot.position.z/(distance*9);
    angle=event.detail;
    mode="flip";start=performance.now();
  }
  canvas.addEventListener("turnblade",flip);
  function move(now) {
    const s=reduced?10:Math.max(0,(now-start)/1000);
    const arrival=mode==="enter",flight=arrival?clamp(1-s/1.7):remaining*clamp(1-s/1.23);
    const turning=mode==="flip"?s<1.23:arrival && s<3.94;
    pivot.position.z=-distance*9*flight;
    pivot.position.y=-9*flight;
    if (arrival) {
      // Two fast revolutions, another half turn, then a slower half turn.
      pivot.rotation.y=angle+tau*2*flight+Math.PI*(clamp((2.29-s)/.59)+clamp((3.94-s)/1.65));
    } else if (mode==="flip") {
      pivot.rotation.y=from+(angle-from)*clamp(s/1.23);
    } else pivot.rotation.y=angle;
    const side=Math.cos(pivot.rotation.y)<0?1:0;
    runes.update(side,mode==="purify"?clamp(s/0.68):1);
    const phase=flight?"approach":turning?"turn":"landed";
    if (canvas.dataset.flight!==phase) canvas.dataset.flight=phase;
    return {seconds:s,still:phase==="landed" && (mode!=="purify" || s>=.68)};
  }
  function draw(ctx,s) {
    const lit=!reduced && effects(ctx,s,mode,angle?1:0);
    const sweep=s-(mode==="enter"?2.29:0);
    const status=reduced?"none":mode!=="back" && sweep>=0 && sweep<1.95?
      (mode==="purify"?"green":"gold"):lit?(angle?"amber":"purple"):"none";
    if (canvas.dataset.effect!==status) canvas.dataset.effect=status;
  }
  return {move,draw,dispose(){runes.dispose();canvas.removeEventListener("turnblade",flip);}};
}
