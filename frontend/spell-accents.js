// PAL3 FlexEff presentation only. The owner supplies its scaled time and
// already resolved origin. No separate timer, damage, sound or scene task.
import {Vector3} from "three";
import {graphics} from "./graphics.js";
import {pressure} from "./render-scale.js";

import {storyPlan} from "./story-rituals.js";
import {artPlan} from "./combat-arts.js";
import {battleLink} from "./spell-catalog.js";
import {elementBrush} from "./spell-elements.js";

export function accentPlan(context,ability,group) {
  if(graphics("spells")!=="enhanced") return;
  const story=context==="story" && ability===undefined && [368,369].includes(group.id) && group.origin==="source";
  if(!story && context==="story" && ability===undefined && group.origin==="source") return storyPlan(group);
  const link=context==="battle" && battleLink(ability,group);
  if(!story && !link) return context==="battle"?artPlan(ability,group):undefined;
  if(link && link.motif!=="thunder") {
    // Several short original callbacks (including 367, 352, 353 and 292)
    // have already ended when work is due. Only the new paint may linger.
    const peak=Math.round(group.work*1000);
    const start=Math.max(0,Math.min(...group.nodes.flatMap(n=>n.tasks.map(t=>t.at)))*1000);
    if(!(start<peak && peak<10000)) return;
    const slow=["revive","heal","cleanse"].includes(link.motif);
    // Stacked additive sheets in 星沉地动 and the ward otherwise wash
    // out the silhouette. Leave opaque models and glyph depths alone.
    const weight=group.id===480?.32:group.id===319?.37:slow?.68:.56;
    return {...link,start,peak,end:peak+(slow?840:620),draw:elementBrush,weight,shared:true};
  }
  const shocks=group.nodes.filter(n=>n.kind==="shock" && n.additive && !n.overlay);
  if(!shocks.length || shocks.length>14 || shocks.some(n=>n.map!==shocks[0].map ||
      !Number.isFinite(n.tasks[0]?.at) || !n.pos.every(Number.isFinite))) return;
  // The scene command has no battle work field. Use Unity's visual peak
  // rule against the retail task span. Never lengthen the original job.
  const peak=context==="battle"?group.work*1000:Math.min(1500,group.taskEnd/2);
  // Enemy 219 works at 1500 ms, before the native 372 shock at 1800.
  const first=Math.min(...shocks.map(n=>n.tasks[0].at))*1000;
  const start=group.id===372?Math.min(first,peak-460):first;
  if(!(peak>start && peak<group.taskEnd)) return;
  const area=[369,370,371].includes(group.id);
  const anchors=area?shocks.slice(0,6):[shocks.find(n=>n.pos.every(x=>x===0))??shocks[0]];
  return {group:group.id,motif:"thunder",weight:story?.23:area?.32:.38,start,peak,end:Math.min(group.taskEnd,peak+540),
    layer:shocks[0],anchors,draw:lightning};
}

const clamp=x=>Math.max(0,Math.min(1,x));
// Coordinate noise is repeatable at any frame, including after a pause.
// The game and its original emitter keep their own random sequences.
const noise=k=>Math.sin(k*91.733+1.47)*.68+Math.cos(k*13.79)*.32;

function lightning(plan,root,camera,lights,renderer) {
  const area=plan.anchors.length>1;
  const fire=plan.group===371;
  const blue=fire?[1,.31,.06]:area?[.17,.53,1]:[.41,.27,1];
  const right=new Vector3(),up=new Vector3(),p=new Vector3(),q=new Vector3();
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),d=new Vector3();
  const ink=[0,0,0,0],branch=new Vector3(),fork=new Vector3();
  const channels=plan.anchors.map((node,i)=>{
    const ground=new Vector3(...node.pos);
    ground.y+=1.5;
    return {ground,seed:node.pos[0]+37*i+3,delay:plan.group===372?0:node.tasks[0].at*1000-plan.start,
      light:lights.pulse(root,ground.clone().setY(23),blue,area?121:100)};
  });
  function stroke(batch,from,to,axis,width,alpha,mode=1) {
    a.copy(from).addScaledVector(axis,-width);b.copy(from).addScaledVector(axis,width);
    c.copy(to).addScaledVector(axis,width);d.copy(to).addScaledVector(axis,-width);
    ink[3]=alpha;
    batch.accent(a,b,c,d,ink,mode);
  }
  function ring(batch,ground,radius,alpha) {
    const point=(out,i,r)=>out.set(ground.x+Math.cos(i)*r,ground.y,ground.z+Math.sin(i)*r);
    ink[3]=alpha;
    for(let j=0;j<24;j++) {
      const u=j*Math.PI/12,v=(j+1)*Math.PI/12;
      batch.accent(point(a,u,radius-3),point(b,u,radius+3),point(c,v,radius+3),point(d,v,radius-3),ink,1);
    }
  }
  function draw(batch,ms) {
    const level=pressure(renderer);
    right.set(1,0,0).applyQuaternion(camera.quaternion);
    up.set(0,1,0).applyQuaternion(camera.quaternion);
    for(const [i,{ground,light,seed,delay}] of channels.entries()) {
      const time=ms-plan.start-delay;
      const dt=ms-plan.peak;
      const gather=clamp(time/Math.max(1,plan.peak-plan.start-delay));
      const fade=clamp((plan.end-ms)/300);
      const strike=Math.exp(-Math.abs(dt)/(dt<0?68:124));
      const echo=.4*Math.exp(-Math.abs(dt-185)/58);
      const energy=fade*(gather*.2+strike+echo);
      const hidden=time<=0 || energy<.01 || level>=2 && i%2;
      light.set(hidden || level>=3?0:energy*(area?.14:.2));
      if(hidden) continue;
      ink[0]=blue[0];ink[1]=blue[1];ink[2]=blue[2];
      // A stepped leader reaches the ground just before the damage cue.
      const height=area?144:168,tip=height*.64*(1-clamp(gather*1.16));
      const shift=noise(seed)*32+(area?28:0);
      const segments=level>=2?8:20;
      const phase=Math.floor(time/72);
      p.copy(ground);p.y+=tip;
      for(let j=1;j<=segments;j++) {
        const k=j/segments;
        q.copy(ground).addScaledVector(right,k*shift+noise(seed+j*13+phase)*10);
        q.y+=tip+(height-tip)*k;
        q.z+=noise(seed+j)*5;
        const power=energy*(1-k**4);
        stroke(batch,p,q,right,3.8+strike*3,power);
        if(!level) stroke(batch,p,q,right,12+strike*5,power*.17,3);
        if(!level && (j===6 || j===12)) {
          fork.copy(q);
          const side=j===6?-1:1;
          for(let n=0;n<5;n++) {
            branch.copy(fork).addScaledVector(right,side*(4+noise(seed+phase+n)*8));
            branch.y-=4+n*.5;
            stroke(batch,fork,branch,right,3-.28*n,power*(.76-.14*n));
            fork.copy(branch);
          }
        }
        p.copy(q);
      }
      if(level<2) {
        p.copy(ground);p.y+=19;
        q.copy(p).addScaledVector(up,22);
        p.addScaledVector(up,-22);
        stroke(batch,p,q,right,24,energy*.44,2);
        if(dt>=0 && dt<430) ring(batch,ground,7+dt*.14,.54*(1-dt/430));
      }
      if(fire && level<2 && dt>-240) {
        const flicker=Math.floor(time/110);
        for(let j=-1;j<=1;j++){
          p.copy(ground).addScaledVector(right,j*7);
          q.copy(p).addScaledVector(right,noise(seed+j+flicker)*6);
          q.y+=energy*(38+10*noise(j+flicker));
          stroke(batch,p,q,right,9,energy*.48,3);
        }
      }
      if(level===0) for(let j=0;j<9;j++) {
        const progress=(dt-j*9)/340;
        if(progress<0 || progress>=1) continue;
        const angle=seed+j*2.4,r=progress*(24+13*noise(seed+j));
        q.copy(ground);
        q.x+=Math.sin(angle)*r;q.z+=Math.cos(angle)*r;
        q.y+=progress*(1-progress)*(92+55*noise(j));
        p.copy(q).lerp(ground,.21);
        stroke(batch,p,q,right,1.2,.74*(1-progress));
      }
    }
  }
  // 20 strokes with glow, two 5-part forks, one halo, 24 ring sections,
  // 9 sparks and optionally three flames.
  return {capacity:channels.length*(fire?87:84),draw,dispose(){for(const channel of channels) channel.light.release();}};
}
