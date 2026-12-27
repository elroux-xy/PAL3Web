// SCN owns the lifetime of +1 portals and +4 rituals. Sample once before
// the main and water passes. Only the optional strokes use the paint stream.
import {Frustum,Matrix4,Sphere,Vector3} from "three";
import {attachedEffect} from "./combat-spells.js";
import {spellPaint} from "./spell-paint.js";
import {pressure} from "./render-scale.js";
import {graphics} from "./graphics.js";

const ice=[.42,.77,1],gold=[1,.72,.23],rose=[1,.4,.45],violet=[.77,.53,1],jade=[.33,1,.66];

export function fieldRituals(scene,roots,maps,updates){
  const paint=roots.length?spellPaint(scene):null;
  const slots=roots.map(root=>{
    const item=root.userData,program=item.program;
    return {root,item,program,draw:program && attachedEffect(root,program,maps)};
  });
  const p=new Vector3(),q=new Vector3();
  const view=new Frustum(),matrix=new Matrix4(),bounds=new Sphere();
  function accent({root,item},t,budget) {
    const center=root.position;
    if(item.cage) {
      // Follow the original 16 launch points and 48 staggered waves.
      const {origins,starts}=item.cage;
      const age=t%9.5;
      let energy=0;
      for(const start of starts) if(start<=age) energy=Math.max(energy,1-(age-start)*4);
      for(let i=0;i<origins.length;i+=1+budget) {
        p.fromArray(origins[i]).add(center);
        paint.card(p,3,6,ice,.17*energy);
      }
      return;
    }
    if(item.quads) {
      // Trace only the visible layers of the moving Taiji bridge.
      for(const disc of root.children) if(disc.visible) {
        const r=disc.scale.x*.43,a=disc.rotation.z;
        for(let i=0;i<2;i++) {
          for(let j=0;j<=6-budget;j++) {
            const theta=a+Math.PI*i-j*.11;
            p.set(r*Math.cos(theta),1,-r*Math.sin(theta)).add(disc.position).add(center);
            if(j) paint.line(q,p,1.6,i?ice:gold,.17*(1-j/8),true);
            q.copy(p);
          }
        }
      }
      return;
    }
    if(item.group===461 || item.group===463) {
      // Dispersed motes have their own origins across the Well.
      for(let i=0;i<item.program.nodes.length;i+=1+budget*2) {
        const node=item.program.nodes[i],dt=t-node.tasks[0].at;
        if(dt<0 || dt>.45) continue;
        p.fromArray(node.pos).add(center);
        paint.card(p,1.8,5,violet,.26*Math.sin(Math.PI*dt/.45),2);
      }
      return;
    }
    const portal=item.kind===1;
    const offering=item.group===257;
    const color=portal?gold:item.group===459?violet:offering?jade:rose;
    for(let i=0;i<16;i+=budget+1) {
      const h=(t*(.4+.19*(i*.617%1))+i*.293+item.objectId*.273)%1;
      const a=i*2.4+(offering?t*3:-t*(i%2?1.117:.112));
      const r=portal?(i%2?18+16*h:28+13*h):offering?9+7*Math.cos(t*Math.PI*2):26+h*12;
      p.set(Math.sin(a)*r,offering?30+h*30:2+h*(portal?(i%2?68:50):78),Math.cos(a)*r).add(center);
      const tint=portal && i%2?ice:color;
      paint.card(p,1.15,2.1,tint,.38*Math.sin(h*Math.PI),2);
      q.copy(p);q.y-=6;
      paint.line(p,q,1,tint,.13*Math.sin(h*Math.PI));
    }
  }
  const api={
    play:null,
    owns(id,pos){
      return slots.some(({item,root})=>item.kind===4 && item.group===id && root.visible &&
        root.position.distanceToSquared(pos)<.01);
    },
    activate(root){
      const slot=slots.find(s=>s.root===root);
      if(slot) {slot.epoch=null;slot.trigger=true;}
    },
    animate(seconds){for(const update of updates) update(seconds);},
    prepare(renderer,camera,seconds){
      if(!paint) return;
      camera.updateMatrixWorld();
      view.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
      paint.begin(camera);
      const budget=graphics("spells")==="enhanced"?pressure(renderer):3;
      for(const slot of slots) {
        const {root,program,draw}=slot;
        if(!root.visible) {slot.epoch=null;slot.trigger=false;continue;}
        if(slot.epoch==null || seconds<slot.epoch) {
          slot.epoch=seconds;
          // Reconstructing a saved visible object is not a new SCE 85.
          slot.cycle=slot.trigger?-1:0;
          slot.trigger=false;
        }
        // Full extent, including the 350-unit columns and 72 meteor tracks
        // at Q13. Leave object visibility and the sound clock under SCE control.
        bounds.center.copy(root.position);
        bounds.radius=program?600:slot.item.kind===1?90:300;
        const visible=view.intersectsSphere(bounds);
        let t=seconds;
        if(program) {
          const ms=(seconds-slot.epoch)*1000;
          const cycle=Math.floor(ms/program.taskEnd);
          if(cycle>slot.cycle) {
            slot.cycle=cycle;
            for(const cue of program.sounds) api.play?.(cue.sound);
          }
          draw(camera,ms%program.taskEnd,visible);
          t=(ms%program.taskEnd)/1000;
        }
        if(visible && budget<3 && root.position.distanceToSquared(camera.position)<1100**2)
          accent(slot,t,budget);
      }
      paint.flush();
    },
    dispose(){paint?.dispose();api.play=null;}
  };
  return api;
}
