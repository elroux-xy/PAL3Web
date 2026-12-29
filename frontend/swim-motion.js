// Viewer and field adapter for ROLE/105 and ROLE/106.
// Solve the other poses in millimetres, +Z forward, on the original MV3 clock.
import {Vector3,Quaternion,MathUtils,Float32BufferAttribute} from "three";
import {keyAt} from "/motion.js";
import {landmarks,headFrame,torsoFrame,easeAngle,fitElbow} from "./casual-motion.js";
import {landmarks as redLandmarks, wave} from "./casual-red.js";
import {subdividedMesh} from "./hd-loop.js";
import {forehead,prepareLongkui} from "./hd-seams.js";

const mm=1.58/4,neck=2792,goggles=19630,count=25639;
const seatLift=code=>code==="z17"?20:code==="c09"?88:0;
const climbing=code=>code==="c05" || code==="c052";
const travelling=code=>code==="c02" || code==="c03" || code==="c04";
const {clamp,smoothstep,lerp}=MathUtils;
const v=(x,y,z)=>new Vector3(x,y,z);
const X=v(1,0,0),vertical=v(0,1,0),waist=v(0,854,0),ears=v(.5,3537,11).multiplyScalar(mm);
const turn=(axis,angle)=>new Quaternion().setFromAxisAngle(axis,angle);
const align=(from,to)=>new Quaternion().setFromUnitVectors(from.normalize(),to.normalize());
const angle=p=>Math.atan2(p.z,-p.y);
// C01 ear line (292,369) and face-to-nape vector (264,265).
const neutral=headFrame(id=>({369:v(779,-2,20),292:v(),264:v(-22,34,892),265:v()})[id]).invert();
const sides=[
  {side:-1,leg:4898,foot:5829,arm:9262,end:12264,
    shoulder:[142,144],elbow:[227,228,229,230],wrist:[248,249,250,251],
    above:[154,155,156,157,199],below:[161,162,163,164],ankle:[179,180,181,182],heel:212,toe:210},
  {side:1,leg:12264,foot:13195,arm:16628,end:goggles,
    shoulder:[4,6],elbow:[103,104,105,106],wrist:[130,131,132,133],
    above:[19,20,21,22,70],below:[26,27,28,29],ankle:[46,47,48,49],heel:87,toe:85}
].map(l=>({...l,top:v(l.side*70,728,0),joint:v(l.side*60,410,20),pivot:v(l.side*63,110,-3)}));
const redSides=[
  {...sides[0],leg:4868,foot:5799,arm:9232,hand:9610,end:12255},
  {...sides[1],leg:12255,foot:13186,arm:16619,hand:16976,end:19621}
];
// The red GLB groups the fringe with the other locks. C03 also inserts
// faces in the middle of each lock. C04 uses the blue source triangle order.
const redHead={
  480:[[494,521],[524,669],[672,790],[806,808]],
  474:[[493,520],[523,668],[671,789],[805,807]],
  481:[[494,521],[525,561],[562,671],[675,711],[712,794],[810,812]],
  475:[[491,518],[521,666],[669,711],[810,811],[711,761],[809,810],[761,785],[801,803]]
};

export function checkCasualMesh(geometry) {
  if(geometry.userData.packedRole==="106") {
    if(geometry.attributes.position.count!==21356 || geometry.index.count!==40632*3)
      throw Error("红葵泳装待机网格不匹配");
    return;
  }
  if(geometry.userData.packedRole!=="105" || geometry.attributes.position.count!==count ||
     geometry.index.count!==47744*3) throw Error("泳装待机网格不匹配");
}

// All clips share the same head islands. Keep the UV splits, forehead
// correction and both Loop passes of the HD renderer, including loose hair.
function movingHead(clip,geometry,redSpans) {
  const {indices,source,uv}=clip.sourceGroup;
  const part={index:{array:indices},attributes:{uv:new Float32BufferAttribute(uv,2)}};
  const group=clip.sourceIndex??0,weld=clip.weldMap(group);
  const net=subdividedMesh(part,weld,2,forehead(part,weld),prepareLongkui);
  const {position,normal}=net.geometry.attributes;
  // Subdivide before extracting the head. The neck shares welded points
  // with the original body even where the texture islands are separate.
  // Triangle runs before subdivision, in C01 head_indices order. The
  // alternate exporter moves two fringe faces (764 and 713) into the
  // middle of the list. Each source face produces 16 child triangles.
  const spans=clip.tracks[0].stride===2+475*4 ?
    [[491,518],[521,666],[669,785],[801,803],[809,811]] :
    [[493,520],[523,668],[671,713],[714,764],[765,789],[805,807],[764,765],[713,714]];
  const map=new Int32Array(neck).fill(-1),uvs=net.geometry.attributes.uv;
  let k=0;
  for(const [first,end] of redSpans??spans) for(let i=first*48;i<end*48;i++) {
    const dst=geometry.index.array[k++],src=net.geometry.index.array[i];
    // Z5051 and Z5081 split a hair edge along the same UV coordinates.
    // Only rejoin those copies when both sides refer to the same texel.
    const prev=map[dst];
    if(dst>=neck || src===undefined || (prev!==-1 && prev!==src &&
        (!redSpans || uvs.getX(prev)!==uvs.getX(src) || uvs.getY(prev)!==uvs.getY(src))))
      throw Error("泳装头部动作网格不匹配");
    map[dst]=src;
  }
  if(map.includes(-1)) throw Error("泳装头部动作不完整");
  const input=new Float32Array(source.length*3);
  return (t,xyz,normals)=>{
    clip.sample(group,t,input);
    net.sample(input);
    for(let i=0;i<map.length;i++) {
      const j=map[i]*3;
      for(let d=0;d<3;d++) {
        xyz[3*i+d]=position.array[j+d];
        normals[3*i+d]=normal.array[j+d];
      }
    }
  };
}

// Resolve the sleeve axes in the moving torso frame. The exposed palm
// continues beyond the MV3 cuff, so ease the inward reach before the hands meet.
function armPose(l,at,back,walk,red) {
  const elbow=at(...l.elbow);
  const upper=elbow.clone().sub(at(...l.shoulder)).applyQuaternion(back);
  const lower=at(...l.wrist).sub(elbow).applyQuaternion(back);
  // A short upper arm otherwise loses half the depth change of C02's
  // clasped sleeves. Follow the source wrist as the shoulders turn.
  const other=sides[l.side<0?1:0];
  const lead=walk && !red?(at(...l.wrist).z-at(...other.wrist).z)*.0015:0;
  const swing=angle(upper)+lead;
  const spread=p=>Math.atan2(l.side*p.x,Math.hypot(p.y,p.z));
  const raise=clamp(angle(lower),swing+.19,Math.min(1.91,swing+1.87));
  // Red C02 lets the arms hang at the sides. Only inherit the pitch
  // of the long sleeves, leaving a small clearance for the bare hands.
  if(red && walk) return [swing,.15,raise,.105];
  const out=clamp(spread(upper),.175,.81);
  return [swing,out,raise,walk?-.45:clamp(spread(lower)*.76,-.44,.78)];
}

// Fit in an upright frame, then restore the authored facing at the end.
function upright(p,code) {
  if(code==="c15") return p.set(-p.x,p.y,-p.z);
  if(code==="z18") return p.set(-p.x,p.z,p.y);
  return p;
}

// The blue outfit hides the hands inside long sleeves. Use the original
// elbow to guide the lateral reach and the cuff to aim the exposed hand.
// Solve the two projected lengths in the shoulder frame so the elbow
// always flexes forwards, even when the hand rises above the shoulder.
function gesture(l,at,root,back,code) {
  const {side}=l;
  const local=p=>p.sub(root).applyQuaternion(back).add(waist);
  const joint=local(at(...l.elbow)),tip=local(at(...l.wrist));
  const reach=smoothstep(tip.y,785,1075);
  let x=side*tip.x,y=tip.y,z=tip.z;
  let elbow=clamp(162+(side*joint.x-122)*.49,158,258);
  if(code==="c05" || code==="c052" || code==="c06") {
    x=Math.max(232,x);
    z=Math.max(393,z);
    elbow+=30;
  } else if(code==="c08" || code==="z05") {
    x=Math.max(x,70+reach*290);
    z=Math.max(z,reach*90);
    elbow+=reach*16;
  } else if(code==="c09") {
    const p=local(v(side*112,260,162));
    x=p.x*side;y=p.y;z=p.z;
    elbow=197;
  } else if(code==="z18") {
    if(side<0) {x=570;y=1160;z=35;elbow=270;}
    else return [-.58,.53,1.76,-.65];
  } else {
    // Avoid the chest on the inward sweep. Let an extended arm pass
    // beside the rib cage, with room for the fingertips past the cuff.
    const close=1-smoothstep(x,120,247);
    z+=close*Math.max(0,188+reach*78-z);
    x=Math.max(60,x);
  }
  const out=clamp((elbow-130)/155,.2,.95);
  const inward=clamp((x-130)*.83-155*out,-154,166)/201;
  const a=155*Math.sqrt(1-out*out),b=201*Math.sqrt(1-inward*inward);
  const distance=.82*Math.hypot(y-1075,z-14);
  const bend=Math.acos(clamp((distance*distance-a*a-b*b)/(2*a*b),-.42,.981));
  const swing=Math.atan2(z-14,1075-y)-Math.atan2(b*Math.sin(bend),a+b*Math.cos(bend));
  // Interpolate the bend relative to the upper arm. Easing two absolute
  // angles separately over-flexes the returning arm in C08 and Z05.
  const angles=[swing,Math.asin(out),bend,Math.asin(inward)];
  // Guide the hand only as the source reaches a contact pose. Follow the
  // original release instead of freezing the limb for the whole clip.
  const guide=(weight,target)=>angles.map((x,j)=>lerp(x,target[j],weight));
  if(code==="c08" && side<0) return guide(smoothstep(joint.y,888,1220),[2.05,.95,1.85,-.28]);
  if(code==="c10" && side<0) return guide(smoothstep(tip.y,1100,1290),[1.95,.26,.74,-.35]);
  if(code==="j01") return guide(smoothstep(tip.y,1042,1110),[.83,.32,1.76,-.19]);
  if(code==="j07") return side<0 ? guide(smoothstep(-joint.z,0,149),[-1.08,1.05,1.64,-.482]) :
    guide(smoothstep(-tip.x,4,80),[.36,.34,.55,-1.11]);
  return angles;
}

// ROLE/106 story and battle tracks can translate, turn through several
// revolutions or lie on the floor. Solve in the belt frame, leaving the
// authored world path (and all independent prop tracks) alone.
function redKey(source,code,k) {
  const belt=source(25).sub(source(160)),origin=source(44,55);
  const lying=code==="z18",seated=code==="c09";
  const yaw=lying ? new Quaternion(0,Math.SQRT1_2,Math.SQRT1_2,0) :
    turn(vertical,Math.atan2(-belt.z,belt.x));
  const inverse=yaw.clone().invert();
  origin.y=0;
  if(lying) origin.z=0;
  const at=(...ids)=>source(...ids).sub(origin).applyQuaternion(inverse);
  const root=at(44,55).sub(v(0,0,22)),body=torsoFrame(at,root);
  if(code==="j13") {
    // The cheering pose rocks from shoulder to shoulder, while the
    // neck stays nearly centred. Use the shoulder line for the roll.
    const line=at(4,6).sub(at(142,144));
    body.multiply(turn(v(0,0,1),Math.asin(line.y/line.length())));
  }
  const center=at(292,369),head=headFrame(at).multiply(neutral);
  // Allow for the folded knees in low stances and the hair under the head in Z18.
  const offset=lying?v(0,0,80):v(0,seated?seatLift(code):Math.max(0,607-root.y),0);
  const back=body.clone().invert();
  const local=p=>p.sub(root).applyQuaternion(back).add(waist);
  const limbs=sides.map(l=>{
    const elbow=local(at(...l.elbow)),wrist=local(at(...l.wrist));
    const upper=elbow.clone().sub(local(at(...l.shoulder))).normalize();
    const lower=wrist.clone().sub(elbow).normalize();
    const {side}=l;
    let plant=0;
    if(side<0) {
      if(["c12","j01","j05","j08"].includes(code)) plant=1;
      if(code==="j21") plant=1-smoothstep(k,2,4)+smoothstep(k,33,35);
    } else if(code==="z04") plant=1;
    else if(code==="j01") plant=smoothstep(k,1,5)*(1-smoothstep(k,33,38));
    const behind=code==="z19"?1:code==="j21"?smoothstep(k,4,6)*(1-smoothstep(k,30,32)):0;
    // A deeply bent knee sits closer to the thigh ring than a standing knee.
    const bend=lying ? .2 : code==="z19" ? .32 : .58;
    const knee=at(...l.above).lerp(at(...l.below),bend),ankle=at(...l.ankle);
    const heel=at(l.heel),toe=at(l.toe),floor=Math.max(0,Math.min(heel.y,toe.y));
    const arm=redReach(side,upper,lower,plant,behind,root.clone().add(offset),body,code,k,elbow,wrist);
    const forward=toe.sub(heel).normalize();
    if(lying || code==="z19") return {arm,knee,ankle,heel,forward};
    const heading=clamp(Math.atan2(forward.x,Math.max(.22,forward.z)),-.82,.82);
    return {arm,knee,ankle,floor,heading,pitch:Math.asin(-forward.y)};
  });
  return {root:root.add(offset),body,center:center.add(offset),head,limbs,offset,origin,yaw};
}

// The MV3 wrists are inside very long sleeves. Transport the two axes
// independently, then reserve space for the exposed hand and thumb.
function redReach(side,upper,lower,plant,behind,root,body,code,k,sourceElbow,sourceWrist) {
  const shoulder=v(side*139,1074,10);
  if(code==="j21" && side<0 && (k===4 || k===32)) {
    upper.set(-.96,-.24,-.38).normalize();
    lower.set(-.85,.36,.32).normalize();
  }
  if(code==="c09") {
    upper.set(side*.32,-1,.025).normalize();
    lower.set(-side*.46,-.27,1).normalize();
    // Keep the palm over the thigh while the seated torso breathes.
    const hand=shoulder.clone().sub(waist).addScaledVector(upper,196)
      .addScaledVector(lower,257).applyQuaternion(body).add(root);
    lower.addScaledVector(vertical.clone().applyQuaternion(body.clone().invert()),
      (271-hand.y)/227).normalize();
    return {upper,lower};
  } else if(code==="z18") {
    if(side>0) {
      // Rest the left hand across the abdomen. Allow it inside the usual
      // sleeve clearance so the wrist and fingertips can meet the suit.
      upper.set(.52,-.8,.33).normalize();
      lower.set(-1,-.06,.186).normalize();
      return {upper,lower};
    }
    upper.set(-1,-.28,.04).normalize();
    lower.set(-1,.55,.36).normalize();
  } else if(code==="j13") {
    // Sleeves point forward over the raised hands, with the elbow
    // alternating between a tucked and an outstretched pose.
    upper.set(side,upper.y,.005).normalize();
    lower.set(lower.x,.97,.36).normalize();
    return {upper,lower};
  } else if(code==="c14") {
    wave(side,sourceElbow,sourceWrist);
    upper.copy(sourceElbow).sub(shoulder).normalize();
    lower.copy(sourceWrist).sub(sourceElbow).normalize();
    return {upper,lower};
  } else if(code==="j08" && side>0) {
    // Bring the left fingertips to the mouth through the space
    // in front of the chin, avoiding the default raised-arm spread.
    const high=smoothstep(k,2,7)*(1-smoothstep(k,35,40));
    const x=clamp((sourceWrist.x-15)*.5,-46,100);
    upper.set(.39-.26*high,-1+high*.93,.17+.83*high).normalize();
    lower.set(.18-.79*high+x*.003,-1+1.95*high,.32-.69*high+3*high*(1-high)).normalize();
    return {upper,lower};
  } else if(code==="z12" && side<0) {
    const cut=smoothstep(k,1,3)*(1-smoothstep(k,5,7));
    upper.lerp(v(-.24,-.1,.966),cut).normalize();
    lower.lerp(v(.92,.32,.28),cut).normalize();
    if(cut) return {upper,lower};
  }
  if(behind) {
    upper.lerp(v(side*.90,1.13,code==="j21"?-1.29:-.90),behind);
    lower.lerp(v(-side*.94,.66,code==="j21"?-.71:-.43),behind);
  }
  if(plant) {
    const inverse=body.clone().invert();
    const target=code==="j01"?v(side*157,858,47):v(side*167,779,90);
    target.sub(waist).applyQuaternion(inverse).add(waist).sub(shoulder);
    const reach=clamp(target.length(),235,384),axis=target.normalize();
    const along=(reach*reach+196*196-194*194)/(2*reach);
    const pole=code==="j01"?v(side*.89,0,-.72).applyQuaternion(inverse):v(side*.8,0,-.74);
    pole.projectOnPlane(axis).normalize();
    const hinge=pole.multiplyScalar(Math.sqrt(196*196-along*along)).addScaledVector(axis,along);
    upper.lerp(hinge.clone().normalize(),plant);
    lower.lerp(axis.multiplyScalar(reach).sub(hinge).normalize(),plant);
  }
  if(code==="j01" && plant===1) return {upper,lower};
  // Keep the projected elbow forward through the whole reach, even
  // while one of the original sleeves passes through full extension.
  const anchor=shoulder.clone().addScaledVector(upper,196);
  const tip=anchor.clone().addScaledVector(lower,194);
  fitElbow(shoulder,anchor,tip,code);
  upper.copy(anchor).sub(shoulder).normalize();
  lower.copy(tip).sub(anchor).normalize();
  const spread=(d,min)=>{
    d.normalize();
    if(side*d.x>=min) return;
    const r=Math.sqrt(1-min*min)/Math.max(1e-8,Math.hypot(d.y,d.z));
    d.set(side*min,d.y*r,d.z*r);
  };
  spread(upper,.23+.41*smoothstep(upper.y,-.42,.56));
  const elbow=shoulder.clone().addScaledVector(upper,196);
  const hand=elbow.clone().addScaledVector(lower.normalize(),256);
  const raised=smoothstep(hand.y,1050,1250);
  const near=1-smoothstep(Math.abs(hand.z),116,256);
  const sweep=code==="j21"?1-behind:0;
  const squat=1-smoothstep(root.y,585,754);
  // Keep the raised hand clear of the temple as it reaches for a rung.
  const outside=Math.max(lerp(65,206+raised*115,near),sweep*324,climbing(code)?raised*175:0,
    (1-smoothstep(hand.y,840,980))*squat*260);
  const limit=lerp(outside,104,Math.max(plant,behind))+430*behind*(1-behind);
  spread(lower,clamp((limit-side*elbow.x)/256,-.96,.93));
  // Clear both knees on the way into the low forward strike.
  if(side<0 && ["z5041","z5081","z5071"].includes(code)) {
    const drop=elbow.clone().sub(waist).addScaledVector(lower,263).applyQuaternion(body).add(root);
    const weight=1-smoothstep(drop.y,345,490);
    lower.lerp(v(-.85,-.5,.04),weight).normalize();
    tip.copy(elbow).addScaledVector(lower,194);
    fitElbow(shoulder,elbow,tip,code);
    upper.copy(elbow).sub(shoulder).normalize();
    lower.copy(tip).sub(elbow).normalize();
  }
  const bend=upper.angleTo(lower);
  if(bend>1.97) lower.applyAxisAngle(lower.clone().cross(upper).normalize(),bend-1.97);
  return {upper,lower};
}

function redSoleHeight({foot,arm,pivot},rest,sole,lying=false) {
  const p=v();
  let low=Infinity;
  for(let i=foot;i<arm;i++) {
    p.fromArray(rest,3*i).sub(pivot).applyQuaternion(sole);
    low=Math.min(low,lying?p.z:p.y);
  }
  return 1-low;
}

// Fit the two crossed poses to the authored shins and boot soles. Both
// boots can roll sideways, so pitch and heading alone lose the toe direction.
function redCrossedLeg(l,track,code,rest) {
  const {forward,heel}=track;
  const knee=track.knee.clone(),ankle=track.ankle.clone();
  const up=ankle.clone().sub(heel).projectOnPlane(forward);
  // The bare foot slopes down from heel to toe in its rest mesh.
  const sole=legFrame(up,forward).multiply(turn(X,-.17));
  // The source ankle ring sits 60 mm up the boot shaft.
  ankle.addScaledVector(ankle.clone().sub(knee).normalize(),60);
  if(code==="z18") {
    // Local Z is height. Lay the right shin UNDER the left calf.
    if(l.side<0) knee.z=Math.max(68,knee.z);
    else {
      knee.z+=24;
      ankle.z+=5;
    }
    ankle.z=Math.max(ankle.z,redSoleHeight(l,rest,sole,true));
  } else {
    // Keep the feet close in profile, clearing the left heel and calf.
    ankle.y-=16;
    if(l.side<0) {
      ankle.x+=8;
      ankle.z-=54;
    } else knee.x+=18;
    ankle.y=Math.max(ankle.y,redSoleHeight(l,rest,sole));
  }
  return {knee,ankle,sole};
}

// Both forms climb on the same rungs. Leave room for the shin when
// the leading foot rises and the knee approaches the hip.
function fitClimb(hip,knee,ankle) {
  knee.y=Math.min(knee.y,hip.y-107);
  ankle.y=Math.min(ankle.y,knee.y-136);
  knee.z=Math.min(knee.z,hip.z+303);
  ankle.z=Math.min(ankle.z,hip.z+347);
}

// Use the MV3 knee to select the bend plane. The boot sole is longer
// than the foot, so fit the contact height again after limiting pitch.
function redLeg(l,a,b,t,root,code,rest,stance) {
  const {side}=l;
  const hip=v(side*70,root.y-126,root.z-6);
  const ankle=v().lerpVectors(a.ankle,b.ankle,t);
  const knee=v().lerpVectors(a.knee,b.knee,t);
  const floor=lerp(a.floor,b.floor,t);
  const sole=new Quaternion();
  const contact=()=>redSoleHeight(l,rest,sole);
  const heading=lerp(a.heading,b.heading,t);
  let pitch=lerp(a.pitch,b.pitch,t);
  ankle.x=side*clamp(side*ankle.x,62,352);
  ankle.z-=55*Math.sin(pitch);
  const fit=()=>{
    sole.copy(turn(vertical,heading)).multiply(turn(X,pitch));
    ankle.y=contact()+floor;
  };
  fit();
  const axis=angle(ankle.clone().sub(knee));
  pitch=clamp(pitch,-axis-.68,-axis+.8);
  fit();
  if(stance) {
    const first=stance.key.limbs[side<0?0:1];
    const from=stance.inverse.clone().multiply(stance.key.yaw);
    sole.copy(from).multiply(turn(vertical,first.heading));
    ankle.copy(first.ankle).applyQuaternion(stance.key.yaw).add(stance.key.origin)
      .sub(stance.origin).applyQuaternion(stance.inverse);
    ankle.y=contact();
  }
  const down=ankle.clone().sub(hip);
  const distance=down.length();
  down.normalize();
  const pole=knee.clone().sub(hip).projectOnPlane(down);
  const front=v(side*.14,0,1).projectOnPlane(down).normalize();
  const flex=clamp(pole.length(),14,Math.min(261,distance*.60));
  pole.x=side*Math.max(-12,side*pole.x);
  // When a boot passes directly under the hip the projected knee
  // can cross zero. Fade the lateral component before normalizing:
  // switching bend planes at zero made Z04 twitch on the last frame.
  const forward=pole.dot(front);
  if(forward<0) pole.copy(front);
  else {
    const bias=code.startsWith("z")?1-.76*smoothstep(forward,0,48):.24;
    pole.normalize().lerp(front,bias).normalize();
  }
  knee.lerpVectors(hip,ankle,.515).addScaledVector(pole,flex);
  knee.x=side*Math.max(66,side*knee.x);
  knee.z=Math.max(hip.z-175,knee.z);
  if(code==="z5061") {
    // The airborne trailing leg points back past the vertical in the dive.
    const trail=smoothstep(hip.z-ankle.z,210,450);
    knee.z=lerp(knee.z,hip.z-128,trail);
    knee.y=lerp(knee.y,hip.y-196,trail);
  }
  if(climbing(code)) fitClimb(hip,knee,ankle);
  else knee.y=Math.min(knee.y,hip.y-Math.max(144,Math.abs(knee.z-hip.z)*.7));
  return {knee,ankle,sole};
}

function redLegPose(l,a,b,t,root,code,rest,stance) {
  // Solve knee poles and ankle limits at MV3 keys. Interpolating raw
  // targets before applying the constraints can reverse the knee at
  // full extension, or jump between pitch limits during a dive.
  const {side,top,joint,pivot}=l;
  const hip=v(side*70,root.y-126,root.z-6);
  const leg=a.solved && b.solved ? {
    knee:v().lerpVectors(a.solved.knee,b.solved.knee,t),
    ankle:v().lerpVectors(a.solved.ankle,b.solved.ankle,t),
    sole:a.solved.sole.clone().slerp(b.solved.sole,t)
  } : redLeg(l,a,b,t,root,code,rest,stance);
  const {knee,ankle,sole}=leg;
  if(a.solved && t && code!=="z18") ankle.y=Math.max(ankle.y,redSoleHeight(l,rest,sole));
  const thigh=align(joint.clone().sub(top),knee.clone().sub(hip));
  const shin=align(joint.clone().sub(pivot),knee.clone().sub(ankle));
  const stretch=knee.clone().sub(hip).sub(joint.clone().sub(top).applyQuaternion(thigh));
  const lift=smoothstep(knee.y-hip.y,-220,-110);
  return {hip,knee,ankle,top,joint,pivot,thigh,shin,sole,stretch,frontEase:.24,
    red:true,lift,seamHeight:631,stride:true};
}

// Interpolate on the unit sphere. A linear blend of opposing cuff axes
// can snap through a zero-length forearm halfway through a fast strike.
function blendReach(a,b,t,code) {
  const blend=(x,y)=>x.clone().applyQuaternion(new Quaternion().slerp(align(x.clone(),y.clone()),t));
  const upper=blend(a.upper,b.upper),lower=blend(a.lower,b.lower);
  const elbow=upper.multiplyScalar(196),wrist=lower.multiplyScalar(194).add(elbow);
  fitElbow(v(),elbow,wrist,code);
  lower.copy(wrist).sub(elbow).normalize();
  upper.normalize();
  return {upper,lower};
}

function pose(clip,k,code,red) {
  const source=red?redLandmarks(clip.tracks[clip.sourceGroup.track],k,code):landmarks(clip.tracks[0],k);
  if(red && !travelling(code)) return redKey(source,code,k);
  const at=(...ids)=>upright(source(...ids),code);
  const root=at(44,55).sub(v(0,0,22)),body=torsoFrame(at,root);
  const head=headFrame(at).multiply(neutral),center=at(292,369);
  root.y+=seatLift(code);
  const back=body.clone().invert();
  const limbs=sides.map(l=>{
    const arm=code==="z17" ? null :
      travelling(code) ? armPose(l,at,back,code==="c02",red) : gesture(l,at,root,back,code);
    if(code==="c09") return {arm};
    const knee=at(...l.above).lerp(at(...l.below),.58),ankle=at(...l.ankle);
    const heel=at(l.heel),toe=at(l.toe);
    if(code==="z17" || code==="z18") return {arm,knee,ankle,forward:toe.sub(heel)};
    const pitch=Math.atan2(heel.y-toe.y,toe.z-heel.z);
    const floor=Math.max(0,Math.min(heel.y,toe.y));
    return {arm,knee,ankle,pitch,floor};
  });
  // Z17 shifts weight onto the hands. Follow the pelvis independently of the chest.
  const base=code==="z17"?at(92).add(v(-15,-47,-39)):null;
  return {root,body,head,center,limbs,base};
}

// The long sleeves touch the floor in Z17. Plant the exposed hands
// instead, accounting for the lowest fingertip as the shoulders move.
function brace(l,root,body,draw,rest) {
  const {side,arm,end}=l;
  const shoulder=v(side*130,1075,14),joint=v(side*166,926,-4),wrist=v(side*200,731,33);
  const back=body.clone().invert();
  const toLocal=p=>p.sub(root).applyQuaternion(back).add(waist);
  const tip=toLocal(side<0?v(-153,92,397):v(259,92,261));
  const elbow=shoulder.clone().lerp(tip,.44);
  elbow.x+=side*43;
  fitElbow(shoulder,elbow,tip,"z17");
  const a=align(joint.clone().sub(shoulder),elbow.clone().sub(shoulder));
  const b=align(wrist.clone().sub(joint),tip.clone().sub(elbow));
  const q=new Quaternion(),start=v(),endPoint=v();
  const base=tip.clone().sub(waist).applyQuaternion(body).add(root);
  let low=Infinity;
  for(let i=arm+17*21;i<end;i++)
    low=Math.min(low,start.fromArray(rest,i*3).sub(wrist).applyQuaternion(b).applyQuaternion(body).y+base.y);
  tip.add(v(0,1-low,0).applyQuaternion(back));
  draw(arm,end,(p,n)=>{
    const y=p.y,top=y>=joint.y;
    const t=clamp((y-joint.y)/((top?shoulder:wrist).y-joint.y),0,1);
    start.copy(joint).lerp(top?shoulder:wrist,t);
    endPoint.copy(elbow).lerp(top?shoulder:tip,t);
    q.copy(b).slerp(a,smoothstep(y,862,990));
    p.sub(start).applyQuaternion(q).add(endPoint).sub(waist).applyQuaternion(body).add(root);
    n.applyQuaternion(q).applyQuaternion(body);
  });
}

function swingArm(l,angles,root,body,draw,code) {
  const {side,arm,end}=l;
  const [swing,out,raise,inward]=angles;
  const shoulder=v(side*130,1075,14),joint=v(side*166,926,-4),wrist=v(side*200,731,33);
  const direction=(a,b)=>v(side*Math.sin(b),-Math.cos(a)*Math.cos(b),Math.sin(a)*Math.cos(b));
  const upper=direction(swing,out),lower=direction(travelling(code)?raise:swing+raise,inward);
  const elbow=shoulder.clone().addScaledVector(upper,shoulder.distanceTo(joint));
  const a=align(joint.clone().sub(shoulder),upper);
  const palm=wrist.sub(joint);
  const b=["c05","c052","c06","c08"].includes(code) ?
    align(palm.applyQuaternion(a),lower).multiply(a) : align(palm,lower);
  const q=new Quaternion(),twist=new Quaternion();
  const roll=code==="c09"?turn(lower,side*1.10):null;
  draw(arm,end,(p,n)=>{
    const y=p.y;
    q.copy(b).slerp(a,smoothstep(y,862,990));
    if(roll) q.premultiply(twist.identity().slerp(roll,1-smoothstep(y,731,920)));
    p.sub(joint).applyQuaternion(q).add(elbow);
    p.sub(waist).applyQuaternion(body).add(root);
    n.applyQuaternion(q).applyQuaternion(body);
  });
}

// Each ring has 48 edges and one duplicate vertex at the UV split.
// Rows 1–3 join the suit to the first full thigh section (row 4).
const ring=49,thighRow=4;
// Confine the red binding to the hem when a long stride stretches the
// gap between the fixed top ring and the first mobile thigh ring.
const redBands=[0,.09,.27,.59];
const fraction=y=>y>=410?(y-410)/318:(410-y)/300;

// C03/C04 swing far enough to expose the sideways offset of the standing
// leg. Remove most of that offset once on the private copy of the bind pose.
function prepareStride(l,rest) {
  const p=v(),next=v(),lo=v(),hi=v();
  for(let i=l.leg+thighRow*ring;i<l.foot;i+=ring) {
    const row=rest.slice(i*3,(i+ring)*3);
    lo.setScalar(Infinity);
    hi.setScalar(-Infinity);
    for(let h=0;h<ring-1;h++) {
      p.fromArray(row,3*h);
      lo.min(p);
      hi.max(p);
    }
    const center=lo.lerp(hi,.5),y=center.y;
    const axis=l.joint.clone().lerp(y>=410?l.top:l.pivot,fraction(y));
    const shift=axis.sub(center).multiplyScalar(.8*smoothstep(y,132,220));
    // Centre the eight inner seam edges on the inside of the thigh.
    // Fade the shift out before the ankle so the foot stays attached.
    const phase=4*smoothstep(y,165,595);
    for(let h=0;h<ring;h++) {
      const a=(h+Math.floor(phase))%(ring-1),b=(a+1)%(ring-1);
      p.fromArray(row,3*a).lerp(next.fromArray(row,3*b),phase%1);
      p.add(shift).toArray(rest,3*(i+h));
    }
  }
}

// Align local Y with the bone, then twist about it using the projected boot axis.
function legFrame(up,front) {
  const q=align(vertical.clone(),up);
  const p=front.clone().applyQuaternion(q.clone().invert());
  return q.multiply(turn(vertical,Math.atan2(p.x,p.z)));
}

// Z17 hip plane from the two extended thighs. The waist blends back to torsoFrame.
const seat=v(0,728,0),pelvis=legFrame(v(-.61,.295,.75),v(.58,-.86,.4));
function floorPose(l,a,b,t,root,code,rest,base) {
  const {side,foot,arm,top,joint,pivot}=l;
  const lying=code==="z18";
  const knee=v().lerpVectors(a.knee,b.knee,t),ankle=v().lerpVectors(a.ankle,b.ankle,t);
  const forward=v().lerpVectors(a.forward,b.forward,t).normalize();
  const hip=v(side*70,root.y-126,root.z-6);
  if(!lying) {
    hip.set(side*70,0,0).applyQuaternion(pelvis).add(base);
    knee.y+=1;
    ankle.z-=39;
  } else if(side<0) {
    // Z18 is solved upright with floor height on Z. Separate the folded
    // right heel from the extended left calf without uncrossing the legs.
    knee.x-=20;
    ankle.x+=10;ankle.y-=3;
  } else {
    knee.add(v(14,8,34));
    ankle.y-=19;
  }
  // Preserve the source roll and toe direction within the ankle's range,
  // then land the lowest point of the actual bare foot on the floor.
  const ankleDir=knee.clone().sub(ankle).normalize();
  const sole=legFrame(ankleDir,forward);
  sole.multiply(turn(X,-Math.asin(clamp(ankleDir.dot(forward),-.52,.17))));
  const p=v();
  let low=Infinity;
  for(let i=foot*3;i<arm*3;i+=3) {
    p.fromArray(rest,i).sub(pivot).applyQuaternion(sole);
    low=Math.min(low,lying?p.z:p.y);
  }
  if(lying) ankle.z=1-low;
  else ankle.y=1-low;
  const shin=legFrame(knee.clone().sub(ankle),forward);
  const thigh=lying?align(joint.clone().sub(top),knee.clone().sub(hip)):legFrame(hip.clone().sub(knee),forward);
  if(lying) shin.slerp(thigh,.27);
  const stretch=knee.clone().sub(hip).sub(joint.clone().sub(top).applyQuaternion(thigh));
  return {hip,knee,ankle,top,joint,pivot,thigh,shin,sole,stretch,stride:true,base};
}

// Keep a little extra clearance when the feet pass. The source boot is
// taller and longer than the bare foot. Fit the heel/toe contact, not its cuff.
function legPose(l,a,b,t,root,code,rest,base,red,passing) {
  const {side,foot,arm,top,joint,pivot}=l;
  if(code==="z17" || code==="z18") return floorPose(l,a,b,t,root,code,rest,base);
  const hip=v(side*70,root.y-126,root.z-(code==="c03"?33:6));
  function contact(pitch,floor) {
    const c=Math.cos(pitch),s=Math.sin(pitch);
    let low=Infinity;
    for(let i=foot*3;i<arm*3;i+=3) {
      const y=rest[i+1]-pivot.y,z=rest[i+2]-pivot.z;
      low=Math.min(low,y*c-z*s);
    }
    return 1+floor-low;
  }
  if(code==="c09") {
    // C09 rests on the insteps.
    const ankle=v(hip.x,contact(2.21,0),-38);
    return {hip,ankle,top,joint,pivot,sole:turn(X,2.21),fold:true,stride:true};
  }
  const knee=v().lerpVectors(a.knee,b.knee,t);
  const ankle=v().lerpVectors(a.ankle,b.ankle,t);
  const walk=red && code==="c02";
  if(walk) {
    knee.x=side*(43+14*passing);
    ankle.x=side*(32+25*passing);
  } else {
    knee.x=side*(60+clamp((side*knee.x-50)*.52,-3,26));
    ankle.x=side*(59+clamp((side*ankle.x-52)*.68,-3,90));
  }
  const climb=climbing(code);
  if(code==="c15" || climb) {
    knee.x=side*72+root.x*.5;
    ankle.x=side*73;
    hip.x+=root.x;
  }
  let pitch=lerp(a.pitch,b.pitch,t);
  ankle.z-=55*Math.sin(pitch);
  const floor=lerp(a.floor,b.floor,t);
  ankle.y=contact(pitch,floor);
  // Limit ankle rotation relative to the shin and re-fit the foot.
  const axis=angle(ankle.clone().sub(knee));
  pitch=clamp(pitch,-axis-.74,-axis+.83);
  ankle.y=contact(pitch,floor);
  const dy=hip.y-ankle.y,dz=ankle.z-hip.z,d=Math.hypot(dy,dz);
  const flex=Math.max(10,((knee.y-hip.y)*dz+(knee.z-hip.z)*dy)/d);
  knee.y=(hip.y+ankle.y)*.5+dz/d*flex;
  knee.z=(hip.z+ankle.z)*.5+dy/d*flex;
  // Leave room below the leg opening as the leading knee rises.
  if(climb) fitClimb(hip,knee,ankle);
  else if(code==="c06") knee.y=Math.min(knee.y,hip.y-107);
  // At takeoff the heel fit shortens the raised thigh. Ease the knee
  // forward and slim only the compressed cross sections in bendLeg.
  const lift=red && code==="c04" ? smoothstep(knee.y-hip.y,-220,-110) : 0;
  knee.z+=32*lift;
  knee.y-=10*lift;
  const sole=turn(X,pitch);
  const thigh=align(joint.clone().sub(top),knee.clone().sub(hip));
  const shin=align(joint.clone().sub(pivot),knee.clone().sub(ankle));
  const stretch=knee.clone().sub(hip).sub(joint.clone().sub(top).applyQuaternion(thigh));
  // Both legs need the same clearance at the shared seam. Deep lifts
  // need more give at the lower edge than an ordinary stride.
  const frontEase=climb || code==="c06" ? .25 : code==="c04" ? (red ? .24 : .7) : 1;
  // Both copies of the inner seam must already be on the pelvis at
  // its lowest point, even when the thighs swing apart.
  return {hip,knee,ankle,top,joint,pivot,thigh,shin,sole,stretch,frontEase,
    red,lift,walk,seamHeight:red?631:636,stride:red || code!=="c02"};
}

// Share one smooth rotation across the lower suit and the top of each
// thigh. The common centre seam stays on the pelvis as the stride opens.
function hipJoint(p,n,q,leg,root) {
  const {hip,top,thigh,stride}=leg;
  if(leg.base) {
    p.sub(seat).applyQuaternion(pelvis).add(leg.base);
    n.applyQuaternion(pelvis);
    return;
  }
  if(leg.fold) {
    const z=p.z;
    p.y=199+.72*z;
    p.z=root.z+21+.42*z;
    n.applyQuaternion(q.setFromAxisAngle(X,-1.05));
    return;
  }
  // The short walking stride already clears the opening. Raising the
  // middle here would turn the smooth edge into two hanging lobes.
  if(stride && !leg.walk) {
    // Give the two thighs room to rotate in opposite directions while
    // keeping both copies of the centre seam on the same pelvic line.
    const seam=(1-smoothstep(Math.abs(p.x),0,80))*(1-smoothstep(p.y,644,776));
    const front=smoothstep(p.z,0,80);
    p.y+=seam*(50-(leg.red ? 43 : 26)*front*(leg.relax??0));
    // Keep clearance at the low hem only. Release it up the front panel
    // and as the feet come back down, so the cloth doesn't crease again.
    const release=Math.max(leg.relax??0,smoothstep(p.z,69,99));
    const pull=1-lerp(leg.frontEase??1,1,release)*front;
    p.z+=seam*pull*(hip.z-root.z-.6*p.z);
  }
  const outside=smoothstep(Math.abs(p.x),7,112);
  const inside=1-smoothstep(p.y,521-32*smoothstep(-p.z,15,64),leg.seamHeight??636);
  const w=lerp(inside,1-smoothstep(p.y,stride?653:532,810),outside);
  const length=(728-p.y)/318*w;
  q.identity().slerp(thigh,w);
  p.sub(top).applyQuaternion(q).add(hip);
  p.z+=(1-w)*(root.z-hip.z);
  p.addScaledVector(leg.stretch,length);
  n.applyQuaternion(q);
}

// C09 ring profiles from the upper thigh to the instep, in mm. Control
// both outlines so the cap turns tightly while the calf stays nearly flat.
const kneeling=[
  [264,147,116,131,82],[249,191,110,172,78],[229,236,105,210,69],
  [200,278,101,240,59],[167,310,98,254,51],[132,330,95,261,49],
  [99,340,92,264,48],[67,332,89,265,49],[41,321,88,264,52],
  [20,301,86,258,55],[2,263,81,240,56],[-4,204,92,206,53],
  [4,127,110,135,46],[20,58,108,80,41],[48,-37,113,11,40]
].map(([outerY,outerZ,innerY,innerZ,radius])=>{
  const h=(outerY-innerY)/2,d=(outerZ-innerZ)/2;
  return {height:(outerY+innerY)/2,forward:(outerZ+innerZ)/2,
    scale:Math.hypot(h,d)/radius,rotation:turn(X,Math.atan2(-h,d))};
});

function bendLeg(l,leg,root,draw) {
  const {hip,knee,ankle,top,joint,pivot,thigh,shin,sole}=leg;
  const q=new Quaternion(),offset=v(),base=v();
  draw(l.foot,l.arm,(p,n)=>{
    p.sub(pivot).applyQuaternion(sole).add(ankle);
    n.applyQuaternion(sole);
  });
  if(leg.stride) draw(l.leg,l.leg+ring,(p,n)=>hipJoint(p,n,q,leg,root));
  // The three missing rows are filled by finishStride once both ends move.
  const start=l.leg+(leg.stride?thighRow*ring:0);
  if(leg.fold) return draw(start,l.foot,(p,n,i)=>{
    const y=p.y;
    const row=Math.floor((i-l.leg)/ring);
    base.copy(joint).lerp(y>=410?top:pivot,fraction(y));
    const profile=kneeling[row-thighRow];
    offset.set(hip.x,profile.height,profile.forward);
    p.sub(base);
    p.z*=profile.scale;
    p.applyQuaternion(profile.rotation).add(offset);
    n.applyQuaternion(profile.rotation);
  });
  // Round the bend between the thigh and calf. A plain rotation at the
  // centre of the knee folds the back rings into one another in a crouch.
  const up=hip.clone().sub(knee).normalize(),down=ankle.clone().sub(knee).normalize();
  const bend=Math.acos(clamp(-up.dot(down),-1,1));
  const radius=70,reach=radius*Math.tan(bend/2);
  const center=up.clone().add(down).multiplyScalar(radius/Math.sin(bend)).add(knee);
  const radial=knee.clone().addScaledVector(down,reach).sub(center);
  const axis=up.clone().cross(down).normalize();
  const swing=new Quaternion();
  draw(start,l.foot,(p,n)=>{
    const y=p.y;
    if(!leg.stride && y>=562) return hipJoint(p,n,q,leg,root);
    const above=y>=410;
    const u=fraction(y);
    base.copy(joint).lerp(above?top:pivot,u);
    offset.copy(knee).lerp(above?hip:ankle,u);
    const distance=offset.distanceTo(knee);
    if(distance<reach) {
      const alpha=.5+(above ? .5 : -.5)*distance/reach;
      swing.setFromAxisAngle(axis,alpha*bend);
      offset.copy(radial).applyQuaternion(swing).add(center);
      q.copy(shin).slerp(thigh,alpha);
    } else if(above) q.copy(thigh);
    else q.copy(sole).slerp(shin,smoothstep(y,132,230));
    p.sub(base);
    if(leg.red) {
      const taper=smoothstep(y,430,570);
      p.z*=1-(.05+.15*leg.lift)*taper;
      p.x*=1-(leg.walk ? .19 : .10)*taper;
    }
    p.applyQuaternion(q).add(offset);
    n.applyQuaternion(q);
  });
}

// Join the posed opening to the thigh along each column. Relax the
// contour using local edge lengths so unevenly spaced rings don't slide
// along the leg. The opening and the ankle are fixed throughout.
function finishStride(l,xyz,normals,red) {
  const step=ring*3,prev=v(),curr=v(),next=v();
  for(let h=0;h<ring;h++) {
    const start=(l.leg+h)*3;
    prev.fromArray(xyz,start);
    next.fromArray(xyz,start+thighRow*step);
    for(let r=1;r<thighRow;r++)
      curr.lerpVectors(prev,next,red ? redBands[r] : r/thighRow).toArray(xyz,start+r*step);
    for(let j=start+step;j<3*(l.foot-ring);j+=step) {
      curr.fromArray(xyz,j);
      next.fromArray(xyz,j+step);
      const a=prev.distanceTo(curr),b=next.distanceTo(curr);
      next.lerp(prev,b/(a+b)).lerp(curr,.4).toArray(xyz,j);
      prev.copy(curr);
    }
  }
  ringNormals(l.leg,l.foot,ring,-l.side,xyz,normals);
}

// Keep the two end rings sewn to their neighbours. Derive intermediate
// normals from the new surface, including across the UV split.
function ringNormals(first,end,width,sign,xyz,normals) {
  const step=width*3,prev=v(),curr=v(),next=v();
  for(let i=first+width;i<end-width;i+=width) {
    const start=i*3;
    for(let h=0;h<width-1;h++) {
      const j=start+h*3,left=h===0?width-2:h-1;
      prev.fromArray(xyz,j+step).sub(curr.fromArray(xyz,j-step));
      next.fromArray(xyz,j+3).sub(curr.fromArray(xyz,start+left*3));
      next.cross(prev).normalize().multiplyScalar(sign).toArray(normals,j);
    }
    normals.copyWithin(start+step-3,start,start+3);
  }
}

// Keep the strap on the head as the fringe lifts. Only the affected
// clips need more clearance, and the adjustment is constant in head space.
function fitGoggles(rest,code) {
  if(!["c052","c06","c08","c07","c12","j02","j09","z18"].includes(code)) return;
  const wind=["j02","c052","c08"].includes(code)?1:.25;
  const temple=code==="z18"?.325:code==="c07"?.165:.115;
  for(let i=goggles*3;i<rest.length;i+=3) {
    const z=rest[i+2],fringe=clamp(z/130,0,1);
    const spread=temple*smoothstep(Math.abs(rest[i]),103,142);
    rest[i]*=1+(.032+.036*wind+spread)*smoothstep(z,-4,63);
    rest[i+1]+=fringe*(4+25*wind);
    rest[i+2]+=fringe*(5+30*wind);
  }
}

// Red C01 leans sideways, with a planted right hand and a wider stance.
// Undo those offsets once, on this clip's private bind pose. Both hands
// have the same vertex order and the right wrist bridge is already reversed.
function freeRedPose(rest,original) {
  const p=v(),n=v(),q=new Quaternion();
  const [right,left]=redSides;
  function unturn(start,end) {
    for(let i=start;i<end;i++) {
      p.fromArray(rest,3*i);
      p.x-=10*smoothstep(p.y,650,1100);
      const w=smoothstep(p.y,833,1065)*(1-smoothstep(p.y,1124,1196));
      q.setFromAxisAngle(vertical,-.25*w);
      p.z-=10;p.applyQuaternion(q);p.z+=10;
      p.y+=.084*p.x*w;
      // Release the extra width underneath the raised C01 arm.
      p.x+=21*smoothstep(-p.x,30,115)*smoothstep(p.y,861,970)*(1-smoothstep(p.y,1015,1100));
      // The C01 hand-on-hip pose also flares the back of the right
      // socket. Release that flare before swinging the arm.
      const cap=smoothstep(p.y,962,1062)*(1-smoothstep(p.y,1112,1140));
      p.x+=11*smoothstep(-p.x,45,105)*cap;
      n.fromArray(original,3*i).applyQuaternion(q);
      n.x-=.084*n.y*w;
      n.normalize().toArray(original,3*i);
      p.toArray(rest,3*i);
    }
  }
  unturn(neck,right.leg);
  unturn(left.end,rest.length/3);
  for(const l of redSides) {
    unturn(l.arm,l.arm+21);
    for(let i=l.leg*3;i<l.arm*3;i+=3) {
      const y=rest[i+1];
      rest[i]-=10*smoothstep(y,650,1100)+l.side*41*(1-smoothstep(y,160,630));
    }
  }
  const wrist=v();
  for(let i=left.hand-21;i<left.hand-1;i++) wrist.add(p.fromArray(rest,3*i));
  wrist.multiplyScalar(1/20);
  for(const data of [rest,original]) for(let i=0;i<left.end-left.hand;i++) {
    const start=3*(left.hand+i);
    p.fromArray(data,start);
    if(data===rest) p.sub(wrist);
    p.toArray(data,start);
    p.x*=-1;
    p.toArray(data,3*(right.hand+i));
  }
}

// The torso and arm use separate UVs and duplicate the socket edge.
// Join only the moving shoulder patch for smoothing. Cache its oriented
// triangle fans once per clip, then scatter back to both texture islands.
function redShoulderPatch(index,rest) {
  const weld=new Map(),caps=new Set(),rim=new Set();
  const p=v(),q=v(),o=v(),chestEnd=redSides[0].leg;
  for(const {arm} of redSides) {
    for(let h=0;h<20;h++) {
      p.fromArray(rest,(arm+h)*3);
      let i=neck;
      while(i<chestEnd && !q.fromArray(rest,i*3).equals(p)) i++;
      if(i===chestEnd) throw Error("红葵肩口未接合");
      weld.set(arm+h,i);
      rim.add(i);
    }
    for(let i=arm;i<arm+7*21;i+=21) {
      weld.set(i+20,weld.get(i)??i);
      if(i>arm) for(let h=0;h<20;h++) caps.add(i+h);
    }
  }
  const fans=new Map();
  function triangle(x,y,z) {
    if(!fans.has(x)) fans.set(x,[]);
    fans.get(x).push(y*3,z*3);
  }
  const vertex=i=>weld.get(i)??i;
  for(let i=0;i<index.length;i+=3) {
    const a=vertex(index[i]),b=vertex(index[i+1]),c=vertex(index[i+2]);
    if(!(a>=neck && a<chestEnd) && !caps.has(a) && !caps.has(b) && !caps.has(c)) continue;
    triangle(a,b,c);
    triangle(b,c,a);
    triangle(c,a,b);
  }
  // Fade the cap correction into the chest. The last ring stays put
  // but needs fresh normals because its neighbours moved.
  const patch=new Map();
  for(const i of caps) patch.set(i,.52);
  for(const i of rim) patch.set(i,.68);
  let layer=rim;
  for(const blend of [.44,.30,.17,.07,0]) {
    const next=[];
    for(const i of layer) for(const offset of fans.get(i)) {
      const j=offset/3;
      if(patch.has(j) || j<neck+4*81) continue;
      patch.set(j,blend);
      next.push(j);
    }
    layer=next;
  }
  const points=Array.from(patch,([i,blend])=>({
    offset:i*3,fan:fans.get(i),blend,value:v()
  }));
  return (xyz,normals)=>{
    for(let pass=0;pass<5;pass++) {
      for(const {offset,fan,blend,value} of points) {
        value.setScalar(0);
        for(let j=0;j<fan.length;j+=2) value.add(p.fromArray(xyz,fan[j]));
        value.multiplyScalar(2/fan.length).lerp(p.fromArray(xyz,offset),1-blend);
      }
      for(const {offset,value} of points) value.toArray(xyz,offset);
    }
    // Sum area-weighted normals across the join in the current pose.
    for(const {offset,fan,value} of points) {
      o.fromArray(xyz,offset);
      value.setScalar(0);
      for(let j=0;j<fan.length;j+=2) {
        p.fromArray(xyz,fan[j]).sub(o);
        q.fromArray(xyz,fan[j+1]).sub(o);
        value.add(p.cross(q));
      }
      value.normalize().toArray(normals,offset);
    }
    for(const [to,from] of weld) {
      xyz.copyWithin(to*3,from*3,from*3+3);
      normals.copyWithin(to*3,from*3,from*3+3);
    }
  };
}

// Form the cap in the shoulder's local frame before rotating the
// cross sections into the upper arm, forearm and hand.
function travelReach(side,[swing,out,raise,inward],code) {
  if(code==="c03") {
    // Follow the shoulder swing but let the elbow lead the returning
    // hand, with slightly more flex as the forearm comes forward.
    const extra=Math.max(0,.49+.12*smoothstep(swing,-.9,1.3)-(raise-swing));
    swing-=.36*extra;
    raise+=.64*extra;
  }
  const axis=(pitch,spread)=>v(side*Math.sin(spread),-Math.cos(pitch)*Math.cos(spread),Math.sin(pitch)*Math.cos(spread));
  return {upper:axis(swing,out),lower:axis(raise,inward)};
}

// J05 points with the left hand. Recover the palm axes from the bind pose
// and close the three fingers beside the index as the arm comes forward.
function pointFinger(p,n,amount) {
  const along=-p.y;
  if(along<=63) return;
  const across=(p.z-.15*along)*Math.cos(.35)-(p.x-.145*along)*Math.sin(.35);
  const flex=amount*(1-smoothstep(across,13,17));
  if(!flex) return;
  const pivot=v(.145*63,-63,.15*63);
  const q=turn(v(Math.sin(.35),0,-Math.cos(.35)),flex*(.76+.69*smoothstep(along,65,104)));
  p.sub(pivot).applyQuaternion(q).add(pivot);
  n.applyQuaternion(q);
}

// Roll the palm around the forearm without changing its reach.
function facePalm(palm,side,axis,target,weight=1) {
  const n=v(-side*Math.cos(.35),0,-Math.sin(.35)).applyQuaternion(palm);
  n.projectOnPlane(axis).normalize();
  const angle=Math.atan2(axis.dot(n.clone().cross(target)),n.dot(target));
  palm.premultiply(turn(axis,angle*weight));
}

function swingRedArm(l,{upper,lower},root,body,draw,rest,code,key) {
  const {side,arm,hand,end}=l;
  const point=code==="j05" && side>0?smoothstep(upper.z+lower.z,.45,1.58):0;
  const socket=v(),rim=v();
  for(let i=arm;i<arm+20;i++) socket.add(rim.fromArray(rest,3*i));
  socket.multiplyScalar(1/20);
  const armLength=196,capLength=74;
  const shoulder=code==="c02" ? v(side*131,1066,10) : v(side*139,1074,10);
  const elbow=shoulder.clone().addScaledVector(upper,armLength);
  const wrist=elbow.clone().addScaledVector(lower,194);
  const rotate=align(v(side,0,0),upper);
  const top=rotate.clone().multiply(turn(v(0,0,1),side*Math.PI/2));
  const fore=align(upper.clone(),lower.clone()).multiply(top);
  const roll=align(v(side*.145,-1,.15),v(0,-1,0));
  const palm=fore.clone().multiply(roll);
  if(code==="c09") facePalm(palm,side,lower,v(0,-1,0));
  if(code==="j01") facePalm(palm,side,lower,v(-side,0,-.48).applyQuaternion(body.clone().invert()),
    side<0?1:smoothstep(key,1,5)*(1-smoothstep(key,33,38)));
  if(code==="z18" && side>0) {
    facePalm(palm,side,lower,v(0,.29,-1));
    // Flex the wrist slightly so the curled fingers follow the torso.
    palm.premultiply(turn(vertical,-.1));
  }
  if(code==="z19") facePalm(palm,side,lower,v(0,0,1));
  // Use a continuous roll through the lift. Interpolating a signed
  // angle across +/-pi would turn the hand over halfway through.
  const rollBy=(angle,start,high,end,down)=>palm.premultiply(turn(lower,
    angle*smoothstep(key,start,high)*(1-smoothstep(key,end,down))));
  if(code==="j21") rollBy(side*2.84,2,6,30,34);
  if(code==="j08" && side>0) rollBy(-2.93,2,7,35,40);
  if(code==="c14") rollBy(side*.78,2,5,17,20);
  const angle=upper.angleTo(lower),reach=44*Math.tan(angle/2);
  const axisOfBend=upper.clone().cross(lower).normalize();
  const radial=upper.clone().cross(axisOfBend).multiplyScalar(44);
  const origin=elbow.clone().addScaledVector(upper,-reach).sub(radial);
  const rows=(hand-arm)/21,bend=rows-8;
  const radii=[32,32,31,30,31,32,30,29,25,22,21];
  const forearm=[0,20,42,72,109,148,179,194];
  const q=new Quaternion(),center=v();
  draw(arm,end,(p,n,i)=>{
    if(i>=hand) {
      if(point) pointFinger(p,n,point);
      p.applyQuaternion(palm).add(wrist);
      n.applyQuaternion(palm);
    } else if(i>=arm+21) {
      const row=Math.floor((i-arm)/21),h=(i-arm)%21;
      const a=(h%20-10)*Math.PI/10,w=Math.sin(a),d=Math.cos(a);
      const k=row-bend;
      if(row<6) {
        const t=row/6,round=Math.sin(t*Math.PI);
        center.lerpVectors(socket,shoulder,t*(2-t)).addScaledVector(upper,capLength*t*t);
        center.x+=side*(10-5*side*w)*round;
        q.identity().slerp(rotate,t);
        rim.fromArray(rest,3*(arm+h)).sub(socket);
        p.set(0,side*32*w,35*d).lerp(rim,1-t);
        // Preserve depth at mid-cap, tapering to zero correction at
        // both the chest seam and the first regular upper arm ring.
        p.y+=side*w*8*round;
        p.z+=d*(13-15*t)*round;
        center.y+=round*10;
        p.applyQuaternion(q).add(center);
      } else {
        const along=k<0 ? (armLength-capLength)*k/(bend-6) : forearm[k];
        if(Math.abs(along)<reach) {
          const t=.5+.5*along/reach;
          center.copy(radial).applyAxisAngle(axisOfBend,angle*t).add(origin);
          q.copy(top).slerp(fore,t);
        } else {
          center.copy(elbow).addScaledVector(k<0?upper:lower,along);
          q.copy(k<0?top:fore);
        }
        const width=radii[Math.max(0,k+3)];
        p.set(width*w,0,(width+3)*d).applyQuaternion(q).add(center);
        n.set(w,0,d).applyQuaternion(q);
      }
    }
    p.sub(waist).applyQuaternion(body).add(root);
    n.applyQuaternion(body);
  });
}

export function casualMotion(geometry,clip,code) {
  const {position,normal}=geometry.attributes;
  const rest=position.array.map(x=>x*mm),original=normal.array.slice();
  const red=geometry.userData.packedRole==="106",limbs=red?redSides:sides;
  const hem=limbs[0].leg-81;
  const story=red && !travelling(code);
  if(red) freeRedPose(rest,original);
  else fitGoggles(rest,code);
  if(red || code!=="c02") for(const l of limbs) prepareStride(l,rest);
  const shoulders=red ? redShoulderPatch(geometry.index.array,rest) : null;
  // Z12 and Z15 omit the trailing vertices but keep the 474 head layout.
  const size=red?(clip.tracks[clip.sourceGroup.track].stride-2)/4:0;
  const sampleHead=movingHead(clip,geometry,red?redHead[size===440?474:size]:null);
  const rotated=!story && (code==="c15" || code==="z18"),seated=code==="c09";
  const chin=!red && (code==="c08" || code==="j01");
  const hanging=["z18","z05","c05","c052"].includes(code);
  const edge=hanging?-124:-80,tips=[];
  for(let i=0;i<neck*3;i+=3) {
    if(rest[i+1]>=1240) continue;
    if(story) {
      tips.push([i,rest[i+1]<1163 || rest[i+2]<-45 || Math.abs(rest[i]-15)>85]);
      continue;
    }
    const nape=code==="z05" && rest[i+2]<-70;
    const weight=red?(code==="c02"?0:smoothstep(Math.abs(rest[i]-15),65,88)*smoothstep(rest[i+2],-88,-20)):
      nape?1:smoothstep(rest[i+2],edge,-28)*smoothstep(Math.abs(rest[i]),75,103);
    if(weight) tips.push([i,weight]);
  }
  const keys=clip.timeline.map((_,k)=>pose(clip,k,code,red));
  if(story && code.startsWith("z")) for(const key of keys) {
    key.limbs.forEach((track,index)=>{
      track.solved=code==="z18" || code==="z19"
        ? redCrossedLeg(limbs[index],track,code,rest)
        : redLeg(limbs[index],track,track,0,key.root,code,rest,null);
    });
  }
  const p=v(),n=v(),q=new Quaternion(),upper=v(),lower=v();
  const xyz=position.array,normals=normal.array;
  function draw(start,end,transform) {
    for(let i=start;i<end;i++) {
      p.fromArray(rest,3*i);
      n.fromArray(original,3*i);
      transform(p,n,i);
      p.multiplyScalar(1/mm).toArray(xyz,3*i);
      n.toArray(normals,3*i);
    }
  }
  return time=>{
    const i=keyAt(clip.timeline,time),j=Math.min(i+1,keys.length-1);
    const a=keys[i],b=keys[j],t=i===j?0:(time-clip.timeline[i])/(clip.timeline[j]-clip.timeline[i]);
    const root=v().lerpVectors(a.root,b.root,t),body=a.body.clone().slerp(b.body,t);
    const center=v().lerpVectors(a.center,b.center,t),head=a.head.clone().slerp(b.head,t);
    sampleHead(time,xyz,normals);
    // Carry the entire head and goggles by the same offset. Only the low
    // locks that would sweep through the shoulder caps need local clearance.
    const yaw=story && a.yaw.clone().slerp(b.yaw,t);
    const origin=story && v().lerpVectors(a.origin,b.origin,t).multiplyScalar(1/mm);
    if(story) {
      const inverse=yaw.clone().invert(),offset=v().lerpVectors(a.offset,b.offset,t).multiplyScalar(1/mm);
      for(let j=0;j<neck*3;j+=3) {
        p.fromArray(xyz,j).sub(origin).applyQuaternion(inverse).add(offset).toArray(xyz,j);
        n.fromArray(normals,j).applyQuaternion(inverse).toArray(normals,j);
      }
    } else if(seated || code==="z17" || rotated || chin) {
      const offset=v(0,seatLift(code),code==="z18"?85:0);
      if(chin) offset.set(0,16,0).applyQuaternion(body);
      center.add(offset);
      offset.multiplyScalar(1/mm);
      for(let j=0;j<neck*3;j+=3) {
        upright(p.fromArray(xyz,j),code).add(offset).toArray(xyz,j);
        if(rotated) upright(n.fromArray(normals,j),code).toArray(normals,j);
      }
    }
    const back=body.clone().invert();
    if(story) {
      let lift=0;
      for(const [index,hair] of tips) {
        if(hair) continue;
        p.fromArray(xyz,index).multiplyScalar(mm).sub(root).applyQuaternion(back);
        lift=Math.max(lift,310-p.y-.18*Math.abs(p.z));
      }
      if(lift) {
        const up=v(0,lift,0).applyQuaternion(body);
        center.add(up);
        up.multiplyScalar(1/mm);
        for(let j=0;j<neck*3;j+=3) p.fromArray(xyz,j).add(up).toArray(xyz,j);
      }
    }
    for(const [index,weight] of tips) {
      if(!weight) continue;
      p.fromArray(xyz,index).multiplyScalar(mm).sub(root).applyQuaternion(back);
      if(red) {
        // Slide the ends past the back of the shoulder. Retain their
        // relative lengths instead of flattening them onto one plane.
        if(story) {
          // Bend long locks back around the shoulder before lifting any
          // remaining low tips. A vertical clamp alone shortens the hair
          // when the head tips back in Z5041, Z5071 and Z5081.
          const rear=1-smoothstep(p.z,50,85);
          p.z-=rear*(1-smoothstep(p.y,222,332))*Math.max(0,.85*p.z+140);
          const distance=Math.max(Math.abs(p.x)-168,Math.abs(p.z)-58);
          p.y+=Math.max(0,321-p.y)*(1-smoothstep(distance,10,70));
        } else {
          const near=weight*smoothstep(315-p.y,0,62);
          p.z-=near*27;
          p.y+=weight*.62*Math.max(0,300-p.y);
        }
      } else p.y+=weight*Math.max(0,(hanging?330:292)-p.y);
      p.applyQuaternion(body).add(root).multiplyScalar(1/mm).toArray(xyz,index);
    }
    if(!red) draw(goggles,count,(p,n)=>{
      if(code==="c03") {
        const front=smoothstep(p.z,15,93);
        p.x*=1+front*(.045+.067*smoothstep(Math.abs(p.x),115,159));
        p.y+=front*9;
        p.z+=front*9;
      }
      p.sub(ears).applyQuaternion(head).add(center);
      n.applyQuaternion(head);
    });
    const base=a.base && v().lerpVectors(a.base,b.base,t);
    // Widen the step only as the feet pass. Sample both tracks at the
    // current tick so the clearance also holds between keyframes.
    let passing=0;
    if(red && code==="c02") {
      const depth=k=>lerp(a.limbs[k].ankle.z,b.limbs[k].ankle.z,t);
      passing=1-smoothstep(Math.abs(depth(0)-depth(1)),100,270);
    }
    // The feet stay planted while the chest and belt turn during dialogue.
    const stance=story && ["j01","j05","j08","j21"].includes(code) ?
      {key:keys[0],inverse:yaw.clone().invert(),origin:origin.clone().multiplyScalar(mm)} : null;
    const legs=limbs.map((l,k)=>story && !seated?redLegPose(l,a.limbs[k],b.limbs[k],t,root,code,rest,stance):
      legPose(l,a.limbs[k],b.limbs[k],t,root,code,rest,base,red,passing));
    if(!base && !seated && legs[0].stride) {
      // Lower the front edge when both knees clear it. In C03 the hips
      // already sit further back, so keep the hem stable through the run.
      const gap=Math.min(...legs.map(leg=>leg.hip.y-leg.knee.y));
      legs[0].relax=legs[1].relax=code==="c03" ? 1 : smoothstep(gap,205,280);
    }
    function torso(p,n,i) {
      if(base && p.y<944) {
        const alpha=smoothstep(p.y,seat.y,944);
        q.copy(pelvis).slerp(body,alpha);
        upper.set(0,p.y-waist.y,0).applyQuaternion(body).add(root);
        lower.set(0,p.y-seat.y,0).applyQuaternion(pelvis).add(base);
        p.y=0;
        p.applyQuaternion(q).add(lower.lerp(upper,alpha));
        n.applyQuaternion(q);
        return;
      }
      // The two rolled edges and clasp follow the waist in C09. The red
      // shoulder openings also shift the torso indices relative to blue.
      if(seated && red && i>=limbs[1].end && p.y<838) {
        const t=(838-p.y)/201,z=p.z;
        p.y=lerp(root.y,199+.72*z,t);
        p.z=root.z+lerp(z,21+.42*z,t)-(10+48*(1-smoothstep(z,-88,60)))*Math.sin(t*Math.PI);
        n.applyQuaternion(q.setFromAxisAngle(X,-1.05*t));
        return;
      }
      if(seated && i>=hem-7*81 && i<hem) {
        const h=(i-hem+8*81)%81,t=1+Math.floor((i-hem)/81)/8;
        const z=rest[3*(hem+h)+2],back=1-smoothstep(z,-88,60);
        p.y=lerp(root.y-16+104-seatLift(code),199+.72*z,t);
        p.z=root.z+lerp(rest[3*(hem-8*81+h)+2],21+.42*z,t)-(10+48*back)*Math.sin(t*Math.PI);
        n.applyQuaternion(q.setFromAxisAngle(X,-1.05*t));
        return;
      }
      if(p.y<810) return hipJoint(p,n,q,legs[p.x<0?0:1],root);
      const level=p.y;
      if(seated) p.y+=(104-seatLift(code))*(1-smoothstep(p.y,838,1080));
      // During the recoil, spread the turn all the way to the top ring.
      // Otherwise the side of the neck doubles back between keys 2 and 3.
      const follow=smoothstep(p.y,1134,code==="z05"?1218:1190);
      if(chin || (!red && code==="z05")) {
        const side=code==="z05"?-1:1;
        p.y-=smoothstep(side*p.z,-10,39)*smoothstep(p.y,1030,1140)*(1-follow)*39;
      }
      q.identity().slerp(body,!red && code==="z17"?1:smoothstep(level,827,red?1020:1045));
      if(story && follow>0) {
        // Carry the collar towards the head without folding its closely
        // spaced rings when the chin dips or turns sharply.
        upper.copy(p).sub(ears).applyQuaternion(body).add(center);
        p.sub(waist).applyQuaternion(q).add(root);
        p.addScaledVector(upper.sub(p).clampLength(0,49),follow);
        n.applyQuaternion(q);
        return;
      }
      upper.copy(p).sub(ears).applyQuaternion(head).add(center);
      p.sub(waist).applyQuaternion(q).add(root).lerp(upper,follow);
      n.applyQuaternion(q.slerp(head,follow));
    }
    draw(neck,hem,torso);
    if(red) draw(limbs[1].end,position.count,torso);
    limbs.forEach((l,k)=>{
      const from=a.limbs[k],to=b.limbs[k];
      const loop=code==="c02" || code==="c03";
      const prev=keys[i-1]??(loop?keys.at(-2):a);
      const next=keys[j+1]??(loop?keys[1]:b);
      if(!red && code==="z17") brace(l,root,body,draw,rest);
      else {
        const angles=story?blendReach(from.arm,to.arm,t,code):
          from.arm.map((x,h)=>easeAngle(prev.limbs[k].arm[h],x,to.arm[h],next.limbs[k].arm[h],t));
        if(red) {
          swingRedArm(l,story?angles:travelReach(l.side,angles,code),root,body,draw,rest,code,i+t);
          ringNormals(l.arm,l.hand,21,-1,xyz,normals);
        } else swingArm(l,angles,root,body,draw,code);
      }
      bendLeg(l,legs[k],root,draw);
      if(legs[k].stride) finishStride(l,xyz,normals,red);
      for(let h=0;h<=40;h++) {
        const src=3*(l.leg+h),dst=3*(hem+40+l.side*h);
        xyz.copyWithin(dst,src,src+3);
        normals.copyWithin(dst,src,src+3);
      }
    });
    shoulders?.(xyz,normals);
    if(story) for(let j=0;j<xyz.length;j+=3) {
      p.fromArray(xyz,j).applyQuaternion(yaw).add(origin).toArray(xyz,j);
      n.fromArray(normals,j).applyQuaternion(yaw).toArray(normals,j);
    }
    if(rotated) for(let j=0;j<xyz.length;j+=3) {
      upright(p.fromArray(xyz,j),code).toArray(xyz,j);
      upright(n.fromArray(normals,j),code).toArray(normals,j);
    }
    position.needsUpdate=normal.needsUpdate=true;
  };
}
