// Viewer and field adapter for ROLE/105. C01 is embedded in the swim GLB.
// Solve the other poses in millimetres, +Z forward, on the original MV3 clock.
import {Vector3,Quaternion,MathUtils,Float32BufferAttribute} from "three";
import {keyAt} from "/motion.js";
import {landmarks,headFrame,torsoFrame,easeAngle,fitElbow} from "./casual-motion.js";
import {subdividedMesh} from "./hd-loop.js";
import {forehead,prepareLongkui} from "./hd-seams.js";

const mm=1.58/4,neck=2792,hem=4817,goggles=19630,count=25639;
const seatLift=code=>code==="z17"?20:code==="c09"?88:0;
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

export function checkCasualMesh(geometry) {
  if(geometry.userData.packedRole!=="105" || geometry.attributes.position.count!==count ||
     geometry.index.count!==47744*3) throw Error("泳装待机网格不匹配");
}

// All clips share the same head islands. Keep the UV splits, forehead
// correction and both Loop passes of the HD renderer, including loose hair.
function movingHead(clip,geometry) {
  const {indices,source,uv}=clip.sourceGroup;
  const part={index:{array:indices},attributes:{uv:new Float32BufferAttribute(uv,2)}};
  const weld=clip.weldMap(0);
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
  const map=new Int32Array(neck).fill(-1);
  let k=0;
  for(const [first,end] of spans) for(let i=first*48;i<end*48;i++) {
    const dst=geometry.index.array[k++],src=net.geometry.index.array[i];
    if(dst>=neck || src===undefined || (map[dst]!==-1 && map[dst]!==src))
      throw Error("泳装头部动作网格不匹配");
    map[dst]=src;
  }
  if(map.includes(-1)) throw Error("泳装头部动作不完整");
  const input=new Float32Array(source.length*3);
  return (t,xyz,normals)=>{
    clip.sample(0,t,input);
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
function armPose(l,at,back,walk) {
  const elbow=at(...l.elbow);
  const upper=elbow.clone().sub(at(...l.shoulder)).applyQuaternion(back);
  const lower=at(...l.wrist).sub(elbow).applyQuaternion(back);
  // A short upper arm otherwise loses half the depth change of C02's
  // clasped sleeves. Follow the source wrist as the shoulders turn.
  const other=sides[l.side<0?1:0];
  const lead=walk?(at(...l.wrist).z-at(...other.wrist).z)*.0015:0;
  const swing=angle(upper)+lead;
  const spread=p=>Math.atan2(l.side*p.x,Math.hypot(p.y,p.z));
  const raise=clamp(angle(lower),swing+.19,Math.min(1.91,swing+1.87));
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

function pose(clip,k,code) {
  const source=landmarks(clip.tracks[0],k);
  const at=(...ids)=>upright(source(...ids),code);
  const root=at(44,55).sub(v(0,0,22)),body=torsoFrame(at,root);
  const head=headFrame(at).multiply(neutral),center=at(292,369);
  root.y+=seatLift(code);
  const back=body.clone().invert();
  const limbs=sides.map(l=>{
    const arm=code==="z17" ? null :
      travelling(code) ? armPose(l,at,back,code==="c02") : gesture(l,at,root,back,code);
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
function legPose(l,a,b,t,root,code,rest,base) {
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
  knee.x=side*(60+clamp((side*knee.x-50)*.52,-3,26));
  ankle.x=side*(59+clamp((side*ankle.x-52)*.68,-3,90));
  const climb=code==="c05" || code==="c052";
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
  if(climb || code==="c06") knee.y=Math.min(knee.y,hip.y-107);
  if(climb) {
    ankle.y=Math.min(ankle.y,knee.y-136);
    knee.z=Math.min(knee.z,hip.z+303);
    ankle.z=Math.min(ankle.z,hip.z+347);
  }
  const sole=turn(X,pitch);
  const thigh=align(joint.clone().sub(top),knee.clone().sub(hip));
  const shin=align(joint.clone().sub(pivot),knee.clone().sub(ankle));
  const stretch=knee.clone().sub(hip).sub(joint.clone().sub(top).applyQuaternion(thigh));
  return {hip,knee,ankle,top,joint,pivot,thigh,shin,sole,stretch,stride:code!=="c02"};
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
  if(stride) {
    // Give the two thighs room to rotate in opposite directions while
    // keeping both copies of the centre seam on the same pelvic line.
    const seam=(1-smoothstep(Math.abs(p.x),0,80))*(1-smoothstep(p.y,644,776));
    p.y+=50*seam;
    p.z+=seam*(hip.z-root.z-.6*p.z);
  }
  const outside=smoothstep(Math.abs(p.x),7,112);
  const inside=1-smoothstep(p.y,521-32*smoothstep(-p.z,15,64),636);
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
    p.sub(base).applyQuaternion(q).add(offset);
    n.applyQuaternion(q);
  });
}

// Join the posed opening to the thigh along each column. Relax the
// contour using local edge lengths so unevenly spaced rings don't slide
// along the leg. The opening and the ankle are fixed throughout.
function finishStride(l,xyz,normals) {
  const step=ring*3,prev=v(),curr=v(),next=v();
  for(let h=0;h<ring;h++) {
    const start=(l.leg+h)*3;
    prev.fromArray(xyz,start);
    next.fromArray(xyz,start+thighRow*step);
    for(let r=1;r<thighRow;r++)
      curr.lerpVectors(prev,next,r/thighRow).toArray(xyz,start+r*step);
    for(let j=start+step;j<3*(l.foot-ring);j+=step) {
      curr.fromArray(xyz,j);
      next.fromArray(xyz,j+step);
      const a=prev.distanceTo(curr),b=next.distanceTo(curr);
      next.lerp(prev,b/(a+b)).lerp(curr,.4).toArray(xyz,j);
      prev.copy(curr);
    }
  }
  // Derive normals from the new surface, including across the UV split.
  for(let i=l.leg+ring;i<l.foot-ring;i+=ring) {
    const start=i*3;
    for(let h=0;h<ring-1;h++) {
      const j=start+h*3,left=h===0?ring-2:h-1;
      prev.fromArray(xyz,j+step).sub(curr.fromArray(xyz,j-step));
      next.fromArray(xyz,j+3).sub(curr.fromArray(xyz,start+left*3));
      next.cross(prev).normalize().multiplyScalar(-l.side).toArray(normals,j);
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

export function casualMotion(geometry,clip,code) {
  const {position,normal}=geometry.attributes;
  const rest=position.array.map(x=>x*mm),original=normal.array.slice();
  if(code!=="c02") for(const l of sides) prepareStride(l,rest);
  fitGoggles(rest,code);
  const sampleHead=movingHead(clip,geometry);
  const rotated=code==="c15" || code==="z18",seated=code==="c09";
  const chin=code==="c08" || code==="j01";
  const hanging=["z18","z05","c05","c052"].includes(code);
  const edge=hanging?-124:-80,tips=[];
  for(let i=0;i<neck*3;i+=3) {
    if(rest[i+1]>=1240) continue;
    const nape=code==="z05" && rest[i+2]<-70;
    const weight=nape?1:smoothstep(rest[i+2],edge,-28)*smoothstep(Math.abs(rest[i]),75,103);
    if(weight) tips.push([i,weight]);
  }
  const keys=clip.timeline.map((_,k)=>pose(clip,k,code));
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
    if(seated || code==="z17" || rotated || chin) {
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
    for(const [index,weight] of tips) {
      p.fromArray(xyz,index).multiplyScalar(mm).sub(root).applyQuaternion(back);
      p.y+=weight*Math.max(0,(hanging?330:292)-p.y);
      p.applyQuaternion(body).add(root).multiplyScalar(1/mm).toArray(xyz,index);
    }
    draw(goggles,count,(p,n)=>{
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
    const legs=sides.map((l,k)=>legPose(l,a.limbs[k],b.limbs[k],t,root,code,rest,base));
    draw(neck,hem,(p,n,i)=>{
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
      if(seated && i>=neck+18*81) {
        const h=(i-neck)%81,t=(Math.floor((i-neck)/81)-17)/8;
        const z=rest[3*(hem+h)+2],back=1-smoothstep(z,-88,60);
        p.y=lerp(root.y-16+104-seatLift(code),199+.72*z,t);
        p.z=root.z+lerp(rest[3*(neck+17*81+h)+2],21+.42*z,t)-(10+48*back)*Math.sin(t*Math.PI);
        n.applyQuaternion(q.setFromAxisAngle(X,-1.05*t));
        return;
      }
      if(p.y<810) return hipJoint(p,n,q,legs[p.x<0?0:1],root);
      const level=p.y;
      if(seated) p.y+=(104-seatLift(code))*(1-smoothstep(p.y,838,1080));
      // During the recoil, spread the turn all the way to the top ring.
      // Otherwise the side of the neck doubles back between keys 2 and 3.
      const follow=smoothstep(p.y,1134,code==="z05"?1218:1190);
      if(chin || code==="z05") {
        const side=code==="z05"?-1:1;
        p.y-=smoothstep(side*p.z,-10,39)*smoothstep(p.y,1030,1140)*(1-follow)*39;
      }
      q.identity().slerp(body,code==="z17"?1:smoothstep(level,827,1045));
      upper.copy(p).sub(ears).applyQuaternion(head).add(center);
      p.sub(waist).applyQuaternion(q).add(root).lerp(upper,follow);
      n.applyQuaternion(q.slerp(head,follow));
    });
    sides.forEach((l,k)=>{
      const from=a.limbs[k],to=b.limbs[k];
      const loop=code==="c02" || code==="c03";
      const prev=keys[i-1]??(loop?keys.at(-2):a);
      const next=keys[j+1]??(loop?keys[1]:b);
      if(code==="z17") brace(l,root,body,draw,rest);
      else swingArm(l,from.arm.map((x,h)=>easeAngle(prev.limbs[k].arm[h],x,to.arm[h],next.limbs[k].arm[h],t)),root,body,draw,code);
      bendLeg(l,legs[k],root,draw);
      if(legs[k].stride) finishStride(l,xyz,normals);
      for(let h=0;h<=40;h++) {
        const src=3*(l.leg+h),dst=3*(hem+40+l.side*h);
        xyz.copyWithin(dst,src,src+3);
        normals.copyWithin(dst,src,src+3);
      }
    });
    if(rotated) for(let j=0;j<xyz.length;j+=3) {
      upright(p.fromArray(xyz,j),code).toArray(xyz,j);
      upright(n.fromArray(normals,j),code).toArray(normals,j);
    }
    position.needsUpdate=normal.needsUpdate=true;
  };
}
