// ROLE/106. Indices follow build_red.py. Millimetres, +Z forward.
import {Vector3,Quaternion,Matrix4,MathUtils} from "three";
import {hairMotion} from "./casual-hair.js";
import {fitElbow,motionSampler,strideArms,strideLeg,torsoFrame} from "./casual-motion.js";

const v=(x,y,z)=>new Vector3(x,y,z);
const X=v(1,0,0),Y=v(0,1,0),Z=v(0,0,1);
const turn=(axis,t)=>new Quaternion().setFromAxisAngle(axis,t);
const {clamp,smoothstep}=MathUtils;
const head=2792,skirt=13207,button=14809,lining=15021,charm=28205,end=29510;
const waist=v(0,842,0),ears=v(28,1383,-1);
const traveling=code=>code==="c02" || code==="c03" || code==="c04";
const limbs=[
  {side:-1,arm:15135,leg:16785,shoe:17698,end:21670,
   knee:[154,155,156,157,199],ankle:[179,180,181,182],heel:212,toe:210,
   shoulder:[142,144],elbow:[227,228,229,230],wrist:[248,249,250,251]},
  {side:1,arm:21670,leg:23320,shoe:24233,end:charm,
   knee:[19,20,21,22,70],ankle:[46,47,48,49],heel:87,toe:85,
   shoulder:[4,6],elbow:[103,104,105,106],wrist:[130,131,132,133]}
];

const layouts=new Map();
for(const [size,actions] of [
  [480,"c01 c12 c14 j05 j08"],
  [481,"c03 c09 z061 z14 z141 z142"],
  [475,"c04 z17"],
  // Traversal also borrows blue's C04, C05, C052, C06 and C07.
  [440,"c07 z12 z15"],
  [474,"c02 c05 c052 c06 c10 c15 j01 j10 j11 j13 j21 z01 z02 z03 z04 z05 z06 z09 z100 z101 z102 z103 "+
       "z11 z16 z18 z19 z20 z5021 z5022 z5023 z5024 z5025 z5041 z5042 z5051 z5052 z5061 z5062 z5071 z5081"]
]) for(const code of actions.split(" ")) layouts.set(code,size);

// Props in Z5022–24 have their own tracks. The body isn't always first.
export function bodyTrack(clip,code) {
  return clip.tracks.find(t=>t.stride===2+4*layouts.get(code));
}
export function supportsCasual(clip,code) {
  const track=bodyTrack(clip,code);
  return !!track && track.ticks.length===clip.timeline.length &&
    track.ticks.every((t,i)=>t===clip.timeline[i]);
}

export function checkCasualMesh(geometry) {
  if(geometry.attributes.position.count!==end || geometry.index.count!==49106*3)
    throw Error("红葵常服动作网格不匹配");
}

// IDs follow the 105/C04 layout. Match the original rings before UV
// splitting. The two larger layouts insert vertices at different seams.
export function landmarks(track,key,code) {
  const offset=key*track.stride+2;
  const size=layouts.get(code);
  function index(i) {
    if(size===475 || i<93) return i;
    if(size===480) return i+(i<248?1:2);
    if(size!==481 || i<=106) return i+1;
    if(i<=230) return i+2;
    if(i<=271) return i+3;
    if(i<=319) return i+5;
    if(i<=341) return i+6;
    // The duplicated centre of the nape precedes the second lock.
    if(i<392) return i+10;
    return i+(i<=395?11:12);
  }
  return (...ids)=>{
    const p=v();
    for(const id of ids) {
      const i=offset+4*index(id);
      p.x+=track.values[i];p.y+=track.values[i+1];p.z+=track.values[i+2];
    }
    return p.multiplyScalar(.395/ids.length);
  };
}

// Undo C01's shoulder turn on a private copy. The planted hand has the same
// topology as the hanging one. Mirror each ring, reversing its winding and
// keeping both sides of its UV seam, so the cuffs and fingers swing freely.
function straighten(rest,normals) {
  const p=v(),n=v();
  function unturn(first,last,arm) {
    for(let i=3*first;i<3*last;i+=3) {
      p.fromArray(rest,i);n.fromArray(normals,i);
      p.x-=10*smoothstep(p.y,650,1100);
      const t=arm?1:smoothstep(p.y,833,1065)*(1-smoothstep(p.y,1124,1196));
      const q=turn(Y,-.25*t);
      p.z-=10;p.applyQuaternion(q);p.z+=10;
      p.y+=.084*p.x*t;
      n.applyQuaternion(q);
      n.x-=.084*n.y*t;
      p.toArray(rest,i);n.normalize().toArray(normals,i);
    }
  }
  unturn(head,skirt,false);
  unturn(limbs[1].arm,limbs[1].leg,true);
  // Save the sewn C01 right arm before replacing it with the free one.
  // Reverse the same rows again for left-handed poses.
  const start=limbs[0].arm,limit=limbs[0].leg;
  const hip=rest.slice(3*start,3*limit),directions=normals.slice(3*start,3*limit);
  const mirror=new Uint16Array(limit-start);
  let l=start,r=limbs[1].arm;
  for(const [rows,cols] of [[17,49],[8,41],[7,21],[24,11],[6,13]]) {
    for(let row=0;row<rows;row++,l+=cols,r+=cols) for(let j=0;j<cols;j++){
      mirror[l+j-start]=l+cols-1-j-start;
      const from=3*(r+cols-1-j),to=3*(l+j);
      for(const values of [rest,normals]) {
        values[to]=-values[from];values[to+1]=values[from+1];values[to+2]=values[from+2];
      }
    }
  }
  return {hip,directions,mirror};
}

// A planted palm follows the ribbed hem, while its shoulder still moves
// with the chest. Only blend during the reach and release, in MV3 time.
function onHip(code,side,key) {
  if(side>0) {
    if(code==="z04") return 1;
    if(code==="j01") return smoothstep(key,1,5)*(1-smoothstep(key,33,38));
  } else {
    if(["c12","j01","j05","j08"].includes(code)) return 1;
    if(code==="j21") return 1-smoothstep(key,2,4)+smoothstep(key,33,35);
  }
  return 0;
}

function plant(limb,root,body,weight,{hip,directions,mirror},xyz,normal) {
  const {arm,side}=limb;
  const p=v(),n=v(),q=new Quaternion(),point=v();
  for(let i=0;i<mirror.length;i++) {
    const src=3*(side<0?i:mirror[i]),dest=3*(arm+i);
    p.fromArray(hip,src);n.fromArray(directions,src);
    p.x-=10*smoothstep(p.y,650,1100)+1;
    if(side>0) {p.x=-p.x;n.x=-n.x;}
    const row=Math.floor(i/49);
    const t=1-smoothstep(row,2,8);
    p.z-=38*smoothstep(row,3,7)*(1-smoothstep(row,9,16));
    q.identity().slerp(body,t);
    p.sub(waist).applyQuaternion(q).add(root);
    n.applyQuaternion(q);
    point.fromArray(xyz,dest).lerp(p,weight).toArray(xyz,dest);
    point.fromArray(normal,dest).lerp(n,weight).normalize().toArray(normal,dest);
  }
}

// Work in the plane of the belt during spins and backward steps. For
// Z18 the character's back rests on the ground, with her head toward +Z.
function fittingFrame(source,code) {
  const lying=code==="z18",seated=code==="c09";
  const belt=source(25).sub(source(160));
  const origin=source(44,55);
  const yaw=turn(Y,Math.atan2(-belt.z,belt.x));
  const inverse=yaw.clone().invert();
  origin.y=lying?182:0;
  if(lying) origin.z=0;
  // The short skirt and thicker soles need room over folded legs.
  const lift=seated?154:lying?0:Math.max(0,601-source(44,55).y)*.92;
  const convert=p=>p.set(-p.x,p.z,p.y);
  const ground=(...ids)=>{
    const p=source(...ids).sub(origin);
    return lying?convert(p):p.applyQuaternion(inverse);
  };
  const at=(...ids)=>ground(...ids).addScaledVector(Y,lift);
  return {at,ground,origin,inverse,finish(xyz,normal){
    const p=v();
    for(let i=0;i<xyz.length;i+=3) {
      p.fromArray(xyz,i);
      if(lying) convert(p);
      else p.applyQuaternion(yaw);
      p.add(origin);
      // Let the hair, jacket and sleeve rest on the floor. The soles
      // are already fitted as rigid pieces in legPose.
      if(lying && p.y<24 && (i<3*limbs[0].leg || (i>=3*limbs[1].arm && i<3*limbs[1].leg)))
        p.y=24*Math.exp((p.y-24)/24);
      p.toArray(xyz,i);
      p.fromArray(normal,i);
      if(lying) convert(p);
      else p.applyQuaternion(yaw);
      p.toArray(normal,i);
    }
  }};
}

function legPose(limb,at,root,rest,code,draw,stance,frame) {
  const {side,leg,shoe,end}=limb;
  const run=code==="c03",seated=code==="c09",lying=code==="z18";
  const hip=v(65*side,root.y-142,root.z);
  const knee=at(...limb.knee),ankle=at(...limb.ankle);
  const heel=at(limb.heel),toe=at(limb.toe);
  const pivot=v(side*90,139,-8),foot=new Quaternion(),point=v();
  const clearance=Math.max(0,Math.min(heel.y,toe.y));
  const travel=traveling(code);
  // Fit the taller soles, then re-seat them after limiting ankle flexion.
  function sole() {
    let low=Infinity;
    for(let i=shoe;i<end;i++) {
      point.fromArray(rest,i*3).sub(pivot).applyQuaternion(foot);
      low=Math.min(low,lying?point.z:point.y);
    }
    return 1-low;
  }
  if(seated) {
    knee.set(side*73,62,196);
    foot.setFromAxisAngle(X,2.34);
    ankle.set(side*86,sole(),-92);
  } else if(lying) {
    knee.set(side*76-40,453,side<0?35:-20);
    foot.setFromAxisAngle(Y,side*.18).multiply(turn(X,.38));
    ankle.set(side*97+26,side<0?232:184,sole()-182);
  } else if(stance) {
    // Turn at the waist over the same footprint. Convert both the ankle
    // and the sole heading back into the moving belt frame before fitting.
    const direction=stance(limb.toe).sub(stance(limb.heel));
    foot.copy(frame.inverse).multiply(turn(Y,Math.atan2(direction.x,direction.z)-side*.09));
    ankle.copy(stance(...limb.ankle)).sub(frame.origin).applyQuaternion(frame.inverse);
    ankle.y=sole();
    knee.z=Math.max(knee.z,hip.z+(ankle.z-hip.z)*(hip.y-knee.y)/(hip.y-ankle.y)+24);
  } else if(code==="z19") {
    // Both feet are airborne. Use the MV3 sole plane and cancel the
    // outward turn baked into each sneaker by RedOutfit.shoes.
    const forward=toe.clone().sub(heel).normalize();
    const across=ankle.clone().sub(heel).cross(forward).normalize();
    foot.setFromRotationMatrix(new Matrix4().makeBasis(across,forward.clone().cross(across),forward));
    foot.multiply(turn(Y,-side*.09));
    // Cross the right sneaker behind the thicker left heel. Ease the
    // extended ankle and retain each original toe's height.
    if(side<0) ankle.z-=115;
    else foot.multiply(turn(X,-.115));
    ankle.y=clearance+sole();
  } else {
    const kneeY=knee.y;
    let pitch=clamp(Math.atan2(heel.y-toe.y,toe.z-heel.z),-.5,1.42);
    if(code==="c02" || run) {
      strideLeg(side,at,knee,ankle,run,true);
    } else {
      ankle.x=side*(90+clamp((side*ankle.x-55)*.25,0,28));
      knee.x=side*76;
    }
    ankle.z=root.z+(ankle.z-root.z)*(run ? .87 : .93);
    knee.z=root.z+(knee.z-root.z)*(run ? .56 : .78-.19*smoothstep(842-root.y,105,236));
    if(!travel) {
      ankle.z=clamp(ankle.z,root.z-208,root.z+230);
      knee.z=clamp(knee.z,root.z-115,root.z+168);
    }
    for(let pass=0;pass<(travel?2:4);pass++) {
      foot.setFromAxisAngle(X,pitch);
      const ground=sole();
      ankle.y=Math.max(ground,Math.min(clearance+ground,root.y-370));
      knee.y=clamp(kneeY,ankle.y+(travel?36:100),root.y-214);
      knee.z=Math.max(knee.z,hip.z+(ankle.z-hip.z)*(hip.y-knee.y)/(hip.y-ankle.y)+15);
      const tibia=Math.atan2(knee.z-ankle.z,knee.y-ankle.y);
      pitch=clamp(pitch,tibia-.68,tibia+.68);
    }
  }
  const shin=new Quaternion().setFromUnitVectors(Y,knee.clone().sub(ankle).normalize());
  const thigh=new Quaternion().setFromUnitVectors(Y,hip.clone().sub(knee).normalize());
  const center=v(),q=new Quaternion();
  draw(leg,shoe,(p,n)=>{
    const y=p.y;
    q.copy(foot).slerp(shin,smoothstep(y,127,208)).slerp(thigh,smoothstep(y,330,515));
    if(y<426) center.copy(ankle).lerp(knee,clamp((y-139)/287,0,1));
    else center.copy(knee).lerp(hip,(y-426)/228);
    p.x-=side*(90-18*smoothstep(y,224,426)-11*smoothstep(y,426,654));
    p.z+=9-13*smoothstep(y,320,426);
    p.y=Math.min(0,y-139);
    if(!travel && y<190) {p.x*=.84;p.z*=.84;}
    p.applyQuaternion(q).add(center);
    n.applyQuaternion(q);
  });
  draw(shoe,end,(p,n)=>{
    p.sub(pivot).applyQuaternion(foot).add(ankle);
    n.applyQuaternion(foot);
  });
  return {knee,ankle};
}

// Knit sleeves turn with the leading shoulder, then bend about the elbow.
// Use the source wrist to time the reach, keeping both hands outside the
// jacket, also when the long sleeves of the original meet at the front.
function jumpSleeve(limb,at,root,body,air,draw) {
  const {side,arm,leg}=limb;
  const back=body.clone().invert(),elbow=at(...limb.elbow);
  const upper=elbow.clone().sub(at(...limb.shoulder)).applyQuaternion(back);
  const lower=at(...limb.wrist).sub(elbow).applyQuaternion(back);
  const swing=Math.atan2(upper.z,-upper.y)*.94-.07;
  const curl=Math.atan2(lower.z,-lower.y)-swing;
  const bend=clamp(curl,.19,1.26);
  const spread=.13+(side<0 ? .07 : 0)+.32*air+.46*clamp((side*upper.x-40)/175,0,1);
  const shoulder=v(side*133,1076,10),hinge=v(side*170,923,5);
  const lift=turn(Z,side*spread).multiply(turn(X,-swing));
  const flex=turn(X,-bend),q=new Quaternion();
  draw(arm,leg,(p,n)=>{
    const y=p.y;
    q.identity().slerp(flex,1-smoothstep(y,840,1000));
    p.sub(hinge).applyQuaternion(q).add(hinge).sub(shoulder).applyQuaternion(lift).add(shoulder);
    p.sub(waist).applyQuaternion(body).add(root);
    n.applyQuaternion(q).applyQuaternion(lift).applyQuaternion(body);
  });
}

// Both sleeves close in front of the chest, then fan apart twice.
// Use the original wrist's lateral excursion to time the two waves.
// Aim the exposed hands past the cuff without crossing the fingers.
export function wave(side,elbow,wrist) {
  const high=smoothstep(wrist.y,757,980);
  const open=smoothstep(side*wrist.x,65,side<0?230:154);
  const spread=side*(.29+1.4*open);
  elbow.set(side*216,882+38*high,24+121*high);
  wrist.set(side*(246-168*high)+spread*116*high,680+368*high,92+141*high);
}

// Original MV3 cuffs end well beyond the hand. Fit the short jacket
// sleeves from shoulder to elbow to wrist, reserving room for the fingers.
function gesture(limb,at,root,body,center,code,draw,key) {
  const {side,arm,leg}=limb;
  const shoulder=v(side*133,1076,10),hinge=v(side*170,923,5),cuff=v(side*232,675,30);
  const inverse=body.clone().invert();
  const local=p=>p.sub(root).applyQuaternion(inverse).add(waist);
  const elbow=local(at(...limb.elbow)),wrist=local(at(...limb.wrist));
  const behind=code==="z19" || (code==="j21" && key>=6 && key<=30);
  const proud=code==="j13",pointing=code==="j05",raised=code==="j08";
  const guided=code==="c09" || behind || proud || pointing || raised || code==="j21";
  if(code==="c09") {
    elbow.copy(local(v(side*223,385,44)));
    wrist.copy(local(v(side*146,232,180)));
  } else if(code==="z18") {
    elbow.set(side<0?-360:301,side<0?1063:912,-30);
    wrist.set(side<0?-508:156,side<0?1170:864,side<0?32:192);
  } else if(behind) {
    // Keep the original wrist heights behind the head and both elbows
    // out. The ordinary raised-hand constraints would spread the hands.
    wrist.z=local(center.clone()).z-272;
    wrist.x=side*102;
    elbow.add(v(side*30,25,-32));
    if(code==="j21") {
      wrist.y=clamp(wrist.y+38,1240,1350);
      wrist.z-=60;
      elbow.x+=side*34;
    }
  } else if(proud) {
    // The turned-up sleeves hide the fingers. Bring both hands forward
    // and keep the alternating rise and fall of the original elbows.
    elbow.y+=12;
    elbow.z=35;
    wrist.z=165;
    wrist.y-=27;
  } else if(raised) {
    const lift=smoothstep(wrist.y,755,1008);
    elbow.x=Math.max(128,elbow.x);
    elbow.z-=68*lift;
    wrist.z+=35*lift;
    wrist.y+=8*lift;
    wrist.x=Math.max(wrist.x,48);
  } else if(pointing) {
    elbow.x=Math.max(elbow.x,160);
    wrist.x=Math.max(wrist.x,110);
    wrist.z-=45*smoothstep(wrist.z,260,420);
  } else if(code==="j21") {
    // Guide the fast sweep around the temples before the hands meet.
    if(side<0 && (key===4 || key===32)) {
      elbow.set(-354,1030,-82);
      wrist.set(-500,1050,25);
    } else if(side<0 && (key===5 || key===31)) {
      elbow.set(-363,1107,-92);
      wrist.set(-353,1305,-102);
    }
    wrist.x=side*Math.max(295,side*wrist.x);
    elbow.x=side*Math.max(242,side*elbow.x);
  } else {
    // The hands can meet in front of the torso. At waist height the right
    // sleeve must stay outside the charm and both cuffs clear the skirt.
    const low=1-smoothstep(wrist.y,740,1000);
    const near=1-smoothstep(wrist.z,143,305);
    const raise=smoothstep(elbow.y,984,1190);
    wrist.x=side*Math.max(side*wrist.x,78+near*(110+low*87));
    wrist.z+=Math.max(0,264-wrist.z)*(1-smoothstep(side*wrist.x,130,278));
    elbow.x=side*Math.max(side*elbow.x,232+raise*77-38*smoothstep(elbow.z,110,233));
  }
  const anchor=guided?elbow:elbow.sub(shoulder).clampLength(165,238).add(shoulder);
  const tip=guided?wrist:wrist.sub(anchor).clampLength(173,253).add(anchor);
  if(code!=="z18" && !guided) {
    const low=1-smoothstep(tip.y,810,1000);
    const near=1-smoothstep(tip.z,184,315);
    tip.x=side*Math.max(side*tip.x,85+low*near*(side<0?220:176));
    // Keep raised sleeves around the outside of the headband. In a deep
    // bow body space no longer agrees with the vertical skirt axis.
    const head=local(center.clone());
    anchor.x=side*Math.max(side*anchor.x,222+116*smoothstep(anchor.y,1110,1240));
    const close=1-smoothstep(Math.abs(tip.z-head.z),132,295);
    const up=smoothstep(tip.y,1040,1240);
    tip.x=side*Math.max(side*tip.x,85+220*close*up);
    if(side<0) {
      for(const p of [anchor,tip]) {
        const belt=p.sub(waist).applyQuaternion(body);
        const reach=smoothstep(belt.z,5,175)*(1-smoothstep(belt.z,284,412));
        belt.z+=reach*(1-smoothstep(belt.y,-18,132))*(1-smoothstep(-belt.x,135,243))*114;
        p.applyQuaternion(inverse).add(waist);
      }
    }
    // The right sleeve sweeps across the side of the jacket during
    // the abrupt backswing-to-strike transition in Z02.
    if(code==="z02" && side<0) {
      anchor.x-=38;
      tip.x-=31;
    }
    if(code==="z5024" && side<0) {
      // During the spin the fringe drops across the raised cuff.
      const dip=smoothstep(key,61,68)*(1-smoothstep(key,74,81));
      tip.y-=dip*165;
      anchor.y-=dip*85;
    }
    const reach=tip.distanceTo(shoulder);
    if(reach<214) {
      tip.x+=side*(214-reach);
      anchor.lerp(shoulder.clone().lerp(tip,.5),.55*(1-smoothstep(reach,74,214)));
    }
  }
  fitElbow(shoulder,anchor,tip,code);
  const rotate=(a,b)=>new Quaternion().setFromUnitVectors(a.normalize(),b.normalize());
  const upper=rotate(hinge.clone().sub(shoulder),anchor.clone().sub(shoulder));
  const lower=rotate(cuff.clone().sub(hinge),tip.clone().sub(anchor));
  if(raised || proud || code==="c09" || (code==="j21" && !behind)) {
    // Transport the sleeve from the upper arm through the elbow. The
    // direct down-to-up rotation can flip its axis at full flexion.
    const start=cuff.clone().sub(hinge).applyQuaternion(upper);
    lower.copy(rotate(start,tip.clone().sub(anchor))).multiply(upper);
  }
  if(code==="j21") {
    // Use the same reference for the thumb as each forearm sweeps
    // through vertical, or the sleeve can unwind between adjacent keys.
    const axis=tip.clone().sub(anchor).normalize();
    const across=Z.clone().applyQuaternion(lower).projectOnPlane(axis).normalize();
    const roll=Math.atan2(axis.dot(across.clone().cross(Z)),across.dot(Z));
    lower.premultiply(turn(axis,roll));
  }
  // Round the sharp fold with a quadratic arc on either side of the
  // elbow. Distribute the palm turn along the sleeve up to the cuff.
  const radius=.44;
  const curve=guided?shoulder.clone().add(tip).addScaledVector(anchor,-2):null;
  const palm=code==="z19"?turn(tip.clone().sub(anchor).normalize(),-side*1.38).multiply(lower):null;
  const q=new Quaternion(),from=v(),to=v();
  draw(arm,leg,(p,n)=>{
    const y=p.y,top=y>hinge.y;
    const t=clamp((y-hinge.y)/((top?shoulder:cuff).y-hinge.y),0,1);
    from.copy(hinge).lerp(top?shoulder:cuff,t);
    to.copy(anchor).lerp(top?shoulder:tip,t);
    q.copy(lower).slerp(upper,smoothstep(y,847,984));
    if(curve && t<radius) to.addScaledVector(curve,(radius-t)**2/(4*radius));
    if(code==="c09") q.multiply(turn(Y,-side*(1-smoothstep(y,700,925))));
    if(behind) {
      if(y<cuff.y) to.z+=.46*(cuff.y-y);
      if(palm) q.slerp(palm,1-smoothstep(y,690,913));
    }
    p.sub(from).applyQuaternion(q).add(to).sub(waist).applyQuaternion(body).add(root);
    n.applyQuaternion(q).applyQuaternion(body);
    const distance=Math.hypot((p.x-center.x)/246,(p.y-center.y)/260,(p.z-center.z)/233);
    if(distance<1) p.sub(center).divideScalar(Math.max(.1,distance)).add(center);
  });
}

function denim(root,legs,code,air,draw) {
  const run=code==="c03",seated=code==="c09",travel=traveling(code);
  const front=Math.max(0,...legs.map(({knee})=>knee.z-root.z));
  const rear=Math.max(0,...legs.map(({knee})=>root.z-knee.z));
  const stride=(legs[1].knee.z-legs[0].knee.z)/300;
  const kick=80*smoothstep(Math.max(...legs.map(l=>l.ankle.y))-root.y,-522,-368)*(1-smoothstep(842-root.y,55,200));
  const lift=air*32+(run?22:6)+smoothstep(842-root.y,80,252)*63;
  function drape(p,n) {
    const t=clamp((792-p.y)/292,0,1),dz=p.z-10;
    if(seated) {
      const rise=smoothstep(-dz,0,128);
      p.x*=1+t*.22;
      p.y+=t*(17+196*rise);
      p.z+=t*(82+dz*.56);
      p.sub(waist).add(root);
      return;
    }
    const reach=dz>0?front:rear;
    const depth=1+reach*(travel ? .0055*smoothstep(t,-.1,.87) : .0063*smoothstep(t,-.19,.7));
    p.x*=1+t*.09;
    p.z=10+dz*depth;
    p.y+=t*t*(lift+stride*p.x*.057+smoothstep(-dz,0,123)*kick);
    n.z/=depth;
    n.y+=Math.abs(n.z)*reach*.002;
    n.normalize();
    p.sub(waist).add(root);
  }
  const attachment=v();
  draw(skirt,button,(p,n,i)=>{
    drape(p,n);
    if(i===skirt+6*89+32) attachment.copy(p);
  });
  draw(lining,limbs[0].arm,drape);
  const pin=v(-92,771,101);
  const swing=turn(X,seated?-.76:-(front*.0028+.08+air*.11)).multiply(turn(Z,stride*.14));
  const offset=9+front*(seated || travel?0:.184);
  // Only the brass loop stretches. Sew its first ring to the moving
  // waist seam and let the star and ribbon swing clear of the fabric.
  attachment.sub(root).add(waist).sub(pin);
  attachment.z-=offset;
  draw(charm,end,(p,n,i)=>{
    p.sub(pin).applyQuaternion(swing).add(pin).sub(waist).add(root);
    p.z+=offset;
    // Let the pendant settle between the palms. Keep the first ring sewn.
    if(seated && i>=charm+8) p.x+=96*smoothstep(p.z,88,174);
    if(!travel && i<charm+16) p.addScaledVector(attachment,i<charm+8?1:.5);
    n.applyQuaternion(swing);
  });
}

function poseKey(clip,key,rest,baseNormals,code,hair,hip) {
  const run=code==="c03",jump=code==="c04";
  const travel=traveling(code);
  const source=landmarks(bodyTrack(clip,code),key,code);
  const frame=travel?null:fittingFrame(source,code);
  const at=frame?.at??source;
  const root=at(44,55).sub(v(0,0,22));
  const air=jump?smoothstep(root.y,830,1180):0;
  const body=torsoFrame(at,root);
  const center=at(292,369),right=at(369).sub(at(292)).normalize();
  const vertical=at(264).sub(at(265)).cross(right).normalize();
  const face=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right,vertical,right.clone().cross(vertical)))
    .multiply(turn(X,.036)).multiply(turn(Y,.04)).multiply(turn(Z,.066));
  const xyz=new Float32Array(rest.length),normal=new Float32Array(rest.length);
  const p=v(),n=v(),q=new Quaternion(),tip=v();
  function draw(first,last,transform) {
    for(let i=3*first;i<3*last;i+=3) {
      p.fromArray(rest,i);n.fromArray(baseNormals,i);
      transform(p,n,i/3);
      p.toArray(xyz,i);n.toArray(normal,i);
    }
  }
  draw(0,head,(p,n)=>{
    // Red's chin extends to 1165.6 mm. Lift only the hair below it.
    const side=smoothstep(Math.abs(p.x-28),85+41*smoothstep(p.y,1188,1245),137);
    const rear=smoothstep(-p.z,66,105);
    const lock=run?0:travel?smoothstep(1165-p.y,0,90):
      Math.max(smoothstep(1165-p.y,0,98),Math.max(side,rear)*smoothstep(1255-p.y,0,177));
    p.sub(ears).applyQuaternion(face).add(center);
    p.z-=lock*(travel?15:57);p.y+=lock*(travel?30:81);
    n.applyQuaternion(face);
  });
  hair(at,xyz,normal,rest,root,body,face,run);
  draw(head,skirt,(p,n)=>{
    const y=p.y;
    if(y>1132) tip.copy(p).sub(ears).applyQuaternion(face).add(center);
    q.identity().slerp(body,smoothstep(y,814,1045));
    p.sub(waist).applyQuaternion(q).add(root);
    if(y>1132) p.lerp(tip,smoothstep(y,1132,1210));
    n.applyQuaternion(q);
  });
  draw(button,lining,p=>p.sub(waist).add(root));
  const planted=["j01","j05","j08","j21"].includes(code);
  const stance=planted?landmarks(bodyTrack(clip,code),0,code):null;
  const legs=limbs.map(l=>legPose(l,frame?.ground??at,root,rest,code,draw,stance,frame));
  for(const limb of limbs) {
    if(jump) jumpSleeve(limb,at,root,body,air,draw);
    else if(!travel) {
      const weight=onHip(code,limb.side,key);
      if(weight<1) gesture(limb,at,root,body,center,code,draw,key);
      if(weight) plant(limb,root,body,weight,hip,xyz,normal);
    }
  }
  denim(root,legs,code,air,draw);
  frame?.finish(xyz,normal);
  return {xyz,normal,root,body,key};
}

// A large change of direction between two valid MV3 keys can reverse
// the projected bend in the linear blend. Measure the *sampled* sleeve
// rings (without their duplicated UV seam), in the moving shoulder frame.
function relaxArms({position,normal},code,key) {
  const xyz=position.array,p=v();
  function ring(start,count) {
    const sum=v();
    for(let j=0;j<count;j++) sum.add(p.fromArray(xyz,3*(start+j)));
    return sum.divideScalar(count);
  }
  const shoulders=limbs.map(l=>ring(l.arm+3*49,48));
  const axis=shoulders[1].clone().sub(shoulders[0]).normalize();
  for(const [index,{arm,leg}] of limbs.entries()) {
    const shoulder=shoulders[index],elbow=ring(arm+7*49,48);
    const cuff=arm+17*49+6*41,hand=arm+17*49+8*41;
    const wrist=ring(cuff,40),palm=ring(hand+5*21,20);
    const upper=elbow.clone().sub(shoulder),reach=wrist.clone().sub(shoulder);
    // Signed area in side view. Share the adjustment between the elbow
    // and the wrist so reaching straight sideways never flips the elbow.
    const joint=axis.clone().cross(reach),tip=upper.clone().cross(axis);
    const area=joint.dot(upper),length=Math.hypot(joint.length(),tip.length());
    // Moving both joints adds m*length² + m²*area to the signed area.
    // Use the smaller root for a negative bend, with a little slack.
    const ratio=area/Math.max(1,length*length);
    const amount=Math.max(0,5/Math.max(1,length)-2*ratio/(1+Math.sqrt(Math.max(0,1-4*ratio*ratio))));
    joint.multiplyScalar(amount);
    tip.multiplyScalar(amount);
    const lower=wrist.clone().add(tip).sub(elbow).sub(joint).normalize();
    const fingers=palm.sub(wrist).normalize();
    const align=smoothstep(1-fingers.dot(lower),.003,.018)*(1-onHip(code,limbs[index].side,key));
    if(!amount && !align) continue;
    const rotate=new Quaternion().setFromUnitVectors(fingers,lower);
    const q=new Quaternion(),offset=v();
    for(let i=arm+4*49;i<leg;i++) {
      const row=Math.floor((i-arm)/49);
      const t=smoothstep(row,7,17);
      offset.copy(joint).multiplyScalar(smoothstep(row,3,7)).lerp(tip,t);
      const at=3*i;
      p.fromArray(xyz,at);
      if(align && i>=cuff) {
        q.identity().slerp(rotate,align*smoothstep(Math.floor((i-cuff)/41),0,2));
        p.sub(wrist).applyQuaternion(q).add(wrist);
        p.add(offset).toArray(xyz,at);
        p.fromArray(normal.array,at).applyQuaternion(q).toArray(normal.array,at);
      } else p.add(offset).toArray(xyz,at);
    }
  }
}

export function casualMotion(geometry,clip,code) {
  const track=bodyTrack(clip,code);
  const stride=strideArms(clip,code,limbs,k=>landmarks(track,k,code),true);
  const sample=motionSampler(geometry,clip,code,poseKey,hairMotion(geometry,true),straighten,stride);
  if(traveling(code)) return sample;
  return tick=>{
    const key=sample(tick);
    relaxArms(geometry.attributes,code,key);
  };
}
