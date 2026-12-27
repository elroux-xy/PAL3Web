// PAL3 FlexEffLinker. The same group can mean different things even
// within a battle (321 is also a buff, 324/325 also weapon statuses).
import {Vector3} from "three";
import {pressure} from "./render-scale.js";

const links=new Map();
function link(id,group,origin,motif){
  links.set(id,{group,origin,motif});
}
const t="target",c="targetCenter",w="world",s="source";
for(const [motif,rows] of Object.entries({
  restore:[[4102,354,c],[4105,355,t],[4202,351,t],[4203,356,t],[4204,347,c]],
  bind:[[4103,310,t],[4104,314,c],[4301,311,c],[4302,313,c],[4501,308,t],[4502,309,t],[4503,391,c],[263,360,c]],
  cut:[[4201,185,t],[4303,388,w],[4504,396,w],[4505,448,w],[248,407,t],[249,382,c],
    [251,409,t],[252,411,c],[261,412,w],[7704,484,w],[7707,506,w],[7712,512,w]],
  fracture:[[4205,395,t],[7702,513,w]],
  swarm:[[4401,307,t],[4403,315,w],[4405,390,w],[253,384,c],[262,387,t]],
  drain:[[4304,394,t],[4402,389,t],[258,342,t]],
  wave:[[4106,393,w],[4305,392,c],[254,386,t],[7701,494,w],[7703,493,w],[7705,485,w],
    [7706,488,w],[7708,503,w],[7709,511,w],[-324,324,s],[-325,325,s]],
  dart:[[6101,343,t],[6102,403,w],[6103,344,t],[6104,345,t],[6106,401,t],[6107,404,t],
    [6108,399,c],[6109,405,t],[6110,397,w],[6111,400,c],[6112,406,c],[6113,346,t]],
  veil:[[6114,402,w],[-321,321,s]],
  mark:[[901,324,t],[903,325,t],[904,326,t],[905,327,t],[907,328,t],[908,329,t],
    [909,330,t],[910,331,t],[911,332,w],[-470,470,s]]
})) for(const row of rows) link(...row,motif);

[439,440,441,442,449,443,444,445,446,447].forEach((g,i)=>link(501+i,g,w,"combo"));
for(let id=2201;id<=2224;id++) link(id,id-1786,w,"sword");

export function artPlan(ability,group){
  const spec=ability===2215 && group.id===7?{...links.get(2215),group:7}:links.get(ability);
  if(!spec || spec.group!==group.id || spec.origin!==group.origin) return;
  const {id,controls,taskEnd}=group;
  const work=Math.round(group.work*1000);
  if(!Number.isFinite(work) || work<0 || !(taskEnd>0)) return;
  let peak=work,start=0,blasts;
  if(spec.motif==="sword"){
    // These movies use work for the early charge. Use the later authored
    // sound beat nearest the climax, or the specific PAL3 cinematic peak.
    const late=group.sounds.map(k=>k.at).filter(ms=>ms>work && ms<taskEnd-350);
    const aim=taskEnd*.7;
    peak=({430:4440,436:6160})[id]??
      late.reduce((best,ms)=>Math.abs(ms-aim)<Math.abs(best-aim)?ms:best,late[0]??aim);
    if(id===7){
      // 地火惊天 carries a separate, stationary row of five quads.
      // Read its places and times directly, in chronological order.
      blasts=group.nodes.filter(n=>n.kind==="quad" && n.tasks.length)
        .map(n=>({pos:n.pos,at:n.tasks[0].at*1000})).sort((a,b)=>a.at-b.at);
      if(!blasts.length) return;
      start=blasts[0].at;
      peak=blasts[Math.floor(blasts.length/2)].at;
    }
  } else if(ability<0) peak=Math.min(420,taskEnd*.35);
  else if(spec.motif!=="combo") start=Math.max(0,peak-1200);
  const end=blasts?taskEnd:peak+(spec.motif==="sword" || spec.motif==="combo"?820:470);
  return {...spec,ability,controls,blasts,start,work,peak,end,weight:1,shared:true,draw:artBrush};
}

const tau=2*Math.PI,clamp=x=>Math.min(1,Math.max(0,x));
const ice=[.4,.81,1],jade=[.37,1,.64],fire=[1,.26,.06],gold=[1,.74,.27],
  violet=[.78,.42,1],white=[1,.97,.8],earth=[.86,.54,.27];
const elements=[ice,fire,jade,violet,earth];
const shades={restore:jade,bind:violet,swarm:jade,drain:violet,mark:gold,wave:violet,fracture:earth};
const special={4102:gold,4106:gold,4201:jade,4303:violet,4305:gold,4505:fire,7703:fire,7712:violet,
  6103:jade,6104:gold,6106:ice,6113:jade,503:jade,505:violet,509:fire};

// Sample the current action tracks, including the temporary positions
// during a combination. Never write to the body, camera or formation.
function artBrush(plan,root,camera,lights,renderer){
  const {ability:id,group,motif,peak,start,end,controls,cast}=plan;
  const {views,source,cmd}=cast;
  const members=(cmd?.members??[]).map(actor=>({actor,
    actions:controls.filter(k=>k.kind==="action" && k.slot===actor.role && k.duration>0)}));
  const colors=elements.filter((_,i)=>cmd?.spell?.elements?.[i]);
  if(!colors.length) colors.push(special[id]??shades[motif]??ice);
  const hue=colors[0],support=motif==="restore" || id===503 || motif==="sword" && cmd?.spell?.target===2;
  const center=new Vector3(),caster=center.clone(),base=center.clone(),point=center.clone();
  const p=center.clone(),q=center.clone(),last=center.clone();
  const offset=center.clone(),right=center.clone(),up=center.clone();
  const pulse=lights.pulse(root,offset,hue,plan.targets.length>1?158:93);
  let paint,ms,reduced,energy,fade,age;
  function locate(out,actor,at=0){
    const v=views?.get(actor);
    if(v) out.copy(v.root.position);
    else out.set(actor.x,0,actor.z);
    out.y+=at*(v?.height??65);
    return out;
  }
  function orbit(out,o,angle,radius,y){
    return out.set(Math.cos(angle)*radius,y,Math.sin(angle)*radius).add(o);
  }
  function arc(o,radius,y,spin,turn,lift,color,power,width=2.6){
    const n=reduced?9:19;
    orbit(p,o,spin,radius,y);
    for(let j=1;j<=n;j++){
      const u=j/n;
      orbit(q,o,spin+u*turn,radius,y+u*lift);
      paint.line(p,q,width,color,power*(.26+.74*u),!lift);
      p.copy(q);
    }
  }
  function seal(o,count,radius,power){
    const step=count===10?3:count===5?2:1;
    for(let i=0;i<count;i++){
      const angle=tau*i/count+ms*.0005;
      orbit(p,o,angle,radius,2);
      orbit(q,o,angle+step*tau/count,radius,2);
      paint.line(p,q,2,colors[i%colors.length],power,true);
      paint.card(p,5,6,white,power,2);
    }
  }
  // Hostile blades and fans stay readable even under a steep camera.
  function fan(o,count,extent,color,converge=false){
    const progress=clamp((ms-peak+670)/950);
    const u=converge?1-progress:progress;
    for(let j=0;j<count;j++){
      const a=(j/(count-1)-.5)*2.36;
      const ray=(v,radius)=>v.copy(o).addScaledVector(right,Math.sin(a)*radius)
        .addScaledVector(up,Math.cos(a)*radius);
      ray(p,(.12+.45*u)*extent);
      ray(q,(.35+.67*u)*extent);
      paint.line(p,q,3,color,.62*energy);
      paint.card(q,2.5,6,white,.76*energy,2,0,-a);
    }
  }
  function cuts(o,n,scale,power){
    for(let j=0;j<n;j++){
      const a=j*Math.PI/n+.4,u=clamp((ms-peak+290-j*53)/400);
      if(!u) continue;
      const x=Math.cos(a)*scale,y=Math.sin(a)*scale;
      p.copy(o).addScaledVector(right,x).addScaledVector(up,y);
      q.copy(o).addScaledVector(right,-x).addScaledVector(up,-y);
      q.lerpVectors(p,q,u);
      paint.line(p,q,5,colors[j%colors.length],.52*power);
      paint.line(p,q,1.4,white,.94*power);
    }
  }
  function fragments(o,rock){
    for(let j=0;j<(reduced?5:12);j++){
      const d=(26+j%4*10)*age;
      orbit(p,o,j*2.4,d,age*(1-age)*(55+17*(j%5)));
      const size=2+j%3;
      paint.card(p,size,size*1.45,rock?earth:colors[j%colors.length],fade,rock?3:2,rock?.65:0,j+age*5);
      if(rock && j%2===0) paint.card(p,16,9,earth,.25*fade,0,.54);
    }
  }
  function missile(from,to,u,color,side){
    const pos=(out,v)=>{
      out.lerpVectors(from,to,v);
      out.y+=4*v*(1-v)*side;
      out.x+=Math.sin(Math.PI*v)*side*.7;
    };
    pos(p,u);
    pos(q,Math.max(0,u-.17));
    paint.line(q,p,3,color,.73*fade);
    paint.card(p,4,7,white,.8*fade,2,0,ms*.01);
  }
  function concord(){
    for(const {actor,actions} of members){
      const track=actions.find(k=>k.at<=ms && ms<k.at+k.duration);
      if(!track && ms<peak-920) continue;
      const view=views?.get(actor);
      if(view && !view.root.visible) continue;
      locate(base,actor);
      const color=elements[actor.element-1]??hue;
      if(track){
        const u=(ms-track.at)/track.duration;
        arc(base,29,3,actor.role+u*tau,4,track.blade?43:12,color,.52*fade);
      }
      if(ms>=peak-920 && ms<peak){
        locate(base,actor,.54);
        missile(base,center,1-(peak-ms)/920,color,14+actor.role*5);
      }
    }
    if(ms<peak-920) return;
    if(group>=444 && group<=447) seal(center,group===445?10:group===447?5:8,76+age*41,energy*.66);
    else if(!support) cuts(point,group===439?4:3,92,energy);
  }
  function sword(){
    if(ms<plan.work){
      const u=ms/plan.work;
      for(let i=0;i<colors.length;i++)
        arc(caster,33-20*u,4+38*u,i*tau/colors.length+u*8,3,24,colors[i],.41*u);
      return;
    }
    const u=clamp((ms-plan.work)/(peak-plan.work));
    for(let i=0;i<colors.length;i++){
      const color=colors[i],angle=i*tau/colors.length+u*5;
      const radius=(support?60:96)*(1.3-u*.64+age*.84);
      arc(center,radius,3+8*i,angle,4,group===436?105:34,color,(.18+.39*u)*fade);
      orbit(p,center,angle,radius,group===436?80*u:100*(1-u)+8);
      orbit(q,center,angle,radius*.46,group===436?20:4);
      paint.line(p,q,3,color,energy*.58);
    }
    if(support || group===433 || group===437) seal(center,group===433?3:5,85,energy*.58);
    else if(group===430){
      seal(center,7,69,.71*energy);
      cuts(point,3,88,energy);
    } else if(group===431) fan(point,8,115,violet);
    else if(group===438) cuts(point,5,88,energy);
    else if(group===416 || group===420 || group===425){
      // Bend lightning through the air. Wind curls the stroke, fire
      // brightens the leading edge. Keep the native thunder glyph.
      p.copy(point).y+=111;
      for(let j=1;j<=8;j++){
        const turn=Math.floor(ms/66)*1.7+j*2.5;
        orbit(q,point,turn,(group===420?29:17)*(1-j/8),111*(1-j/8));
        paint.line(p,q,3.2,group===425?fire:violet,energy);
        paint.line(p,q,1,white,energy);
        p.copy(q);
      }
    } else if(group===417 || group===428 || group===427){
      for(let j=0;j<(reduced?6:17);j++){
        const y=(1-(ms/640+j*.387)%1)*118;
        orbit(p,center,j*2.4,25+j%6*11,y);
        paint.card(p,3,9,group===427 && j%2?fire:ice,.85*energy,2,0,-.23);
      }
    } else if(group===426 || group===429) fragments(center,true);
  }
  function receiver(actor){
    locate(base,actor);
    locate(point,actor,.5);
    if(motif==="dart" && ms<=peak){
      missile(caster,point,(ms-start)/(peak-start),hue,[6102,6107,6109].includes(id)?0:18);
      return;
    }
    if(support || motif==="bind" || motif==="veil"){
      arc(base,23+age*15,3+age*20,ms*.006,5,34,hue,.55*energy);
      if(motif==="bind") seal(base,6,28,energy*.55);
      else if(ms>=peak) fragments(base,false);
    } else if(motif==="drain"){
      missile(point,caster,clamp((ms-peak+420)/840),hue,26);
    } else if(motif==="swarm"){
      for(let j=0;j<(reduced?5:13);j++){
        orbit(p,point,j*2.4+ms*.008,32-energy*17,16*Math.sin(j+ms*.01));
        paint.card(p,2,4,hue,.86*energy,2,0,j+ms*.008);
      }
    } else if(motif==="cut"){
      const scale=Math.max(42,Math.min(87,(views?.get(actor)?.height??70)*.68));
      if(group===382 || group===396 || group===506 || group===412)
        fan(point,group===412?5:9,scale*1.45,hue,true);
      else cuts(point,id===4303?3:id===252?2:1,scale,energy);
    } else if(motif==="fracture" || group===419 || group===423) fragments(base,true);
    else if(ms>=peak && motif!=="sword" && motif!=="combo") fragments(point,false);
    if(ms>=peak && !support && motif!=="bind")
      paint.card(point,20,16,hue,energy*.57);
  }
  function draw(batch,time){
    paint=batch;ms=time;
    right.set(1,0,0).applyQuaternion(camera.quaternion);
    up.set(0,1,0).applyQuaternion(camera.quaternion);
    const level=pressure(renderer);
    reduced=level>=2;
    age=clamp((ms-peak)/(end-peak));fade=1-age;
    energy=clamp(1+(ms-peak)/670)*fade;
    locate(caster,source,.55);
    center.set(0,0,0);
    let count=0;
    plan.targets.forEach((actor,i)=>{
      if(plan.applied && !plan.applied[i]) return;
      center.add(locate(last,actor));count++;
    });
    if(!count){pulse.set(0);return;}
    center.divideScalar(count);
    if(id===6114) center.copy(caster).setY(0);
    point.copy(center).y+=32;
    offset.subVectors(point,root.position);
    if(plan.blasts){
      let power=0;
      for(const blast of plan.blasts){
        if(ms<blast.at || ms>=blast.at+650) continue;
        const u=(ms-blast.at)/650;
        base.fromArray(blast.pos).add(root.position);
        arc(base,14+u*55,0,ms*.004,tau,0,fire,.72*(1-u),4);
        for(let j=0;j<(reduced?3:7);j++){
          orbit(p,base,j*2.4,21+u*35,u*(1-u)*(115+14*j));
          paint.card(p,2,6,gold,1-u,2,0,j*2.4);
        }
        offset.copy(base).sub(root.position);
        power=.15*(1-u);
      }
      pulse.set(level>=3?0:power,offset);
      return;
    }
    pulse.set(level>=3?0:energy*.123,offset);
    if(motif==="combo") concord();
    if(motif==="wave" && energy){
      if(group===488 || group===494) fan(caster,group===488?9:6,124,hue);
      else if(group===503 || group===485){
        for(let i=0;i<3;i++) arc(group===485?caster:center,63+i*17,i*13,ms*.004+i,4,54-i*11,violet,.49*energy);
      } else if(group===493) seal(center,6,96,energy*.65);
      else if(group===511) arc(center,96-65*age,17,-ms*.004,tau,21,ice,energy*.55);
      else if(group===393 || group===392){
        for(let i=0;i<(reduced?5:14);i++){
          orbit(p,center,i*2.4,32+i%6*12,111*(1-(ms/570+i*.21)%1));
          paint.card(p,4,5,group===392?gold:white,energy*.83,2,0,ms*.005+i);
        }
      }
    }
    if(motif==="sword") sword();
    if(motif==="wave" || motif==="fracture" || !support && (motif==="sword" || motif==="combo"))
      arc(center,28+age*122,3,ms*.002,tau,0,hue,.72*energy,5);
    if(id===6114) receiver(source);
    else if(energy>0 || motif==="dart") plan.targets.forEach((actor,i)=>{
      if(!plan.applied || plan.applied[i]) receiver(actor);
    });
  }
  return {draw,dispose(){pulse.release();}};
}
