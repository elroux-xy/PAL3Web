// ROLE/107 casual outfit. Model coordinates are in millimetres.
import {MathUtils,Matrix4,Quaternion,Vector3} from "three";
import {keyAt} from "/motion.js";
import {motionSampler} from "./casual-motion.js";
import {hairPatch} from "./casual-hair.js";

const {clamp,smoothstep}=MathUtils;
const v=(x,y,z)=>new Vector3(x,y,z);
const X=v(1,0,0),Y=v(0,1,0),Z=v(0,0,1);
const turn=(axis,t)=>new Quaternion().setFromAxisAngle(axis,t);
const waist=v(0,996,0),chin=v(3,1434,16);
const arms=[
  {side:-1,start:21667,leg:24574,end:31053,cap:483,elbow:[48,49,50,52],wrist:[57,58,63,64],
   ankle:[39,40,111,115],knee:[71,72,73,74],sole:[33,41,42,59,113,116]},
  {side:1,start:31053,leg:31962,end:37594,cap:482,elbow:[238,239,240,242],wrist:[247,248,252,253],
   ankle:[229,230,287,291],knee:[256,257,258,259],sole:[223,231,232,249,289,292]}
];
const travel={c01:[14,6400],c02:[10,4640],c03:[20,3200],c04:[28,13600]};
const story=new Set(("c05 c052 c06 c07 c08 c09 c10 c11 c12 c13 c14 c15 j01 j02 j03 j05 j07 j22 "+
  "z01 z02 z03 z04 z05 z06 z061 z09 z11 z12 z14 z141 z142 z15 z16 z17 z18 z19 z20 "+
  "z5031 z5081 z5091 z5092 z5093 z5094 z5111").split(" "));
export const sheer=true;
export function supportsCasual(clip,code) {
  const layout=travel[code];
  return clip.tracks.length===1 && clip.tracks[0].stride===2+4*523 &&
    (layout ? clip.timeline.length===layout[0] && clip.timeline.at(-1)===layout[1] :
      story.has(code) && clip.tracks[0].ticks.length===clip.timeline.length);
}
export function checkCasualMesh(geometry) {
  if(geometry.attributes.position.count!==44332 || geometry.index.count!==75616*3)
    throw Error("紫萱常服动作网格不匹配");
}

function landmarks(track,key) {
  return (...ids)=>{
    const p=v();
    for(const id of ids) {
      const i=key*track.stride+2+4*id;
      p.x+=track.values[i];p.y+=track.values[i+1];p.z+=track.values[i+2];
    }
    return p.multiplyScalar(.395/ids.length);
  };
}

// UV duplicates of both locks and their roots, in C01 triangle order.
// Match the two Loop passes and the three tip rings of prepareHead(107).
function locks(geometry) {
  const source=new Map([
    [54,166],[55,164],[56,165],[59,160],[60,162],[61,159],[62,163],[63,158],[64,163],
    [65,160],[66,161],[67,162],[68,164],[69,161],[70,165],[71,166],[72,164],[73,159],
    [74,158],[75,79],[79,92],[80,95],[127,336],[128,335],[129,334],[130,330],[131,329],
    [132,332],[133,333],[134,328],[135,330],[136,333],[137,331],[138,332],[139,331],
    [140,334],[141,335],[142,336],[143,334],[144,329],[145,261],[146,328],[147,265],
    [148,274],[149,274],[314,92],[315,79],[316,261],[342,95],[343,274],[363,95],[364,159]
  ]);
  const controls=[...source.values()];
  const {patch,position,normal,refs,targets,input,weld,ids}=hairPatch(geometry,source,5120,38,
    ({inputs})=>inputs.map(i=>{
      const id=controls[i]%170;
      return id>=164?.06:id>=161?.13:id>=158?.3:1;
    }));
  const mapping=new Map();
  targets.forEach((target,i)=>mapping.set(target,refs[i]));
  return (at,offset,draw,code,key)=>{
    const points=ids.map(id=>{
      const p=at(id).add(offset),j=id%170;
      if(j>=158 && j<=166) {
        const side=id<170?-1:1;
        if(code==="c02") {
          p.x-=side*(j>=164?18:3);
          p.z+=j>=161?9:0;
        }
        if(code==="c04") {
          const f=smoothstep(key,5,8)*(1-smoothstep(key,18,22));
          p.z+=f*(j<=160?70:29);
          if(side>0 && j>160) {
            p.x+=f*(95*smoothstep(key,9,11)-28);
            // Sweep the left lock out before the rising arm passes underneath.
            const sweep=smoothstep(key,6,8)*(1-smoothstep(key,9,11));
            p.x+=sweep*(j>=164?192:142);
            p.z+=sweep*54;
            p.y+=sweep*54;
          }
          p.z+=smoothstep(key,24,26)*(1-smoothstep(key,26,27))*40;
        }
      }
      return p;
    });
    weld.forEach((id,i)=>points[id].toArray(input,3*i));
    patch.sample(input);
    const tip=v();
    draw(0,3290,(p,n,i,rest)=>{
      const j=mapping.get(i);
      if(j===undefined) return;
      const w=smoothstep(1490-rest[3*i+1],0,85);
      p.lerp(tip.fromBufferAttribute(position,j),w);
      n.lerp(tip.fromBufferAttribute(normal,j),w).normalize();
    },true);
  };
}

function painter(rest,normals,xyz,normal,scale=1) {
  const p=v(),n=v();
  return (first,end,move,overlay=false)=>{
    for(let i=first;i<end;i++) {
      const j=3*i;
      move(p.fromArray(overlay?xyz:rest,j),n.fromArray(overlay?normal:normals,j),i,rest);
      p.multiplyScalar(scale).toArray(xyz,j);
      n.toArray(normal,j);
    }
  };
}

function armPose(l,at,root,body,yaw,clearance,code) {
  const {side}=l;
  const shoulder=v(135*side,354,-49).applyQuaternion(body).add(root);
  if(code==="c03") return runningArm(l,at,shoulder);
  const joint=at(...l.elbow),upper=joint.clone().sub(at(l.cap)),lower=at(...l.wrist).sub(joint);
  const swing=clamp(Math.atan2(upper.z,-upper.y),-1.47,1.16);
  const reach=clamp(Math.atan2(lower.z,-lower.y),swing+.19,swing+1.56);
  const spread=side*(.035+(side>0?clearance:0)+.22*smoothstep(Math.abs(yaw.y),.05,.18));
  const a=turn(Z,spread).multiply(turn(X,.034-swing));
  const b=turn(X,.163-reach);
  return {shoulder,a,b};
}

// C03 crosses the chest on the forward swing. Preserve the original
// asymmetry and turn the palm with the thumb side of the knuckle row.
function palmFrame(down,across) {
  const y=down.normalize().negate(),x=y.clone().cross(across).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,x.clone().cross(y)));
}

const inverseRestPalm=palmFrame(v(0,-225,22),Z).invert();
function runningArm(l,at,shoulder) {
  const {side}=l;
  // Aim from the fitted shoulder, then from the resulting elbow. This
  // keeps both C01 segment lengths even when the sleeve is much wider.
  const joint=at(...l.elbow),cuff=at(...l.wrist),h=side<0?167:337;
  const upper=v(63*side,-264,9),lower=v(60*side,-264-3*side,43);
  const a=new Quaternion().setFromUnitVectors(upper.clone().normalize(),joint.sub(shoulder).normalize());
  const elbow=upper.applyQuaternion(a).add(shoulder);
  const b=new Quaternion().setFromUnitVectors(lower.normalize(),cuff.clone().sub(elbow).normalize());
  const axis=at(h+8,h+9,h+23,h+25,h+30,h+31).sub(cuff);
  const width=at(h,h+2).sub(at(h+1,h+3));
  const hand=palmFrame(axis,width).multiply(inverseRestPalm);
  return {shoulder,a,b,hand};
}

function poseArm({side,start,leg},{shoulder,a,b,hand,curl},draw) {
  const pivot=v(198*side,1086,-40);
  const elbow=pivot.clone().sub(v(135*side,1350,-49)).applyQuaternion(a).add(shoulder);
  const q=new Quaternion();
  const cuff=v(258*side,822-3*side,3);
  let wrist,roll;
  if(hand) {
    // Spread pronation along the forearm, keeping the bangles rigid.
    const axis=cuff.clone().sub(pivot).normalize();
    const delta=b.clone().invert().multiply(hand);
    axis.multiplyScalar(axis.x*delta.x+axis.y*delta.y+axis.z*delta.z);
    roll=b.clone().multiply(new Quaternion(axis.x,axis.y,axis.z,delta.w).normalize());
    wrist=cuff.clone().sub(pivot).applyQuaternion(b).add(elbow);
  }
  draw(start,leg,(p,n,i)=>{
    const finger=i-start-27*21;
    if(curl && finger>=0 && finger<264) {
      const bend=curl[[0,1,1,2][Math.floor(finger/66)]];
      const angle=-side*bend*(1.3+smoothstep(cuff.y-p.y,122,225)*.96);
      const joint=v(276*side,cuff.y-123,0);
      p.sub(joint).applyAxisAngle(Z,angle).add(joint);
      n.applyAxisAngle(Z,angle);
    }
    if(hand && p.y<=1030) {
      q.copy(b).slerp(roll,smoothstep(1030-p.y,0,128));
      q.slerp(hand,smoothstep(cuff.y-p.y,-18,50));
      p.sub(cuff).applyQuaternion(q).add(wrist);
      n.applyQuaternion(q);
      return;
    }
    q.copy(a).slerp(b,smoothstep(1140-p.y,0,110));
    p.sub(pivot).applyQuaternion(q).add(elbow);
    n.applyQuaternion(q);
  });
}

// Interpolate joint rotations so the hand and bangles keep their shape.
function between(from,to,t,rest,normals,xyz,normal) {
  if(!t) return;
  const draw=painter(rest,normals,xyz,normal,1/.395);
  arms.forEach((l,i)=>{
    const a=from.arms[i],b=to.arms[i];
    poseArm(l,{shoulder:v().lerpVectors(a.shoulder,b.shoulder,t),
      a:new Quaternion().slerpQuaternions(a.a,b.a,t),
      b:new Quaternion().slerpQuaternions(a.b,b.b,t),
      hand:a.hand && new Quaternion().slerpQuaternions(a.hand,b.hand,t)},draw);
  });
}

function legPose(l,at,root,floor,rest) {
  const {side,leg,end,sole}=l;
  const hip=root.clone().add(v(side*76,-172,-7)),knee=at(...l.knee),ankle=at(...l.ankle);
  const toe=at(sole[4]),heel=at(sole[5]);
  const pivot=v(side*87,146,-16),shoe=leg+22*37;
  let pitch=clamp(Math.atan2(heel.y-toe.y,toe.z-heel.z),-.55,2);
  const foot=new Quaternion(),p=v();
  ankle.x=root.x+side*clamp(side*ankle.x,70,145);
  knee.x=root.x+side*clamp(side*knee.x,73,121);
  // Resolve the loaded sandal sole first. Keep the knee on the forward
  // intersection of the hip and ankle arcs, even on nearly straight steps.
  const thigh=clamp(knee.distanceTo(hip),341,382);
  for(let k=0;k<3;k++) {
    foot.setFromAxisAngle(X,pitch);
    let bottom=Infinity;
    for(let i=shoe;i<end;i++) bottom=Math.min(bottom,p.fromArray(rest,i*3).sub(pivot).applyQuaternion(foot).y);
    ankle.y=floor+1-bottom;
    const dz=ankle.z-hip.z,dy=hip.y-ankle.y,len=Math.hypot(dy,dz);
    const shin=clamp(knee.distanceTo(ankle),300,329);
    const along=(len*len+thigh*thigh-shin*shin)/(2*len);
    const rise=Math.sqrt(Math.max(16*16,thigh*thigh-along*along));
    knee.y=hip.y+(dz*rise-dy*along)/len;
    knee.z=hip.z+(dz*along+dy*rise)/len;
    const bend=Math.atan2(knee.z-ankle.z,knee.y-ankle.y);
    pitch=clamp(pitch,bend-.62,bend+.62);
  }
  const thighQ=new Quaternion().setFromUnitVectors(Y,hip.clone().sub(knee).normalize());
  const shinQ=new Quaternion().setFromUnitVectors(Y,knee.clone().sub(ankle).normalize());
  return {hip,knee,ankle,thighQ,shinQ,pivot,foot,shoe};
}

function dressLeg(l,pose,draw) {
  const {hip,knee,ankle,thighQ,shinQ,pivot,foot,shoe}=pose;
  const q=new Quaternion(),center=v(),tmp=v(),restKnee=v(l.side*80,461,8);
  draw(l.leg,l.end,(p,n,i)=>{
    if(i>=shoe || p.y<=146) {
      p.sub(pivot).applyQuaternion(foot).add(ankle);
      n.applyQuaternion(foot);
      return;
    }
    const y=p.y;
    if(y>=461) {
      // Keep all thigh sections on the hip-to-knee axis. Slide the
      // covered rings inside the tilted cuff without tapering the skin.
      const hidden=pose.story?pose.flex*Math.max(0,193-(824-y))*.71:0;
      center.lerpVectors(hip,knee,(824-y+hidden)/363);
      if(pose.story) q.copy(thighQ);
      else q.identity().slerp(thighQ,smoothstep(734-y,0,120));
      p.sub(tmp.set(l.side*76,824,-7).lerp(restKnee,(824-y)/363));
      p.multiplyScalar(1-.06*smoothstep(y,678,771));
    } else {
      center.lerpVectors(ankle,knee,(y-146)/315);
      q.copy(shinQ).slerp(foot,smoothstep(240-y,0,94));
      p.sub(tmp.copy(pivot).lerp(restKnee,(y-146)/315));
    }
    if(Math.abs(y-461)<54) q.copy(shinQ).slerp(thighQ,smoothstep(y,407,515));
    p.applyQuaternion(q).add(center);
    n.applyQuaternion(q);
  });
}

function clothes(root,legs,draw) {
  const offset=root.clone().sub(waist);
  const turn=new Quaternion(),center=v();
  draw(16185,21667,(p,n)=>{
    if(legs[0].story) {
      // Turn the hem around the thigh, keeping the crotch seam fixed.
      if(p.y>=824) return;
      const side=p.x>0?1:-1,{hip,knee,thighQ,flex}=legs[side>0?1:0];
      const t=(824-p.y)/363;
      turn.identity().slerp(thighQ,smoothstep(824-p.y,0,37));
      p.sub(center.set(side*(76+4*t),p.y,-7+15*t)).applyQuaternion(turn);
      p.add(center.lerpVectors(hip,knee,t+flex*.243*smoothstep(t,0,.095)));
      n.applyQuaternion(turn);
      return;
    }
    const leg=legs[p.x>0?1:0];
    const t=Math.max(0,824-p.y)/363;
    p.x+=t*(leg.knee.x-leg.hip.x-Math.sign(p.x)*4);
    p.z+=t*(leg.knee.z-leg.hip.z-15);
    p.y+=t*(leg.knee.y-leg.hip.y+363);
    p.add(offset);
  });
  draw(37594,40951,p=>p.add(offset));
  const {hip,knee}=legs[1];
  // Open the front edge when the bent left thigh pulls the gauze back.
  draw(40951,44332,p=>{
    const t=clamp((824-p.y)/363,0,1);
    if(legs[1].story) {
      const bend=smoothstep(knee.y,478,644);
      const spread=legs[1].flex;
      const raised=smoothstep(knee.y,675,807);
      p.x+=raised*(215-p.x*.47)*smoothstep(961-p.y,0,69);
      p.z-=raised*smoothstep(948-p.y,0,34)*65;
      p.x+=spread*smoothstep(912-p.y,0,109)*(142-85*raised);
      p.z+=spread*smoothstep(937-p.y,0,115)*smoothstep(p.z,0,74)*(93-65*raised);
      const edge=smoothstep(t,0,.5),swing=knee.z-hip.z;
      p.x+=edge*(12*bend+5)+t*(knee.x-hip.x);
      // As the knee rises, open the panel towards the outside instead
      // of stretching its front edge across the thigh.
      const open=smoothstep(Math.abs(swing),75,224)*smoothstep(t,.04,.36);
      p.x+=open*(92+(190+t*(knee.x-hip.x)-p.x)*.5)+smoothstep(t,.86,1)*35;
      p.z+=clamp(p.z/86,-1,1)*smoothstep(t,0,.27)*(22+39*bend);
      p.z+=t*(knee.z-hip.z-15);
      p.y+=t*(knee.y-hip.y+363)-edge*107*bend;
      p.x+=spread*17*edge;
      p.z-=legs[1].seated?153*smoothstep(t,0,.28):0;
      return;
    }
    p.z+=smoothstep(hip.z-knee.z,140,230)*smoothstep(810-p.y,0,150)*smoothstep(p.z,0,90)*48;
    p.z+=t*(knee.z-hip.z-15);
    p.z+=clamp(p.z/60,-1,1)*smoothstep(890-p.y,0,130)*Math.abs(knee.z-hip.z)*.17;
    p.y+=t*(knee.y-hip.y+363);
    p.x+=t*(knee.x-hip.x+12)+62*smoothstep(t,.05,.69)*smoothstep(Math.abs(knee.z-hip.z),120,270);
    p.add(offset);
  });
}

// Keep the centre of the upper neck ring inside the skull. Pivot the
// head there, not around the chin, when the chin drops towards the chest.
const socket=v(0,1484,-36);
function headPose(root,body,face,lean=v()) {
  const swing=new Quaternion().setFromUnitVectors(Y.clone().applyQuaternion(body),Y.clone().applyQuaternion(face));
  const angle=swing.angleTo(new Quaternion());
  const tilt=smoothstep(angle,.11,.68);
  // Soften only the excess pitch/roll on deep bows. Preserve yaw.
  if(angle>.66) face.premultiply(swing.clone().invert().slerp(new Quaternion(),.28+.72*.66/angle));
  const neck=new Quaternion().slerp(swing,.42).multiply(body);
  const base=v(0,1416,-36).sub(waist).applyQuaternion(body).add(root);
  const length=83+9*tilt;
  const top=v(0,length,0).add(lean).setLength(length).applyQuaternion(body.clone().slerp(neck,.5)).add(base);
  const center=chin.clone().sub(socket).applyQuaternion(face).add(top);
  return {neck,base,top,center,tilt};
}

function poseTorso(p,n,root,body,belt,head,q) {
  if(p.y<=1416) {
    q.slerpQuaternions(belt,body,smoothstep(p.y,985,1170));
    p.sub(waist).applyQuaternion(q).add(root);
  } else {
    const t=(p.y-1416)/68;
    q.slerpQuaternions(body,head.neck,t);
    p.y=0;
    p.z+=36;
    p.applyQuaternion(q).addScaledVector(head.base,1-t).addScaledVector(head.top,t);
  }
  n.applyQuaternion(q);
}

function poseKey(clip,key,rest,normals,code,hair,field) {
  const at=landmarks(clip.tracks[0],key);
  const floors=arms.map(l=>Math.min(...l.sole.map(id=>at(id).y)));
  const push=code==="c04"?Math.max(0,-Math.min(...floors)):0;
  const air=code==="c04"?smoothstep(key,8,11)*(1-smoothstep(key,16,21)):0;
  const tuck=code==="c04"?Math.max(0,1-Math.abs(key-10)*.6):0;
  // Raise the pelvis through takeoff without lifting the planted sandals.
  // C04 draws the knees up fastest at key 10 (zero based).
  // jumpPose already carries the whole actor along the field's arc.
  const lift=push+(field?0:air*122);
  const root=at(75,87).add(v(0,lift+187*tuck,-45));
  const head=at(9),line=at(482).sub(at(483));
  const yaw=turn(Y,Math.atan2(-line.z,line.x)*.65);
  const tilt=clamp(Math.atan2(head.z-root.z-16,head.y-root.y+lift+187*tuck),-.15,.82);
  const body=turn(X,tilt).multiply(yaw);
  const right=at(203).sub(at(4)).normalize();
  const up=at(5).sub(head).normalize().applyAxisAngle(right,-.516);
  const front=right.clone().cross(up).normalize();
  const face=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right,front.clone().cross(right),front));
  const skull=headPose(root,body,face),{center}=skull,belt=new Quaternion();
  const xyz=new Float32Array(rest.length),normal=new Float32Array(rest.length);
  const draw=painter(rest,normals,xyz,normal),q=new Quaternion();
  draw(0,3290,(p,n)=>{
    p.sub(chin).applyQuaternion(face).add(center);
    n.applyQuaternion(face);
  });
  hair(at,center.clone().sub(head),draw,code,key);
  draw(3290,16185,(p,n)=>poseTorso(p,n,root,body,belt,skull,q));
  // The landing swing passes the loose left panel midway through keys 20–21.
  const clearance=code==="c04"?.16*smoothstep(key,18,20)*(1-smoothstep(key,21,23)):0;
  const poses=arms.map(l=>armPose(l,at,root,body,yaw,clearance,code));
  arms.forEach((l,i)=>poseArm(l,poses[i],draw));
  const legs=arms.map((l,i)=>legPose(l,at,root,Math.max(0,floors[i]+lift),rest));
  arms.forEach((l,i)=>dressLeg(l,legs[i],draw));
  clothes(root,legs,draw);
  return {xyz,normal,arms:poses};
}

// C05 onwards use the same 523 source landmarks, even in the shorter
// triangle lists of Z16 and the later spells. Work in chest and belt
// coordinates so a turn, a sleeping pose and a fall can share the rig.
function frame(right,up) {
  const y=up.normalize(),z=right.clone().cross(y).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(y.clone().cross(z),y,z));
}

function align(base,axis,to) {
  return new Quaternion().setFromUnitVectors(axis.applyQuaternion(base).normalize(),to.normalize()).multiply(base);
}

function armGuide(l,at,root,body,code) {
  const {side}=l,h=side<0?167:337;
  const inverse=body.clone().invert();
  const local=p=>p.sub(root).applyQuaternion(inverse);
  const joint=local(at(...l.elbow)),wrist=local(at(...l.wrist));
  const across=at(h,h+2).sub(at(h+1,h+3)).applyQuaternion(inverse);
  const fingers=[8,23,30].map(i=>local(at(h+i,h+i+(i===23?2:1))).sub(wrist));
  const curl=fingers.map(p=>smoothstep(232-p.length(),18,95));
  const direction=fingers.reduce((p,f)=>p.addScaledVector(f,f.lengthSq()),v()).normalize();
  const hand=palmFrame(direction,across).multiply(inverseRestPalm);
  const hold=side<0 && code.startsWith("z") && code!=="z5031";
  if(hold) curl.fill(.87);
  // Crossing the chest, clasping the hands or reaching behind the back
  // needs clearance for the thicker cuffs, hair and the left hip panel.
  if(code==="j22" || code==="z20") {
    const back=smoothstep(-wrist.z,12,code==="z20"?71:102);
    joint.z-=back*125;
    wrist.z-=back*(side<0?152:93);
    const behind=smoothstep(-wrist.z,18,150);
    if(side<0) {
      wrist.y+=back*48;
      wrist.z-=behind*(code==="z20"?36:120);
    } else {
      wrist.z-=behind*27;
      wrist.y-=back*45+behind*46;
      wrist.x+=110*(1-behind)+87*(1-smoothstep(-wrist.z,124,233));
    }
  }
  if(code==="z19" || code==="c15") {
    joint.x+=side*38;
    wrist.x=side*Math.max(wrist.x*side,side>0?303:259);
    if(code==="z19") joint.z-=70;
    else wrist.x+=side*91;
  }
  if(code==="z03" && side>0) {
    wrist.z-=55+95*smoothstep(-wrist.z,40,155);
    joint.z-=63;
  }
  if(code==="c09" && side>0) wrist.x+=96;
  if(code==="c08" && side>0) {wrist.y-=69;joint.z+=175;}
  if(code==="c08" && side<0) joint.x-=58;
  if(code==="z18" && side<0) {
    joint.set(-341,449,-125);
    wrist.set(-390,685,-74);
  }
  if(code==="c11" && side<0) wrist.set(-34,253,339);
  if(code==="j07" && side<0) wrist.y+=99*smoothstep(wrist.y,30,180);
  if(code==="j01" || code==="j03") {
    const fold=smoothstep(wrist.y,-66,110);
    if(side<0) {
      wrist.y-=fold*61+24;
      wrist.z+=110*fold;
      joint.z+=133*fold;
    } else wrist.x+=fold*112;
  }
  if(code==="z17" && side>0) wrist.z+=130;
  if(code==="z5092" && side>0) {wrist.z+=160;joint.z+=90;}
  if(code==="z5081" || code==="z5111" || code==="z5091") {
    const cast=smoothstep(wrist.y,60,250);
    if(side<0) joint.x-=cast*110;
    else {wrist.x+=cast*122;wrist.y-=cast*80;}
  }
  if(code==="z5093") {
    const over=smoothstep(wrist.y,400,595);
    joint.x+=side*over*144;
    wrist.x+=side*over*280;
    if(side>0) {wrist.x+=216*(1-over);wrist.y+=60;}
  }
  if(code==="c052") {
    wrist.x+=side*115*smoothstep(wrist.y,465,600);
    if(side>0) {
      wrist.z+=106;
      joint.y-=95;
    }
  }
  if(side>0 && code.startsWith("z") && code!=="z5094") {
    const crossing=smoothstep(wrist.z,20,190)*(1-smoothstep(Math.abs(wrist.x),165,282));
    joint.z+=45*crossing;
    wrist.z+=28*crossing;
  }
  if(code==="z06" && side>0) {wrist.x+=48;joint.z+=56;}
  if(code==="z15" && side>0) wrist.y-=123;
  if(code==="z5031") {
    joint.x+=side*76;
    if(side>0) wrist.x+=75*(1-smoothstep(wrist.y,-38,114));
  }
  const front=smoothstep(wrist.z,42,172)*(1-smoothstep(Math.abs(wrist.x),160,315));
  const chest=1-smoothstep(wrist.y,340,550);
  wrist.z+=front*Math.max(0,315-wrist.z)*chest;
  joint.z+=smoothstep(joint.z,25,145)*(1-smoothstep(Math.abs(joint.x),156,268))*Math.max(0,249-joint.z);
  if(code==="c06") {
    joint.x+=side*50;
    wrist.x+=side*90;
  }
  if(code==="c10") wrist.z+=smoothstep(wrist.y,340,550)*95;
  return {joint,wrist,hand,curl};
}

function solveArm({side},{joint,wrist,hand,curl},body,root) {
  const start=v(135*side,354,-49);
  const upper=joint.clone().sub(start);
  const reach=wrist.clone().sub(start);
  // Keep the elbow outside the ribs, then aim the forearm at the
  // original wrist. Project only the component that would bend backwards.
  const lower=v();
  for(let i=0;i<3;i++) {
    const space=(58+95*smoothstep(upper.y,-30,185))*(1-smoothstep(Math.abs(upper.z),55,215));
    upper.x=side*Math.max(side*upper.x,space);
    upper.setLength(271.6);
    lower.copy(reach).sub(upper).setLength(275);
    if(i<2) upper.lerp(reach.clone().sub(lower),.36);
  }
  const back=X.clone().cross(upper).normalize();
  lower.addScaledVector(back,Math.min(0,-25-lower.dot(back)));
  lower.setLength(275);
  const axis=upper.clone().normalize();
  if(lower.dot(axis)<-178) lower.projectOnPlane(axis).setLength(210).addScaledVector(axis,-178);
  const a=align(body,v(63*side,-264,9),upper.applyQuaternion(body));
  const b=align(body,v(60*side,-264-3*side,43),lower.applyQuaternion(body));
  const palm=body.clone().multiply(hand);
  const down=v(0,-225,22).applyQuaternion(palm).normalize();
  const angle=down.angleTo(lower);
  if(angle>1) palm.premultiply(new Quaternion().setFromUnitVectors(down,lower.normalize())
    .slerp(new Quaternion(),1/angle));
  return {shoulder:start.applyQuaternion(body).add(root),a,b,hand:palm,curl};
}

function guideKey(clip,key,code) {
  const at=landmarks(clip.tracks[0],key);
  const right=at(224,271).sub(at(34,90));
  const belt=frame(right,at(87).sub(at(75)).cross(right));
  const root=at(75,87).sub(v(0,0,45).applyQuaternion(belt));
  const body=frame(at(482).sub(at(483)),at(9).sub(root).sub(v(0,0,16).applyQuaternion(belt)));
  const guides=arms.map(l=>armGuide(l,at,root,body,code));
  const lift=code==="z18"?120:code==="c09"?202:code==="z5091"?Math.max(0,646-root.y):0;
  root.y+=lift;
  return {at,root,body,belt,guides,lift};
}

// Solve the intersection of the two leg segments in the pelvis frame.
function fitKnee(hip,knee,ankle,foot,thigh,shin) {
  const up=hip.clone().sub(ankle);
  const reach=up.length();
  up.normalize();
  const forward=v(0,0,1).applyQuaternion(foot).lerp(Z,.38).projectOnPlane(up).normalize();
  const pole=knee.clone().sub(ankle).projectOnPlane(up);
  // The source pole is unreliable on a nearly straight leg. Between
  // keys it already comes from the corrected end poses.
  const radius=pole.length();
  pole.normalize();
  const weight=thigh===undefined?smoothstep(radius,15,90)*smoothstep(pole.dot(forward),-.2,.75):1;
  forward.lerp(pole,weight).normalize();
  thigh??=clamp(knee.distanceTo(hip),348,380);
  shin??=clamp(knee.distanceTo(ankle),300,332);
  // Share a small overreach instead of extending the thigh alone.
  const extra=Math.max(0,reach+1-shin-thigh);
  thigh+=extra*.5;
  shin+=extra*.5;
  const along=(reach*reach+shin*shin-thigh*thigh)/(2*reach);
  const height=Math.sqrt(Math.max(16*16,shin*shin-along*along));
  knee.copy(ankle).addScaledVector(up,along).addScaledVector(forward,height);
}

function soleHeight(rest,shoe,end,pivot,foot) {
  let bottom=Infinity;
  const p=v();
  for(let i=shoe;i<end;i++) bottom=Math.min(bottom,p.fromArray(rest,i*3).sub(pivot).applyQuaternion(foot).y);
  return bottom;
}

function storyLeg(l,rig,rest,code) {
  const {at,root,belt,lift}=rig;
  const {side,leg,end,sole}=l;
  const inverse=belt.clone().invert();
  const hip=v(76*side,-172,-7).add(waist),pivot=v(side*87,146,-16),shoe=leg+22*37;
  const knee=at(...l.knee),ankle=at(...l.ankle);
  const toe=at(sole[4]),heel=at(sole[5]),z=toe.clone().sub(heel).normalize();
  const x=ankle.clone().sub(heel).cross(z).normalize();
  const foot=frame(x,z.clone().cross(x));
  if(code==="c09") {
    knee.x=side<0?-12:210;
    ankle.x=side<0?-89:393;
    ankle.z+=54;
    knee.z+=64;
  }
  if(code==="z5091") knee.z+=lift*.47;
  knee.y+=lift;
  ankle.y+=lift;
  const floor=code==="c09"?0:Math.max(0,Math.min(...sole.map(id=>at(id).y))+(code==="z5091"?0:lift));
  const tuck=code==="c05" || code==="c052"?smoothstep(floor,275,480)*91:0;
  for(let pass=0;pass<2;pass++) {
    const bottom=soleHeight(rest,shoe,end,pivot,foot);
    ankle.y=floor+2-bottom-tuck;
    if(!pass) {
      const shin=align(foot,Y.clone(),knee.clone().sub(ankle));
      const bend=foot.angleTo(shin);
      if(bend<.88) break;
      foot.slerp(shin,1-.88/bend);
    }
  }
  foot.premultiply(inverse);
  for(const point of [knee,ankle]) point.sub(root).applyQuaternion(inverse).add(waist);
  knee.x=side*Math.max(side*knee.x,62);
  if(code==="c11" || code==="z03" || code==="z20" || code==="z5111") {
    ankle.x=side*Math.max(side*ankle.x,98);
    knee.x=side*Math.max(side*knee.x,83);
  }
  return bendLeg({hip,knee,ankle,foot,shoe,pivot,seated:code==="c09",floor:floor+2-tuck});
}

function bendLeg(leg,thigh,shin) {
  const {hip,knee,ankle,foot}=leg;
  fitKnee(hip,knee,ankle,foot,thigh,shin);
  const thighQ=new Quaternion().setFromUnitVectors(Y,hip.clone().sub(knee).normalize());
  const shinQ=align(foot,Y.clone(),knee.clone().sub(ankle));
  const flex=smoothstep(thighQ.angleTo(new Quaternion()),.54,1.4);
  return {...leg,thighQ,shinQ,story:true,flex};
}

// During a fast turn, interpolating the mesh directly shortens both
// segments and flattens the sandal. Keep the foot on its sampled floor,
// interpolate segment lengths, and use the key knees as the bend guide.
function legBetween(a,b,t,rest,end,root,belt) {
  const foot=a.foot.clone().slerp(b.foot,t);
  const floor=MathUtils.lerp(a.floor,b.floor,t);
  const ankle=a.ankle.clone().lerp(b.ankle,t);
  const bottom=soleHeight(rest,a.shoe,end,a.pivot,belt.clone().multiply(foot));
  const y=ankle.clone().sub(waist).applyQuaternion(belt).y+root.y;
  ankle.add(v(0,floor-bottom-y,0).applyQuaternion(belt.clone().invert()));
  const knee=a.knee.clone().lerp(b.knee,t);
  const length=id=>MathUtils.lerp(a.knee.distanceTo(a[id]),b.knee.distanceTo(b[id]),t);
  return bendLeg({...a,ankle,knee,foot},length("hip"),length("ankle"));
}

function lockTarget(mid,code,side,ring) {
  const target=mid.clone();
  const low=1-smoothstep(mid.y,335,462);
  const near=(1-smoothstep(Math.abs(mid.x),178,250))*low;
  // Sleeping and backward sweeps keep the locks behind the shoulders.
  if(code==="c11") {
    target.x+=side*(ring===158?12:81);
    target.z-=near*158;
    return target;
  }
  if(code==="z5031" || (code==="z09" && side<0)) {
    target.z-=(1-smoothstep(mid.y,370,535))*Math.max(0,mid.z+(ring===158?186:214));
    return target;
  }
  // Ease forward locks away from the collar and across folded arms.
  const front=code==="c15" ? 1 : smoothstep(mid.z,-154,-57);
  target.z+=Math.max(0,188-mid.z)*near*front;
  target.x-=front*near*clamp(mid.x,-104,104)*.48;
  target.z-=front*near*Math.max(0,mid.z-191)*.52;
  if(code==="z18" && side<0) {
    target.x+=125;
    target.z-=ring===158?142:49;
  }
  if(code==="z18" && side>0) target.x+=56;
  if(code==="c052" || code==="c15") {
    target.x=side*clamp(target.x*side,54,82);
    target.z=Math.max(target.z,ring===158?115:192);
  }
  if(code==="z03") target.x-=side*near*36;
  if(side>0 && (code==="c08" || code==="z5092" || code==="z5094")) target.y+=near*106;
  if(side>0 && (code==="z04" || code==="z01" || code==="z02" || code==="z05" ||
    code==="z14" || code==="z15" || code==="z03" || code==="z06" || code==="z09")) {
    target.z-=near*12;
    target.x-=near*32;
  }
  if(code==="j01" || code==="j03") target.y+=near*122;
  if(code==="z06" && ring!==158) {
    target.x=side*clamp(target.x*side,42,74);
    target.z=Math.max(target.z,(side>0?174:213)*low);
  }
  if(code==="z09" && side>0) {
    target.x=Math.min(target.x,88);
    target.z=Math.max(target.z,169*low);
  }
  if(code==="z03" && side<0) target.y+=near*81;
  if(code==="z20" && side<0) target.x+=116*smoothstep(mid.z,107,180);
  if(code==="z5081" || code==="z5111") {
    const cast=smoothstep(target.y,295,448)*smoothstep(target.z,186,299);
    target.x-=cast*target.x*.48;
    target.y-=cast*88;
  }
  return target;
}

function storyKey(_clip,key,rest,normals,code,hair,rig) {
  const pose=rig(key),{at,root,body,belt,guides}=pose;
  const head=at(9),right=at(203).sub(at(4)).normalize();
  const up=at(5).sub(head).normalize().applyAxisAngle(right,-.516);
  const face=frame(right,up);
  // Lean away from the raised right arm to clear the dangling earring.
  const lean=code==="c052"?v(29,0,-27):code==="z5093"?v(14,0,0):v();
  lean.multiplyScalar(smoothstep(guides[0].wrist.y,428,635));
  const skull=headPose(root,body,face,lean),{center}=skull;
  const offset=center.clone().sub(head);
  // The free ends follow the authored sweeps around the shoulders. Only
  // the roots track the skull tightly when it tilts.
  const sweep=v(3,465+82*skull.tilt,16).applyQuaternion(body).add(root).sub(center);
  // In the held guard the locks hang below the chin, between the arms.
  if(code==="z14" || code==="z141") sweep.multiplyScalar(.18);
  const xyz=new Float32Array(rest.length),normal=new Float32Array(rest.length);
  const draw=painter(rest,normals,xyz,normal),q=new Quaternion();
  draw(0,3290,(p,n)=>{
    p.sub(chin).applyQuaternion(face).add(center);
    n.applyQuaternion(face);
  });
  const inverse=body.clone().invert();
  const shifts=new Map();
  hair(id=>{
    const p=at(id);
    if((id>=158 && id<=166) || (id>=328 && id<=336)) {
      // Move each triangular section together to preserve its thickness.
      const first=id-(id%170-158)%3;
      if(!shifts.has(first)) {
        const shift=sweep.clone().multiplyScalar(first%170===158?.38:first%170===161?.83:1);
        const mid=at(first,first+1,first+2).add(offset).add(shift).sub(root).applyQuaternion(inverse);
        const target=lockTarget(mid,code,id<170?-1:1,first%170);
        shifts.set(first,target.sub(mid).applyQuaternion(body).add(shift));
      }
      p.add(shifts.get(first));
    }
    return p;
  },offset,draw,code,key);
  draw(3290,16185,(p,n)=>poseTorso(p,n,root,body,belt,skull,q));
  const legs=arms.map(l=>storyLeg(l,pose,rest,code));
  lowerBody(draw,legs,root,belt);
  arms.forEach((l,i)=>poseArm(l,solveArm(l,guides[i],body,root),draw));
  return {xyz,normal,guides,body,root,belt,legs};
}

function lowerBody(draw,legs,root,belt) {
  const local=(a,b,move)=>draw(a,b,(p,n,i)=>{
    move(p,n,i);
    p.sub(waist).applyQuaternion(belt).add(root);
    n.applyQuaternion(belt);
  });
  arms.forEach((l,i)=>dressLeg(l,legs[i],local));
  clothes(waist,legs,local);
}

function armBetween(from,to,t,i) {
  const root=v().lerpVectors(from.root,to.root,t);
  const body=new Quaternion().slerpQuaternions(from.body,to.body,t);
  const a=from.guides[i],b=to.guides[i];
  return solveArm(arms[i],{
    joint:v().lerpVectors(a.joint,b.joint,t),
    wrist:v().lerpVectors(a.wrist,b.wrist,t),
    hand:new Quaternion().slerpQuaternions(a.hand,b.hand,t),
    curl:a.curl.map((c,j)=>MathUtils.lerp(c,b.curl[j],t))
  },body,root);
}

function storyBetween(from,to,t,rest,normals,xyz,normal) {
  if(!t) return;
  const draw=painter(rest,normals,xyz,normal,1/.395);
  arms.forEach((l,i)=>poseArm(l,armBetween(from,to,t,i),draw));
  if(from.belt.angleTo(to.belt)>.25 || from.legs.some((leg,i)=>
    leg.thighQ.angleTo(to.legs[i].thighQ)>.25 || leg.shinQ.angleTo(to.legs[i].shinQ)>.25)) {
    const belt=from.belt.clone().slerp(to.belt,t),root=from.root.clone().lerp(to.root,t);
    const legs=arms.map((l,i)=>legBetween(from.legs[i],to.legs[i],t,rest,l.end,root,belt));
    lowerBody(draw,legs,root,belt);
  }
}

export function casualMotion(geometry,clip,code,field=false) {
  const hair=locks(geometry);
  if(travel[code]) return motionSampler(geometry,clip,code,poseKey,hair,()=>field,between);
  const cache=[],rig=k=>cache[k]??=guideKey(clip,k,code);
  const sample=motionSampler(geometry,clip,code,storyKey,hair,()=>rig,storyBetween);
  // Trails request earlier ticks. Re-evaluate only the right arm without
  // moving the live mesh or changing the original weapon rotation.
  sample.grip=(position,time)=>{
    const ticks=clip.timeline,a=keyAt(ticks,time),b=Math.min(a+1,ticks.length-1);
    const t=a===b?0:(time-ticks[a])/(ticks[b]-ticks[a]);
    const arm=armBetween(rig(a),rig(b),t,0);
    position.copy(v(-63,-264,9).applyQuaternion(arm.a)).add(arm.shoulder)
      .add(v(-60,-261,43).applyQuaternion(arm.b))
      .add(v(22,-100,18).applyQuaternion(arm.hand)).multiplyScalar(1/.395);
  };
  return sample;
}
