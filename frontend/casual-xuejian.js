// ROLE/104 C02–04 use the same 568-point layout as C01. Measurements are
// millimetres, +Z forward. Piece boundaries follow build_xuejian.py.
import {MathUtils,Matrix4,Quaternion,Vector3} from "three";
import {keyAt} from "/motion.js";
import {motionSampler} from "./casual-motion.js";
import {hairPatch} from "./casual-hair.js";

const {clamp,smoothstep}=MathUtils;
const v=(x,y,z)=>new Vector3(x,y,z);
const X=v(1,0,0),Y=v(0,1,0),Z=v(0,0,1);
const turn=(axis,t)=>new Quaternion().setFromAxisAngle(axis,t);
const neck=4385,skirt=16000,bangle=42296,end=42933;
const waist=v(0,937,0),chin=v(2,1271,24);
const travelFrames={c01:13,c02:9,c03:18,c04:20};
const layouts=new Map();
for(const [size,actions] of [
  [568,"c01 c02 c03 c04 c05 c052 c06 c07 c08 c09 c10 c12 c13 c14 c15 "+
       "j01 j03 j06 j09 j10 j14 j17 j18 j30 j31 j34 j341 "+
       "z01 z03 z04 z05 z06 z061 z09 z10 z11 z12 z14 z141 z142 z15 z16 z19 z50 "+
       "z5011 z5012 z5013 z5041 z5042 z5051 z5052 z5061 z5062 z5071 z5081 z5091 z5092 z5093"],
  [571,"j02 j04 j05 j11 j13 j16 j28 j29 z17 z20"],
  [567,"z18"]
]) for(const code of actions.split(" ")) layouts.set(code,size);
const limbs=[
  {side:-1,cap:23242,arm:25743,leg:26358,end:32769,
   shoulder:[346,347],elbow:[279,280,281,282],wrist:[283,284,285,290],
   knee:[269,270,271,272],ankle:[295,296,297,298],heel:343,toe:340,sole:[266,267,275,276,286,340,343]},
  {side:1,cap:32769,arm:35270,leg:35885,end:bangle,
   shoulder:[130,131],elbow:[58,59,60,61],wrist:[62,63,64,69],
   knee:[48,49,50,51],ankle:[75,76,77,78],heel:125,toe:122,sole:[45,46,54,55,65,122,125]}
];

// J31 and J34 put the prop before Xuejian. J341 puts her first.
export function bodyTrack(clip,code) {
  return clip.tracks.find(t=>t.stride===2+4*layouts.get(code));
}

export function supportsCasual(clip,code) {
  if(travelFrames[code] && (clip.tracks.length!==1 || travelFrames[code]!==clip.timeline.length)) return false;
  const track=bodyTrack(clip,code);
  return !!track && track.ticks.length===clip.timeline.length &&
    track.ticks.every((t,i)=>t===clip.timeline[i]);
}

export function checkCasualMesh(geometry) {
  if(geometry.attributes.position.count!==end || geometry.index.count!==71900*3)
    throw Error("雪见常服动作网格不匹配");
}

// The GLB breath peaks at the middle of C01. Layer a second, smooth
// lift over its existing keys. Carry the head, collar and both shoulders
// together and fade to zero at the belt. The hands follow the elbows.
export function breathe(geometry,phase) {
  const p=geometry.attributes.position.array;
  const amount=(1-Math.cos(2*Math.PI*phase))*.5/.395;
  if(!amount) return;
  function lift(first,last,arm) {
    for(let i=3*first;i<3*last;i+=3) {
      const y=p[i+1]*.395;
      const w=arm ? .56+.44*smoothstep(y,730,1150) : i<3*neck ? 1 : smoothstep(y,940,1150);
      p[i+1]+=amount*10*w;
      p[i+2]+=amount*3*w;
    }
  }
  lift(0,skirt,false);
  for(const l of limbs) lift(l.cap,l.leg,true);
  lift(bangle,end,true);
}

function landmarks(track,key) {
  const start=key*track.stride+2;
  return (...ids)=>{
    const p=v();
    for(const id of ids) {
      // Z18 merges skirt corner 214 into 127. The 571-point layout
      // only splits three outer sleeve seams after the original points.
      const i=start+4*(track.stride===567*4+2 && id>214?id-1:id);
      p.x+=track.values[i];p.y+=track.values[i+1];p.z+=track.values[i+2];
    }
    return p.multiplyScalar(.395/ids.length);
  };
}

// C01 GLB corners -> MV3 controls. Keep UV duplicates on the two separate
// pendants and the six fringe sections. Some fly up even when the head
// itself is almost stationary. Only these sheets need new Loop stencils.
function hairMotion(geometry) {
  const corners=new Map();
  function bind(start,ids) {
    ids.forEach((id,i)=>corners.set(start+i,id));
  }
  bind(106,[181,180,178,179,148]);
  bind(330,[392,389,391,390,362]);
  bind(180,[218,103,210,203,218,103,219,210,222,218,220,221,210,222,220,223]);
  bind(198,[210,224,202,109,225,227,109,226,210,225,226,228,228,108,
    202,229,109,230,232,108,231,109,230,231,233,230,233,231]);
  bind(385,[423,417,203,103,423,424,427,417,425,426,428]);
  bind(398,[417,412,429,327,430,432,327,417,431,430,431,433,433,326,
    434,412,327,435,437,326,327,436,435,436,438,435,436,438]);
  // Match the original HD fringe's low smoothing at the tips. The
  // pendant roots share the rigid ornament in HD, so pin this boundary.
  const front=hairPatch(geometry,corners,6736,82,({inputs})=>{
    const ids=Array.from(corners.values());
    return inputs.map(i=>{
      const id=ids[i];
      if(id===148 || id===362) return .03;
      if([223,228,233,428,433,438].includes(id)) return .05;
      if([103,108,109,202,203,210,326,327,412,417].includes(id)) return .065;
      return (id>=178 && id<=181) || (id>=389 && id<=392) ? 1 : .55;
    });
  });
  const back=hairPatch(geometry,new Map([[171,205],[172,204],[173,206],[174,23],[175,207],
    [176,208],[380,414],[381,413],[382,415]]),6736,8,()=>[.55,.55,.55,.55,.05,.05,.55,.55,.05]);
  const p=v();
  return (at,offset,xyz,normals,clearance=v(0,0,-24))=>{
    for(const {ids,weld,input,targets,patch,refs,position,normal} of [front,back]) {
      weld.forEach((point,i)=>{
        const id=ids[point];
        const guide=at(id).add(offset);
        if(id===208 || id===415) guide.add(clearance);
        guide.toArray(input,3*i);
      });
      patch.sample(input);
      for(let i=0;i<targets.length;i++) {
        p.fromBufferAttribute(position,refs[i]).toArray(xyz,targets[i]*3);
        p.fromBufferAttribute(normal,refs[i]).toArray(normals,targets[i]*3);
      }
    }
  };
}

function armPose({side,shoulder,elbow,wrist},at,body,root,yaw) {
  const local=yaw.clone().invert();
  const joint=at(...elbow);
  const upper=joint.clone().sub(at(...shoulder)).applyQuaternion(local);
  const lower=at(...wrist).sub(joint).applyQuaternion(local);
  // Constrain signed flexion in the moving shoulder frame, including
  // the reversal of the backswing. Preserve the bend built into C01.
  const swing=clamp(Math.atan2(upper.z,-upper.y),-1.22,1.08);
  const reach=clamp(Math.atan2(lower.z,-lower.y),swing+.21,Math.min(2.08,swing+1.63));
  const spread=clamp((side*upper.x-25)/260,.02,.24);
  const across=clamp((side*lower.x-42)/240,-.68,.25)*smoothstep(Math.abs(reach),.25,1.22);
  const a=yaw.clone().multiply(turn(X,-swing-.072)).multiply(turn(Z,side*spread));
  const b=yaw.clone().multiply(turn(X,.204-reach)).multiply(turn(Z,side*across));
  return {shoulder:v(side*133,237,1).applyQuaternion(body).add(root),upper:a,lower:b};
}

function sleeve({side,cap,arm,leg},{shoulder,upper:a,lower:b},draw) {
  const start=v(side*133,1174,1),pivot=v(side*169,913,-18);
  const elbow=pivot.clone().sub(start).applyQuaternion(a).add(shoulder);
  const q=new Quaternion();
  draw(cap,arm,(p,n)=>{
    q.copy(a).slerp(b,.58*smoothstep(995-p.y,0,110));
    p.sub(pivot).applyQuaternion(q).add(elbow);
    n.applyQuaternion(q);
  });
  function forearm(p,n) {
    p.sub(pivot).applyQuaternion(b).add(elbow);
    n.applyQuaternion(b);
  }
  draw(arm,leg,forearm);
  if(side<0) draw(bangle,end,forearm);
}

function boot(limb,at,root,floor,rest,draw) {
  const {side,leg,end}=limb;
  const sock=leg+12*33,shoe=sock+7*49+2*49*8;
  const original=at(...limb.knee),ankle=at(...limb.ankle);
  const hip=root.clone().add(v(side*65,-161,5));
  const toe=at(limb.toe),heel=at(limb.heel);
  const pivot=v(side*92,190,-14),foot=new Quaternion(),tmp=v();
  let pitch=clamp(Math.atan2(heel.y-toe.y,toe.z-heel.z),-.52,1.94);
  ankle.x=root.x+side*(92+clamp((side*ankle.x-104)*.42,-8,27));
  ankle.z-=Math.sin(pitch)*30;
  const knee=v(root.x+side*82);
  // Take segment lengths from the original knee, constrained by C01.
  // Use the forward intersection of the two joint arcs.
  original.y+=17+root.y-at(15,16).y;
  // Set the whole boot down on its heel or its raised toe. Limit the
  // ankle angle against the shin and keep the knee ahead of the hip-ankle line.
  const thighLength=clamp(original.distanceTo(hip),254,280);
  for(let pass=0;pass<3;pass++) {
    foot.setFromAxisAngle(X,pitch);
    let low=Infinity;
    for(let i=shoe;i<end;i++)
      low=Math.min(low,tmp.fromArray(rest,3*i).sub(pivot).applyQuaternion(foot).y);
    ankle.y=floor+2-low;
    const dy=hip.y-ankle.y,dz=ankle.z-hip.z;
    const distance=Math.hypot(dy,dz);
    const shinLength=clamp(original.distanceTo(ankle),295,325);
    const along=(distance*distance+thighLength**2-shinLength**2)/(2*distance);
    const rise=Math.sqrt(Math.max(14**2,thighLength**2-along**2));
    knee.y=hip.y+(dz*rise-dy*along)/distance;
    knee.z=hip.z+(dz*along+dy*rise)/distance;
    const bend=Math.atan2(knee.z-ankle.z,knee.y-ankle.y);
    pitch=clamp(pitch,bend-.56,bend+.56);
  }
  const shin=new Quaternion().setFromUnitVectors(Y,knee.clone().sub(ankle).normalize());
  const thigh=new Quaternion().setFromUnitVectors(Y,hip.clone().sub(knee).normalize());
  dressLeg(limb,{knee,ankle,hip,shin,thigh,foot,pivot,shoe},draw);
  return {knee,ankle};
}

function drape(root,legs,draw) {
  const front=Math.max(0,...legs.map(l=>l.knee.z-root.z));
  const back=Math.max(0,...legs.map(l=>root.z-l.knee.z));
  const kick=smoothstep(Math.max(...legs.map(l=>l.ankle.y-root.y)),-510,-275);
  const stride=(legs[1].knee.z-legs[0].knee.z)/370;
  // One continuous deformation for the ten pleats, their insets, the
  // rolled hems and the lining. The belt stays fixed to the jacket.
  draw(skirt,limbs[0].cap,(p,n)=>{
    const t=clamp((930-p.y)/282,0,1),dz=p.z-9;
    const reach=dz>0?front:back;
    const depth=1+reach*.0049*smoothstep(t,0,.92);
    p.x*=1+t*.085;
    p.z=9+dz*depth;
    p.y+=t*t*(reach*.24*smoothstep(Math.abs(dz),0,85)+stride*p.x*.06+kick*70*smoothstep(-dz,0,120));
    n.z/=depth;
    n.y+=Math.abs(n.z)*reach*.002;
    n.normalize();
    p.sub(waist).add(root);
  });
}

function painter(rest,normals,xyz,normal,scale=1) {
  const p=v(),n=v();
  return (start,end,move)=>{
    for(let i=start*3;i<end*3;i+=3) {
      move(p.fromArray(rest,i),n.fromArray(normals,i));
      p.multiplyScalar(scale).toArray(xyz,i);
      n.toArray(normal,i);
    }
  };
}

// Linear vertex blends shorten the forearms by a third during the rapid
// C04 swing. Rotate each segment about its own joint instead, including
// the rolled sleeve, fingers and bracelet. Never mutate the cached keys.
function swingArms(from,to,t,rest,normals,xyz,normal) {
  if(!t) return;
  const draw=painter(rest,normals,xyz,normal,1/.395);
  limbs.forEach((limb,i)=>{
    const a=from.arms[i],b=to.arms[i];
    sleeve(limb,{
      shoulder:v().lerpVectors(a.shoulder,b.shoulder,t),
      upper:new Quaternion().slerpQuaternions(a.upper,b.upper,t),
      lower:new Quaternion().slerpQuaternions(a.lower,b.lower,t)
    },draw);
  });
}

function poseKey(clip,key,rest,normals,code,hair,field) {
  const at=landmarks(clip.tracks[0],key);
  // C04 pushes both feet below the origin during take-off. Move the
  // whole pose up with the planted toes instead of shortening the shins.
  // Only the viewer needs extra airborne lift. In the field jumpPose
  // moves the whole actor. Keep the hip correction for leg length in both.
  const ground=limbs.map(l=>Math.min(...l.sole.map(i=>at(i).y)));
  const push=clamp(-Math.max(...ground),0,170);
  const air=code==="c04" && key>=7 && key<=14 ? 1-smoothstep(key,7,15) : 0;
  const lift=code==="c04"?push+(field?0:air*67):0;
  const root=at(15,16).sub(v(0,0,20));
  const head=at(0,2);
  const line=at(130,131).sub(at(346,347));
  const yaw=turn(Y,Math.atan2(-line.z,line.x));
  const tilt=clamp(Math.atan2(head.z-root.z-24,head.y-root.y),-.2,.66);
  root.y+=lift+air*85;
  const body=turn(X,tilt).multiply(yaw);
  const right=at(95).sub(at(315)).normalize();
  const up=right.clone().cross(at(2).sub(at(0))).normalize();
  const face=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right,up,right.clone().cross(up)));
  const center=v(0,334,0).applyQuaternion(turn(X,tilt)).add(root).add(v(2,0,24));
  // The head stays upright in C04 while the back of the collar rises.
  center.y+=37*smoothstep(tilt,.1,.65);
  const offset=center.clone().sub(head);
  const xyz=new Float32Array(rest.length),normal=new Float32Array(rest.length);
  const draw=painter(rest,normals,xyz,normal),q=new Quaternion();
  draw(0,neck,(p,n)=>{
    p.sub(chin).applyQuaternion(face).add(center);
    n.applyQuaternion(face);
  });
  hair(at,offset,xyz,normal);
  draw(neck,skirt,(p,n)=>{
    q.identity().slerp(body,smoothstep(p.y,964,1150));
    p.sub(waist).applyQuaternion(q).add(root);
    n.applyQuaternion(q);
  });
  const arms=limbs.map(l=>armPose(l,at,body,root,yaw));
  limbs.forEach((limb,i)=>sleeve(limb,arms[i],draw));
  const legs=limbs.map((l,i)=>boot(l,at,root,Math.max(0,ground[i]+lift),rest,draw));
  drape(root,legs,draw);
  return {xyz,normal,arms};
}

// Work in moving anatomical frames. J30 is carried horizontally, Z18 is
// lying on one side and Z5012 turns upside down. World Y is only the floor.
function frame(right,up) {
  const z=right.clone().cross(up).normalize(),y=up.clone().normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(y.clone().cross(z),y,z));
}

function rotateFrom(q,source,target) {
  return new Quaternion().setFromUnitVectors(source.applyQuaternion(q).normalize(),target.normalize()).multiply(q);
}

function armGuide(limb,at,body,root,code) {
  const {side}=limb;
  const local=body.clone().invert();
  const elbow=at(...limb.elbow),wrist=at(...limb.wrist);
  const hand=side<0?at(482,483,487,489,494,495,496,497):at(520,521,525,527,532,533,534,535);
  const target=wrist.lerp(hand,.48).sub(root).applyQuaternion(local);
  const pole=elbow.sub(root).applyQuaternion(local);
  // Local palm targets for the lap, clasped hands, basket and hip.
  // Keep the reach in J13 behind the back all the way through release.
  if(code==="c09") target.set(side*124,-35,323);
  if(code==="j03" && side>0) {
    // Rest the fingertips at ground level at the bottom of the squat.
    const up=Y.clone().applyQuaternion(local);
    target.addScaledVector(up,Math.max(0,97-root.y-target.dot(up)));
    target.x=Math.max(target.x,214);
  }
  if(code==="j09") target.lerp(v(side*96,210,216),smoothstep(target.y,-78,154));
  if(code==="j13") {
    const back=smoothstep(-target.z,116,212);
    target.lerp(v(side*88,-175,-236),back);
    pole.lerp(v(side*194,8,-137),back);
  }
  if(code==="j17") target.x+=side*23*(1-smoothstep(Math.abs(target.x),45,122));
  if(code==="j31") target.set(-142+side*65,36,385);
  if(code==="j11" || code==="z19" || code==="c14") {
    const touch=smoothstep(side*pole.x,227,275)*(1-smoothstep(side*target.x,158,230));
    target.lerp(v(side*166,4,90),touch);
    pole.lerp(v(side*358,85,-140),touch);
  }
  if(code==="z18") {
    target.x+=side*47;
    if(side<0) target.addScaledVector(Y.clone().applyQuaternion(local),35);
    pole.x+=side*62;
  }
  // Route the forearm outside the fitted coat and the flared hem.
  const down=1-smoothstep(target.y,-248,20);
  const front=smoothstep(target.z,65,225);
  const gap=1-smoothstep(Math.abs(target.z),75,245);
  if(Math.abs(target.x)<220 && target.y<280) {
    if((code==="j13" || target.z < -119) && side*target.x<158) {
      target.z=Math.min(target.z,-156-down*62);
    } else if(front>.28 || side*target.x<68) {
      target.z=Math.max(target.z,190+down*49);
    } else target.x=side*Math.max(side*target.x,(162+down*76)*gap);
  }
  return {target,pole};
}

// Resolve a two-link chain to the palm, keeping the original elbow on the
// flexing side of the shoulder-to-hand line. Re-solve between keys so
// a quick change of direction cannot straighten and reverse the joint.
function solveArm({side},{target,pole},body,root) {
  const start=v(side*133,237,1);
  const upper=pole.clone().sub(start).setLength(264);
  const lower=v(),bend=v();
  const brace=smoothstep(side*pole.x,280,346)*(1-smoothstep(target.y,-10,120));
  // Start with the measured upper arm. Move the elbow as little as
  // possible for a straight reach, especially with hands at the sides.
  for(let i=0;i<5;i++) {
    lower.copy(target).sub(start).sub(upper).setLength(320);
    if(i) upper.lerp(target.clone().sub(start).sub(lower),.46-.45*brace);
    // Keep the sleeve outside the fitted coat, and pass raised arms
    // round the head, even when the reach is almost vertical.
    const depth=Math.abs(upper.z);
    const clearance=68*(1-smoothstep(depth,70,210))
      +102*smoothstep(upper.y,12,220)*(1-smoothstep(depth,124,254));
    upper.x=side*Math.max(side*upper.x,clearance);
    upper.setLength(264);
  }
  lower.copy(target).sub(start).sub(upper).setLength(320);
  bend.crossVectors(X,upper).normalize();
  lower.addScaledVector(bend,Math.min(0,-37-lower.dot(bend)));
  // Tight folds can otherwise put the hand through the shoulder cap.
  const axis=upper.clone().normalize();
  if(lower.dot(axis)<-201) lower.projectOnPlane(axis).setLength(249).addScaledVector(axis,-201);
  const a=rotateFrom(body,v(side*36,-261,-19),upper.applyQuaternion(body));
  const b=rotateFrom(body,v(side*49,-233,48),lower.applyQuaternion(body));
  return {shoulder:start.applyQuaternion(body).add(root),upper:a,lower:b};
}

function legPose(limb,at,root,belt,rest,code) {
  const {side,leg,end}=limb,shoe=leg+12*33+7*49+2*49*8;
  const heel=at(limb.heel),toe=at(limb.toe),z=toe.clone().sub(heel).normalize();
  const ankle=at(...limb.ankle);
  const knee=at(...limb.knee);
  if(code==="j03") {
    const squat=1-smoothstep(root.y,485,670);
    knee.y+=squat*99;
    ankle.z+=squat*71;
  }
  if(code==="j31") {
    ankle.x+=side*43;
    ankle.z-=side*16;
    knee.x+=side*12;
  }
  if(code==="z18") knee.y+=side*27+23;
  if(code==="z5051" || code==="z5052") {
    const tuck=1-smoothstep(root.y,685,870);
    const space=v(side*44*tuck,0,0).applyQuaternion(belt);
    knee.add(space);
    ankle.addScaledVector(space,1.38);
  }
  const x=at(...limb.ankle).sub(heel).cross(z).normalize();
  const foot=frame(x,z.clone().cross(x));
  ankle.addScaledVector(Y.clone().applyQuaternion(foot),-29);
  const floor=Math.max(0,Math.min(...limb.sole.map(id=>at(id).y)))+(code==="z18"?38+side*33:0);
  const pivot=v(side*92,190,-14),p=v();
  // The original short shoes can turn through the shin on a deep
  // crouch. Limit the taller boot shaft, then re-seat the entire sole.
  const shin=new Quaternion();
  for(let pass=0;pass<3;pass++) {
    let low=Infinity;
    for(let i=shoe;i<end;i++)
      low=Math.min(low,p.fromArray(rest,3*i).sub(pivot).applyQuaternion(foot).y);
    ankle.y=floor+2-low;
    shin.copy(rotateFrom(foot,Y.clone(),knee.clone().sub(ankle)));
    const angle=foot.angleTo(shin);
    if(angle<.68 || pass===2) break;
    foot.slerp(shin,1-.67/angle);
  }
  return {knee,ankle,shin,foot,pivot,shoe};
}

function dressLeg({side,leg,end},{knee,ankle,hip,shin,thigh,foot,pivot,shoe,opening},draw) {
  const fit=!!opening;
  const rim=opening??new Quaternion();
  const center=v(),q=new Quaternion();
  const cuff=v(0,83,0).applyQuaternion(foot).add(ankle);
  const up=hip.clone().sub(knee).normalize(),down=knee.clone().sub(cuff).normalize();
  const turnKnee=new Quaternion().setFromUnitVectors(down,up);
  const hinge=rotateFrom(foot,Y.clone(),down.clone());
  const tucked=fit?1-smoothstep(down.dot(up),-.22,.29):0;
  const fold=new Quaternion();
  draw(leg,shoe,(p,n)=>{
    const y=p.y;
    if(fit && y<=273) center.copy(ankle).lerp(cuff,(y-190)/83);
    else if(fit && y<505) center.copy(cuff).lerp(knee,(y-273)/232);
    else if(y<=505) center.copy(ankle).lerp(knee,(y-190)/315);
    else center.copy(knee).lerp(hip,(y-505)/271);
    const bend=fit?smoothstep(y,266,369):smoothstep(y,214,314);
    q.copy(foot).slerp(shin,bend).slerp(thigh,smoothstep(y,420,580));
    // At full flexion the two tubes nearly double back. Turn the
    // skin around the knee hinge independent of the boot's roll.
    if(tucked && y>=391) {
      q.slerp(fold.identity().slerp(turnKnee,smoothstep(y,435,578)).multiply(hinge),tucked);
    }
    p.x-=side*(92-10*smoothstep(y,320,505)-17*smoothstep(y,505,776));
    p.z+=14-19*smoothstep(y,330,505);
    p.y=0;
    // Attach the top ring parallel to the lining. The knee can rise
    // without pulling one edge of the thigh out through the pleats.
    if(y>580) {
      const join=smoothstep(y,580,776);
      q.slerp(rim,join);
      if(fit) p.multiplyScalar(1-.08*join);
    }
    p.applyQuaternion(q).add(center);
    n.applyQuaternion(q);
  });
  draw(shoe,end,(p,n)=>{
    p.sub(pivot).applyQuaternion(foot).add(ankle);
    n.applyQuaternion(foot);
  });
}

// The skirt and the upper legs bend about the same axis. The opening
// follows both thighs. The belt stays attached to the short jacket.
function pleats(root,belt,legs,draw,code) {
  const inverse=belt.clone().invert();
  const knees=legs.map(l=>l.knee.clone().sub(root).applyQuaternion(inverse));
  const [a,b]=knees;
  const mid=v().lerpVectors(a,b,.5);
  const slope=new Quaternion().setFromUnitVectors(v(0,-1,0),mid.normalize());
  const opening=belt.clone().multiply(slope);
  const span=b.sub(a).applyQuaternion(slope.clone().invert());
  const sx=Math.max(0,Math.abs(span.x)-139)/327;
  const sz=Math.abs(span.z)/250;
  const fold=smoothstep(slope.angleTo(new Quaternion()),.37,1.08);
  // Check boot clearance in the rotating opening, including inverted
  // poses. Only draw in the back edge when a bent leg comes up behind it.
  const toOpening=opening.clone().invert();
  const crouch=Math.max(...legs.map(l=>{
    const cuff=v(0,105,0).applyQuaternion(l.foot).add(l.ankle).sub(root).applyQuaternion(toOpening);
    return smoothstep(cuff.y,-440,-305)*(1-smoothstep(cuff.z,-84,32));
  }));
  const tucked=code==="c09" || code==="j03";
  const q=new Quaternion();
  // Keep the pleats close to the belt under the planted hands in Z19.
  const turnEnd=code==="z19" ? .85 : .67;
  const rim=belt.clone().slerp(opening,smoothstep(.67,0,turnEnd));
  for(const [i,l] of legs.entries()) {
    l.opening=rim;
    l.hip=v(limbs[i].side*65,-166,6).applyQuaternion(rim).add(root);
    l.thigh=rotateFrom(opening,Y.clone(),l.hip.clone().sub(l.knee));
  }
  draw(skirt,limbs[0].cap,(p,n)=>{
    const t=clamp((932-p.y)/264,0,1);
    // Support the upper thighs without flaring the hem into the hands.
    const band=smoothstep(t,.18,.55)*(1-smoothstep(t,.66,1));
    const width=1+t*(.04+sx);
    const depth=(1+t*sz)*(1-.22*fold*smoothstep(t,0,.48))+.16*band*fold*(1-1.8*smoothstep(p.z,0,75));
    q.slerpQuaternions(belt,opening,smoothstep(t,0,turnEnd));
    p.sub(waist);
    p.x*=width;
    // The boots fold up behind the knees in a crouch. Bring in the
    // lower back edge, leaving the front resting over the thighs.
    const rear=fold*t*t*smoothstep(-p.z,8,130);
    p.y+=rear*49;
    const ease=t*t*(1-smoothstep(p.z,-85,23));
    if(tucked) {
      p.y+=ease*fold*(code==="j03"?113:32);
      p.z+=ease*fold*(code==="j03"?66:34);
    } else {
      p.y+=ease*crouch*83;
      p.z+=ease*crouch*29;
    }
    p.z=9+(p.z-9)*depth;
    p.applyQuaternion(q).add(root);
    n.x/=width;n.z/=depth;
    n.normalize().applyQuaternion(q);
  });
}

function guides(clip,key,code) {
  const at=landmarks(bodyTrack(clip,code),key);
  const right=at(47,91,90,236).sub(at(268,311,310,441));
  const forward=at(21).sub(at(18));
  const belt=frame(right,forward.cross(right));
  const root=at(15,16).sub(v(0,0,20).applyQuaternion(belt));
  if(code==="z18") root.y+=129;
  if(code==="j03") root.y+=73*(1-smoothstep(root.y,392,655));
  if(code==="z10" || code==="z5011") root.y+=56*(1-smoothstep(root.y,450,560));
  const across=at(130,131).sub(at(346,347));
  const body=frame(across,at(0,2).sub(at(15,16)).sub(v(0,0,4).applyQuaternion(belt)));
  const arms=limbs.map(l=>armGuide(l,at,body,root,code));
  // Leave room between the crossing wrists during the two spell wind-ups.
  if(code==="z5041" || code==="z5081") {
    const near=1-smoothstep(arms[0].target.distanceTo(arms[1].target),188,385);
    arms[0].pole.z+=near*52;
    arms[0].target.z+=near*148;
    arms[1].pole.y-=near*102;
    arms[1].target.x+=near*62;
    arms[1].target.y-=near*112;
    arms[1].target.z-=near*98;
  }
  return {at,root,belt,body,arms};
}

function storyKey(_clip,key,rest,normals,code,hair,rig) {
  const {at,root,belt,body,arms}=rig(key);
  const head=at(0,2);
  const ear=at(95).sub(at(315));
  const face=frame(ear,ear.clone().cross(at(2).sub(at(0))));
  const tilt=Y.clone().applyQuaternion(face).angleTo(Y.clone().applyQuaternion(body));
  const clearance=smoothstep(tilt,.06,.68);
  const center=v(2,334+43*clearance,24).applyQuaternion(body).add(root);
  const offset=center.clone().sub(head);
  const xyz=new Float32Array(rest.length),normal=new Float32Array(rest.length);
  const draw=painter(rest,normals,xyz,normal),q=new Quaternion();
  draw(0,neck,(p,n)=>{
    p.sub(chin).applyQuaternion(face).add(center);
    n.applyQuaternion(face);
  });
  // Keep the moving sheet outside the collar on deep forward bends.
  const inverse=body.clone().invert();
  hair(id=>{
    const p=at(id);
    if((id>=205 && id<=208) || id===414 || id===415) {
      const local=p.add(offset).sub(root).applyQuaternion(inverse);
      const back=-137-39*(1-smoothstep(local.y,65,286));
      const near=(1-smoothstep(Math.abs(local.x),113,205))*(1-smoothstep(local.y,301,400));
      local.z+=Math.min(0,back-local.z)*near;
      local.applyQuaternion(body).add(root).sub(offset);
    }
    return p;
  },offset,xyz,normal,v(0,0,-22).applyQuaternion(body));
  draw(neck,skirt,(p,n)=>{
    if(p.y>1259) p.y+=clearance*22*smoothstep(p.y,1259,1320);
    q.slerpQuaternions(belt,body,smoothstep(p.y,964,1140));
    p.sub(waist).applyQuaternion(q).add(root);
    n.applyQuaternion(q);
  });
  const legs=limbs.map(l=>legPose(l,at,root,belt,rest,code));
  pleats(root,belt,legs,draw,code);
  limbs.forEach((l,i)=>dressLeg(l,legs[i],draw));
  limbs.forEach((l,i)=>sleeve(l,solveArm(l,arms[i],body,root),draw));
  return {xyz,normal,arms,body,root};
}

function armBetween(from,to,t,i) {
  const root=v().lerpVectors(from.root,to.root,t);
  const body=new Quaternion().slerpQuaternions(from.body,to.body,t);
  const a=from.arms[i],b=to.arms[i];
  const target=v().lerpVectors(a.target,b.target,t),pole=v().lerpVectors(a.pole,b.pole,t);
  return solveArm(limbs[i],{target,pole},body,root);
}

function storyArms(from,to,t,rest,normals,xyz,normal) {
  if(!t) return;
  const draw=painter(rest,normals,xyz,normal,1/.395);
  limbs.forEach((l,i)=>sleeve(l,armBetween(from,to,t,i),draw));
}

export function casualMotion(geometry,clip,code,field=false) {
  const hair=hairMotion(geometry);
  if(travelFrames[code])
    return motionSampler(geometry,clip,code,poseKey,hair,()=>field,swingArms);

  // The trail can request a past pose. Cache only its joint guides, never
  // rewind the displayed mesh or retain a whole clip of vertex buffers.
  const cache=[],rig=k=>cache[k]??=guides(clip,k,code);
  const sample=motionSampler(geometry,clip,code,storyKey,hair,()=>rig,storyArms);
  sample.grip=(position,time,i)=>{
    const ticks=clip.timeline,a=keyAt(ticks,time),b=Math.min(a+1,ticks.length-1);
    const t=a===b?0:(time-ticks[a])/(ticks[b]-ticks[a]);
    const {side}=limbs[i];
    const {shoulder,upper,lower}=armBetween(rig(a),rig(b),t,i);
    const palm=v(side*36,-261,-19).applyQuaternion(upper).add(shoulder)
      .add(v(side*60,-289,53).applyQuaternion(lower)).multiplyScalar(1/.395);
    // The original sockets separate from both palms in Z20 and Z5092.
    // Preserve the throw and the original weapon rotation throughout.
    position.lerp(palm,1-smoothstep(position.distanceTo(palm)*.395,245,340));
  };
  return sample;
}
