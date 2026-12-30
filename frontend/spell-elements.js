// Additional motion sampled at the linker clock. No timers or random rolls.
// All dimensions use the same world units as the original battle formation.
import {Vector3} from "three";
import {pressure} from "./render-scale.js";

const tau=2*Math.PI;
const clamp=x=>Math.min(1,Math.max(0,x));
const frac=x=>x-Math.floor(x);
const colors={
  wind:[.34,1,.65],water:[.12,.61,1],ice:[.33,.82,1],blizzard:[.62,.81,1],
  fire:[1,.25,.04],meteor:[1,.42,.04],earth:[1,.65,.24],
  heal:[.23,1,.63],revive:[1,.78,.32],cleanse:[.37,.93,1],
  boost:[1,.58,.15],shield:[.31,.68,1],weaken:[.82,.31,.93],poison:[.63,.98,.2]
};
const shades={
  316:colors.wind,317:colors.wind,319:colors.earth,320:[1,.45,.78],323:[.65,.95,1],
  358:[.65,.53,1],359:[.4,.75,1],357:[.89,.42,1],
  378:[.77,.38,1],379:colors.fire,380:colors.water,339:colors.earth,398:colors.fire,
  284:[.69,.38,1],285:[.69,.38,1],286:[.31,.78,1],287:[.31,.78,1]
};
const milk=[.88,.98,1],ember=[1,.72,.13],smoke=[.23,.16,.16],soil=[.47,.29,.16],rock=[.7,.48,.28];
const supportive=new Set(["heal","revive","cleanse","boost","shield","weaken","poison"]);

export function elementBrush(plan,root,camera,lights,renderer){
  const {group,motif,peak,start,end}=plan;
  const hue=shades[group]??colors[motif],support=supportive.has(motif);
  const area=plan.origin!=="target" || plan.targets.length>1;
  const points=plan.targets.map(t=>new Vector3(t.x,0,t.z));
  // Retain the native world or formation origin. Only contact brushes use
  // individual feet, including ice 373 and the single-target mountain 377.
  const center=root.position.clone();
  if(plan.origin==="world" || group===377) center.copy(plan.center);
  const pulses=(support?points:[center]).map(p=>{
    const offset=p.clone().sub(root.position);
    offset.y=22;
    return lights.pulse(root,offset,hue,support?73:area?168:100);
  });
  const p=new Vector3(),q=p.clone(),v=p.clone();
  let paint,level,t,dt,warm,hit,fade,energy;

  function arc(base,radius,y,turn,sweep,rise,width,color,opacity,floor=false){
    const steps=level>=2?9:18;
    p.set(Math.cos(turn)*radius,y,Math.sin(turn)*radius).add(base);
    for(let j=1;j<=steps;j++){
      const u=j/steps,angle=turn+u*sweep;
      q.set(Math.cos(angle)*radius,y+rise*u,Math.sin(angle)*radius).add(base);
      const tip=sweep===tau?1:Math.sin(u*Math.PI);
      paint.line(p,q,width*(.24+.76*tip),color,opacity*tip,floor);
      p.copy(q);
    }
  }
  function ring(base,r,opacity,color=hue){
    arc(base,r,1.6,0,tau,0,3.1,color,opacity,true);
  }
  function wind(r){
    const layers=level>=2?2:4;
    for(let i=0;i<layers;i++){
      const u=frac(t/1030+i/layers),radius=r*(.27+.76*u)*(.5+.5*warm);
      const angle=t*.006+i*2.4;
      arc(center,radius,u*76,angle,4.7,14,6+u*5,hue,energy*.68);
      if(!level) arc(center,radius,3+u*76,angle+1,3.6,10,2,milk,energy*.85);
    }
    if(level>=2) return;
    for(let j=0;j<14;j++){
      const u=frac(t/980+j*.618),a=t*.007+j*2.4;
      v.set(Math.cos(a)*r*u,u*90,Math.sin(a)*r*u).add(center);
      paint.card(v,1.55,4,hue,energy*.8,2,.6,a);
    }
  }
  function water(r){
    for(let i=0;i<2;i++){
      const u=frac(t/870+i*.5);
      arc(center,r*(.48+.42*u),9+u*23,t*.004+i*Math.PI,4.6,23,8,hue,energy*.68);
      ring(center,r*u,energy*(1-u));
    }
    for(let j=0;j<(level>=2?6:18);j++){
      const a=j*2.4,u=frac(t/710+j*.27),d=r*(1-u)*.74;
      q.set(Math.sin(a)*d,100*(1-u*u),Math.cos(a)*d).add(center);
      p.copy(q);p.y+=11;
      paint.line(p,q,1.5,milk,energy*.65);
      if(dt<0) continue;
      const f=clamp(dt/540-j*.012);
      p.set(Math.cos(a)*r*f,f*(1-f)*(100+j*3),Math.sin(a)*r*f).add(center);
      paint.card(p,2,4,milk,fade*.82,0,0,a);
    }
  }
  function frost(base,r,opacity){
    for(let j=0;j<(level>=2?3:7);j++){
      const a=j*2.4,reach=clamp((dt+310-j*27)/240);
      const height=(12+7*Math.sin(j*8))*reach;
      v.set(Math.cos(a)*r,1+height,Math.sin(a)*r).add(base);
      paint.card(v,4.3,height,hue,opacity*.84,2,.94,Math.sin(a)*.34);
      if(level<2) paint.card(v,1.4,height,milk,opacity*.63,2,0,Math.sin(a)*.34);
    }
    v.copy(base);v.y+=9;
    paint.card(v,r*1.8,13,hue,opacity*.45,0,.46);
  }
  function snow(r){
    const count=level>=2?16:level?34:64;
    for(let j=0;j<count;j++){
      const u=frac(t*.0007+j*.618);
      q.set((frac(j*.383+t*.00046)*2-1)*r,125*(1-u),Math.sin(j*18)*r).add(center);
      paint.card(q,1.1,2+j%4,milk,energy*.8,2,.42,.65);
    }
    if(level<2) arc(center,r*.68,26,-t*.003,-4.5,43,13,hue,.35*energy);
  }
  function flames(r){
    const count=level>=2?7:level?13:22;
    const blast=group===476 || group===475;
    for(let j=0;j<count;j++){
      const a=j*2.4,u=frac(t/690+j*.37),d=r*(.22+.68*frac(j*.76));
      p.set(Math.cos(a)*d,2,Math.sin(a)*d).add(center);
      const height=(32+(blast?57:22)*hit)*(1.12-u*.68);
      q.copy(p);q.x+=8*Math.sin(t*.009+j);q.y+=height;
      paint.line(p,q,7+(1-u)*6,hue,energy*(1-u*.7));
      if(level>=2) continue;
      v.copy(p).lerp(q,.24);
      paint.line(p,v,5,ember,energy*.83);
      v.copy(q);v.y+=u*41;
      paint.card(v,1.1,3.7,ember,energy*(1-u));
      if(!level && dt>0 && j%3===0) paint.card(v,17+u*10,16,smoke,fade*.26,0,1);
    }
  }
  function meteors(r){
    for(let j=0;j<(level>=2?3:7);j++){
      const u=clamp(1+(dt-j*47)/720),d=j?r*.75:0;
      if(!u || u===1) continue;
      p.set(d*Math.cos(j*2.4)-90*(1-u),155*(1-u*u),d*Math.sin(j*2.4)).add(center);
      q.copy(p);q.y+=42*u;q.x-=19;
      paint.line(p,q,9,hue,.78*energy);paint.card(p,10,12,ember,energy);
      paint.card(p,5,7,rock,energy,3,.9,-.68);
    }
  }
  function earth(r){
    const u=clamp((dt+170)/660);
    for(let j=0;j<(level>=2?6:13);j++){
      const a=j*2.4,dx=Math.cos(a),dz=Math.sin(a);
      p.copy(center);p.y+=1.1;
      for(let k=1;k<=4;k++){
        const d=k*r*.25*clamp(warm*1.5);
        q.set(dx*d+dz*(k%2)*5,1.1,dz*d-dx*(k%2)*5).add(center);
        paint.line(p,q,3,soil,energy,true,1);
        paint.line(p,q,1.1,ember,hit*.82,true);
        p.copy(q);
      }
      const h=u*(1-u)*(82+48*Math.cos(j*7));
      const d=r*(.28+.69*u);
      v.set(dx*d,5+h,dz*d).add(center);
      paint.card(v,4+j%3,6+j%4,rock,energy,3,1,a+u*4);
      if(!level) {
        v.y=center.y+7;
        paint.card(v,20,12,soil,.52*energy,0,.88);
      }
    }
  }
  function aura(base){
    const revive=motif==="revive",clean=motif==="cleanse";
    const harm=motif==="weaken" || motif==="poison";
    const radius=harm?28-13*warm:13+15*warm;
    ring(base,radius,energy*.62);
    if(motif==="heal" || revive){
      // Start a resurrection at ground level, raising the beam as the
      // combat resolver returns the actor to the standing pose.
      const height=revive?14+78*clamp((dt+40)/410):62;
      p.copy(base);p.y+=2;
      q.copy(p);q.y+=height;
      paint.line(p,q,revive?21:13,hue,energy*.44);
      if(revive && level<2) {
        for(const side of [-1,1]){
          p.x=base.x+side*15;q.x=p.x;
          paint.line(p,q,3,milk,energy*.61);
        }
      }
      if(dt>=0) ring(base,18+dt*.04,fade*.59,milk);
    } else if(motif==="shield"){
      for(let i=0;i<(level>=2?1:3);i++)
        arc(base,radius,7+i*13,t*.003+2*i,4.7,9,6,hue,.6*energy);
      v.copy(base);v.y+=30;
      paint.card(v,radius,34,hue,energy*.17,0,.35);
    } else {
      const y=harm?42-34*warm:5;
      arc(base,radius,y,(harm?-1:1)*t*.005,5.6,clean?12:24,3.1,hue,.76*energy);
    }
    for(let j=0;j<(level>=2?4:11);j++){
      const u=frac(t/1090+j*.618),a=j*2.4+t*.002;
      const d=radius*(.52+.53*frac(j*.27))+(clean?Math.max(dt,0)*.075:0);
      const y=revive && dt<0?16*u:(harm?1-u:u)*58;
      v.set(d*Math.cos(a),y+2,d*Math.sin(a)).add(base);
      const opacity=Math.sin(u*Math.PI)*energy;
      if(motif==="poison") {
        paint.card(v,7,6,hue,.46*opacity,0,.74);
        paint.card(v,2,2,milk,.65*opacity);
      } else paint.card(v,1.8,4,j%3?hue:milk,.85*opacity,2,.25,a*.18);
    }
  }
  function draw(batch,ms){
    paint=batch;
    level=pressure(renderer);
    t=ms-start;dt=ms-peak;
    warm=clamp(t/(peak-start));
    hit=Math.exp(-Math.abs(dt)/(dt<0?126:205));
    fade=clamp((end-ms)/390);
    energy=Math.min(1,.55*warm+.65*hit)*fade;
    const r=area?100:40;
    if(!support) {
      pulses[0].set(level>=3?0:.145*energy);
      switch(motif){
        case "wind":wind(r);break;
        case "water":water(r);break;
        case "ice":ring(center,r*.7,.48*energy);break;
        case "blizzard":snow(164);break;
        case "fire":flames(r);break;
        case "meteor":
          meteors(r);
          if(group===480) earth(r);
          else if(dt>=0) flames(r);
          break;
        case "earth":earth(r);break;
      }
      if(dt>=0 && level<2) ring(center,6+r*dt/520,.61*fade);
    }
    for(const [i,base] of points.entries()) {
      // Formation edits move the contact preview until work. Keep the
      // authored group origin and the command's hit test independent.
      if(!plan.applied) {
        const target=plan.targets[i];
        base.set(target.x,0,target.z);
      }
      const active=!plan.applied || plan.applied[i];
      if(support) pulses[i].set(!active || level>=3?0:energy*.102,v.subVectors(base,root.position).setY(22));
      if(!active) continue;
      if(support) aura(base);
      if(motif==="ice" || motif==="blizzard") frost(base,21,energy);
      v.copy(base);v.y+=motif==="revive" && dt<0?8:24;
      paint.card(v,26,32,hue,hit*(support?.35:.52));
    }
  }
  return {draw,dispose(){for(const pulse of pulses) pulse.release();}};
}
