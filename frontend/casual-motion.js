// Private ROLE/105 outfit adapter. Coordinates below are millimetres, +Z forward.
// The unmodified GLB is built in this order by scripts/hd/casual/tailor.py.
// Ranges include all the seams, trim and accessories sewn to each piece.
import {Vector3, Quaternion, Matrix4, MathUtils} from "three";
import {hairMotion} from "./casual-hair.js";
import {keyAt} from "/motion.js";

const neck=2792, shirt=2957, skirt=11429, lining=13045;
const strap=22157, bag=24907, count=27198;
const limbs=[
  {side:-1,arm:13111,leg:14552,sock:14783,shoe:15190,end:17634,
    elbow:[227,228,229,230],wrist:[248,249,250,251],
    knee:[154,155,156,157,199],ankle:[179,180,181,182],heel:212,toe:210,shoulder:[142,144],upper:[171,172,173,174]},
  {side:1,arm:17634,leg:19075,sock:19306,shoe:19713,end:strap,
    elbow:[103,104,105,106],wrist:[130,131,132,133],
    knee:[19,20,21,22,70],ankle:[46,47,48,49],heel:87,toe:85,shoulder:[4,6],upper:[36,37,38,39]}
];
const mm=1.58/4;
const {clamp,smoothstep}=MathUtils;
const v=(x,y,z)=>new Vector3(x,y,z);
const X=v(1,0,0),Y=v(0,1,0),Z=v(0,0,1);
const turn=(axis,theta)=>new Quaternion().setFromAxisAngle(axis,theta);
const angle=(y,z)=>Math.atan2(z,-y);
const waist=v(0,854,0);
const lyingHeight=186;

// ROLE/105 has two surface layouts. C07 also drops unused trailing points.
const layouts=new Map();
for(const [size,actions] of [
  [475,"c01 c02 c03 c04 c09 c10 c12 c13 c15 j07 j09 j19 j20 z17"],
  [474,"c05 c052 c06 c08 j01 j02 j10 z05 z18"],
  [440,"c07"]
]) for(const name of actions.split(" ")) layouts.set(name,2+size*4);

export function supportsCasual(clip,code) {
  // Each frame starts with a 32-bit tick followed by the layout's XYZN records.
  return clip.tracks.length===1 && clip.tracks[0].stride===layouts.get(code) &&
    clip.tracks[0].ticks.every((t,i)=>t===clip.timeline[i]);
}

// Check on first download, even for idle. A different idle mesh must not
// reach the indexed garment transforms when the next action is selected.
export function checkCasualMesh(geometry) {
  if(geometry.attributes.position.count!==count || geometry.index.count!==46248*3)
    throw Error("常服动作网格不匹配");
}

export function landmarks(track,key) {
  // Original MV3 indices before UV splits. As in longkui-rig.js the
  // alternate exporter inserts a point at 93, before the mirrored limbs.
  const offset=key*track.stride+2;
  const extra=track.stride!==layouts.get("c01");
  return (...ids)=>{
    const p=v();
    for(const id of ids){
      const i=offset+(extra && id>=93 ? id+1 : id)*4;
      p.x+=track.values[i];
      p.y+=track.values[i+1];
      p.z+=track.values[i+2];
    }
    return p.multiplyScalar(mm/ids.length);
  };
}

export function headFrame(at) {
  const right=at(369).sub(at(292)).normalize();
  const up=at(264).sub(at(265)).cross(right).normalize();
  const forward=right.clone().cross(up);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right,up,forward));
}

// Work in the skirt's upright frame. C15 faces away, Z18 is lying on
// the back with the head towards +Z. Keep the MV3 origin for the viewer.
function fittingFrame(source,code) {
  const center=source(44,55);
  const reverse=code==="c15",lying=code==="z18";
  const origin=v(center.x,lying?lyingHeight:0,0);
  const convert=lying ? p=>p.set(-p.x,p.z,p.y) : reverse ? p=>p.set(-p.x,p.y,-p.z) : p=>p;
  return {
    at:(...ids)=>convert(source(...ids).sub(origin)),
    finish(xyz,normal) {
      const p=v();
      for(let i=0;i<xyz.length;i+=3) {
        convert(p.fromArray(xyz,i)).add(origin);
        // Keep the ground easing for soft parts, never squash the heels.
        if(lying && p.y<30 && !limbs.some(l=>i>=3*l.shoe && i<3*l.end))
          p.y=30*Math.exp((p.y-30)/30);
        p.toArray(xyz,i);
        if(lying || reverse) convert(p.fromArray(normal,i)).toArray(normal,i);
      }
    }
  };
}

// The contact changes from the toe box when kneeling to the back of the
// heel when supine. Settle the entire shoe, including its trim, as a unit.
function restingLeg(limb,rest,code,pivot) {
  const {side,shoe,end}=limb;
  const lying=code==="z18",hurt=code==="z17";
  const knee=v(),ankle=v();
  let foot;
  if(lying) {
    // In the upright fitting frame +Z points away from the floor.
    knee.set(side*75-34,485,-42);
    ankle.set(side*96+12,201+side*12,0);
    foot=turn(Y,side*.17).multiply(turn(X,.36+side*.05));
  } else {
    // Fold both calves back. Aim the insteps along the shins, leaving
    // the small natural toe-out already modelled into each sneaker.
    if(hurt) {
      knee.set(132+side*69,side<0?59:66,-174);
      ankle.set(175+side*77,0,-452+side*28);
    } else {
      knee.set(side*69,55,206);
      ankle.set(side*77,0,-111);
    }
    const yaw=Math.atan2(knee.x-ankle.x,knee.z-ankle.z);
    foot=turn(Y,yaw);
    if(hurt) foot.multiply(turn(Z,.24));
    foot.multiply(turn(X,hurt?2.26+side*.025:2.25));
  }
  const p=v();
  let low=Infinity;
  for(let i=shoe;i<end;i++){
    p.fromArray(rest,3*i).sub(pivot).applyQuaternion(foot);
    low=Math.min(low,lying?p.z:p.y);
  }
  if(lying) ankle.z=1-lyingHeight-low;
  else ankle.y=1-low;
  return {ankle,knee,foot,pivot,folded:!lying};
}

// Retain the MV3's lateral weight shift. The sneakers are wider than the
// boots, so allow room for the passing foot only while their paths overlap.
export function strideLeg(side,at,knee,ankle,run,red=false) {
  // Both forms map the same original knee and ankle rings in landmarks().
  const other=limbs[side<0?1:0],opposite=at(...other.ankle);
  const apart=Math.abs(ankle.z-opposite.z);
  // The more flexed leg takes most of the clearance. Keep the supporting
  // foot near its footprint rather than sliding both feet out symmetrically.
  const flex=knee.z-ankle.z-(at(...other.knee).z-opposite.z);
  const passing=(1-smoothstep(apart,110,390))*(1+.56*clamp(flex/100,-1,1));
  const spread=clamp(side*ankle.x-42,-16,run?115:52);
  ankle.x=side*(46+passing*(run?16:25)+spread*(run ? .36 : .24));
  // Blue's knee ring is 10 mm inboard of the ankle axis in the sewn mesh.
  const bend=clamp(side*knee.x-42,-15,48);
  knee.x=side*((red?49:59)+passing*6+bend*.32);
}

// Pose the sneaker as one rigid piece. The boot tips in the MV3 are longer,
// so recover the same ground clearance from the contact end of the sole.
function footPose(limb,at,root,rest,code) {
  const {side,shoe}=limb;
  const pivot=v(side*76,155,-10);
  if(code==="c09" || code==="z17" || code==="z18") return restingLeg(limb,rest,code,pivot);
  const heel=at(limb.heel),toe=at(limb.toe);
  const knee=at(...limb.knee),ankle=at(...limb.ankle);
  const pitch=clamp(Math.atan2(heel.y-toe.y,toe.z-heel.z),-.46,1.12);
  const foot=turn(X,pitch),p=v();
  let low=0;
  for(let i=shoe;i<shoe+7*41;i++)
    low=Math.min(low,p.fromArray(rest,3*i).sub(pivot).applyQuaternion(foot).y);
  const floor=Math.max(0,Math.min(heel.y,toe.y));
  if(code==="c02" || code==="c03") {
    strideLeg(side,at,knee,ankle,code==="c03");
  } else {
    ankle.x=side*(82+clamp((side*ankle.x-60)*.35,0,34));
    knee.x=side*(73+clamp((side*knee.x-50)*.4,-4,16));
  }
  // Ease a high back-kick down before the heel can hook the long skirt.
  const climb=code==="c05" || code==="c052";
  ankle.y=Math.max(-low,Math.min(floor-low,root.y-(climb?414:489)));
  ankle.z=root.z+(ankle.z-root.z)*(.88-.09*smoothstep(ankle.y-root.y,-609,-490));
  knee.z=root.z+(knee.z-root.z)*.76;
  knee.y=Math.max(ankle.y+99,Math.min(knee.y,root.y-253));
  if(climb) {
    // The original open-sided dress lets the raised knee reach the waist.
    // Keep the alternating rung contacts inside a shorter bent-knee arc.
    ankle.z*=.68;
    knee.y=Math.min(root.y-214,ankle.y+223);
    knee.z=ankle.z+53;
  }
  return {ankle,knee,foot,pivot};
}

function dressLeg(limb,pose,root,draw) {
  const {side,leg,sock,shoe,end}=limb;
  const {ankle,knee,foot,pivot}=pose;
  const shin=new Quaternion().setFromUnitVectors(Y,knee.clone().sub(ankle).normalize());
  const hip=v(side*64,root.y-42,root.z);
  const thigh=new Quaternion().setFromUnitVectors(Y,hip.clone().sub(knee).normalize());
  const center=v(),q=new Quaternion();
  draw(leg,shoe,(p,n,index)=>{
    const y=p.y;
    const t=smoothstep(y,135,209);
    const bend=smoothstep(y,320,530);
    q.copy(foot).slerp(shin,t).slerp(thigh,bend);
    center.copy(ankle).lerp(knee,clamp((y-155)/256,0,1));
    if(y>411) center.lerp(hip,.76);
    p.sub(pivot);
    if(y>411) p.multiplyScalar(.78);
    // Tuck the two hidden ankle rings inside the knit on a deep bend.
    if(pose.folded && index<sock && y<180) {
      p.x*=.79;
      p.z*=.79;
    }
    p.y=Math.min(0,p.y);
    p.applyQuaternion(q).add(center);
    n.applyQuaternion(q);
  });
  draw(shoe,end,(p,n)=>{
    p.sub(pivot).applyQuaternion(foot).add(ankle);
    n.applyQuaternion(foot);
  });
}

// Each horizontal ring envelopes the bent shins on both sides. Keep the
// front and back independent so one raised knee doesn't inflate the back.
function drape(rest,xyz,normal,root,feet,code) {
  const run=code==="c03",jump=code==="c04",seated=code==="c09",hurt=code==="z17";
  const climb=code==="c05" || code==="c052";
  const hem=Math.min(root.y-318,Math.max(root.y-(run?460:546), ...feet.map(f=>f.ankle.y+77),197));
  const lift=hem-(root.y-546);
  const edge=v(),across=v(),down=v(),a=v(),b=v();
  function limits(height,width) {
    let front=0,back=0;
    for(let j=0;j<2;j++) {
      const {leg,sock,shoe}=limbs[j];
      // Intersect the longitudinal edges of the animated calf with this ring.
      for(let i=leg;i<shoe;i++) {
        const stride=i<sock ? 33 : 37;
        if(i+stride>=(i<sock?sock:shoe)) continue;
        a.fromArray(xyz,i*3);
        b.fromArray(xyz,(i+stride)*3);
        // A knee can peak between two rings. Reserve space up to the
        // previous cross section instead of relying on edge crossings alone.
        const crossing=(a.y-height)*(b.y-height)<=0;
        const knee=i>=leg+33 && i<leg+66;
        if(!crossing && (a.y>height || height-a.y>(knee?58:10))) continue;
        const t=crossing?(height-a.y)/(b.y-a.y || 1):0;
        const x=(a.x+t*(b.x-a.x))/width;
        const depth=a.z+(b.z-a.z)*t-root.z-13;
        const side=Math.sqrt(Math.max(.16,1-x*x));
        front=Math.max(front,(depth+12)/side);
        back=Math.max(back,(-depth+12)/side);
      }
    }
    return [front,back];
  }
  const rows=19,cols=81,sections=[];
  for(let row=0;row<rows;row++) {
    const index=skirt+row*cols;
    const y=rest[index*3+1],fall=clamp(climb?(832-y)/524:(780-y)/472,0,1);
    const rise=lift*fall**1.24;
    const flare=1+smoothstep(fall,0,.52)*(run ? .105 : jump ? .09 : .04);
    const width=rest[(index+60)*3]*flare;
    const [front,back]=limits(root.y+y-854+rise,width);
    const radius=Math.abs(rest[(index+40)*3+2]-13);
    sections.push({index,fall,rise,radius,flare,front:front-radius,back:back-radius});
  }
  // Spread a local contact up the fabric, letting the lower rings hang
  // from it. A single lifted knee must not produce a spike at the hem.
  for(const {index,fall,rise,radius,flare} of sections) {
    // A little residual flare keeps the denim from snapping back to rest
    // at the crossing step. The leading knee lifts the hem on its own side.
    let extraFront=fall*(run?53:jump?12:33),extraBack=fall*(run?117:jump?25:36);
    for(const ring of sections) {
      const reach=ring.fall ? Math.min(1,fall/ring.fall)**(climb ? .78 : 1.17) : 0;
      extraFront=Math.max(extraFront,ring.front*reach);
      extraBack=Math.max(extraBack,ring.back*reach);
    }
    for(let i=index;i<index+cols;i++) {
      edge.fromArray(rest,3*i);
      const depth=(edge.z-13)/radius;
      if(seated || hurt) {
        // Spread the denim above the folded knees. A raised rear opening
        // lets the ankles leave the skirt without crossing its back panel.
        const t=clamp((824-edge.y)/516,0,1);
        const exit=smoothstep(-depth,0,hurt ? .57 : .39);
        const bottom=7+(hurt?135:160)*exit;
        const start=root.y-30;
        edge.y=t?start+(bottom-start)*t**2.3:root.y+edge.y-854;
        edge.x*=1+t*(hurt ? .16 : .26);
        edge.x+=hurt?126*t:0;
        edge.z+=root.z+t*(hurt ? -113+depth*119 : 101+depth*91);
        edge.toArray(xyz,3*i);
        continue;
      }
      edge.x*=flare;
      const stride=(feet[1].knee.z-feet[0].knee.z)/350;
      const ripple=edge.x*depth*stride*.12;
      const trail=run?Math.max(-depth,0)*38:0;
      edge.y+=root.y-854+rise+(trail+ripple)*fall*fall;
      edge.z+=root.z+depth*(depth>0?extraFront:extraBack);
      edge.toArray(xyz,3*i);
    }
  }
  // Follow the inside of the skirt with the hem lining.
  for(let c=0;c<=32;c++){
    const i=skirt+11*cols+Math.round(c*80/32);
    edge.fromArray(xyz,3*i);
    edge.x*=.995;
    edge.z=root.z+13+(edge.z-root.z-13)*.995;
    edge.toArray(xyz,3*(lining+c));
    const inner=3*(lining+33+c);
    edge.set(rest[inner],seated || hurt ? root.y-49 : edge.y-2,root.z+rest[inner+2]).toArray(xyz,inner);
  }
  // Recompute the normals along the warped cloth, across the UV seam too.
  for(let r=0;r<rows;r++) for(let c=0;c<cols;c++){
    const i=skirt+r*cols+c;
    across.fromArray(xyz,3*(c===80?i-79:i+1)).sub(a.fromArray(xyz,3*(c===0?i+79:i-1)));
    down.fromArray(xyz,3*(r===rows-1?i:i+cols)).sub(b.fromArray(xyz,3*(r===0?i:i-cols)));
    down.cross(across).normalize().toArray(normal,i*3);
  }
}

// Work in the moving shoulder frame so leaning forward is applied once.
export function torsoFrame(at,root) {
  const up=at(354,277).sub(root).normalize();
  const across=at(4,6).sub(at(142,144));
  return new Quaternion().setFromUnitVectors(Y,up).multiply(turn(Y,Math.atan2(-across.z,across.x)));
}

function strideAngles(limb,at,back,red,run) {
  const {side}=limb;
  if(!red && !run) {
    // C02 holds the long sleeves together. For the open cardigan, use
    // the opposite leg for timing and let the wrist follow the knee.
    const stride=part=>at(...limbs[0][part]).z-at(...limbs[1][part]).z;
    const step=side*(.7*stride("knee")+.3*stride("ankle"));
    const swing=step*.00088-.08;
    return [swing,.145+.105*Math.sin(swing*3),side<0 ? .064 : .028];
  }
  const elbow=at(...limb.elbow);
  const upper=elbow.clone().sub(at(...limb.shoulder)).applyQuaternion(back);
  const lower=at(...limb.wrist).sub(elbow).applyQuaternion(back);
  const swing=angle(upper.y,upper.z),curl=angle(lower.y,lower.z)-swing;
  if(!run) return [swing*.94-.03,.04+.66*curl,side<0 ? .02 : -.015];
  // The idle mesh already bends forward a little at the cuff. Blue
  // folds her arms on the upswing. Red reaches further, with softer elbows.
  const forward=smoothstep(swing,-.8,1.3);
  const bend=red ? .21+.65*curl+.15*forward : curl-.14;
  return [swing*.93-(red ? .12 : .015),bend,.12-.16*forward];
}

// Harmonic mean of neighboring slopes. Stop at an extremum.
export function easeAngle(before,x,y,after,t) {
  const d=y-x;
  const tangent=r=>d*r>0?2*d*r/(d+r):0;
  return x+d*t*t*(3-2*t)+t*(1-t)*((1-t)*tangent(x-before)-t*tangent(after-y));
}

// Short, evenly spaced loops, including the repeated contact at the end.
// Use the next stride across the seam and ease through each reversal.
export function strideArms(clip,code,parts,source,red) {
  if(code!=="c02" && code!=="c03") return;
  const last=clip.timeline.length-1,run=code==="c03";
  const origin=red?v(0,842,0):waist;
  const keys=clip.timeline.map((_,k)=>{
    const at=source(k),root=at(44,55).sub(v(0,0,22));
    const back=torsoFrame(at,root).invert();
    return parts.map(l=>strideAngles(l,at,back,red,run));
  });
  return (a,b,t,rest,normals,xyz,normal)=>{
    const root=v().lerpVectors(a.root,b.root,t);
    const body=new Quaternion().slerpQuaternions(a.body,b.body,t);
    const p=v(),n=v(),q=new Quaternion();
    parts.forEach(({side,arm,leg},index)=>{
      const at=k=>keys[k][index];
      const before=at(a.key?a.key-1:last-1),after=at(b.key===last?1:b.key+1);
      const [swing,bend,spread]=at(a.key).map((x,i)=>easeAngle(before[i],x,at(b.key)[i],after[i],t));
      const start=red?v(side*133,1076,10):v(side*130,1083,15);
      const elbow=red?v(side*170,923,5):v(side*171,919,7);
      const upper=turn(Z,side*spread).multiply(turn(X,-swing));
      const flex=turn(X,-bend);
      if(!red && !run) flex.multiply(turn(Z,-side*.099));
      if(!red && run) flex.premultiply(turn(Z,-side*.39*smoothstep(swing,.05,1.2)));
      for(let i=3*arm;i<3*leg;i+=3) {
        p.fromArray(rest,i);
        const y=p.y;
        if(!red && !run) {
          // Compress the inside of the knitted sleeve next to the coat
          // and the strap without pushing the whole forearm outwards.
          const inner=1-smoothstep(side*p.x,115,219);
          p.x+=side*inner*(side<0?41:29)*smoothstep(y,681,782)*(1-smoothstep(y,836,921));
        }
        q.identity().slerp(flex,1-smoothstep(y,red?840:855,red?1000:980));
        p.sub(elbow).applyQuaternion(q).add(elbow).sub(start).applyQuaternion(upper).add(start);
        if(!red && side<0) p.x-=smoothstep(910-y,0,152)*smoothstep(p.z,-90,88)*22;
        p.sub(origin).applyQuaternion(body).add(root).multiplyScalar(1/mm).toArray(xyz,i);
        n.fromArray(normals,i).applyQuaternion(q).applyQuaternion(upper).applyQuaternion(body).toArray(normal,i);
      }
    });
  };
}

function jumpSleeve(limb,at,root,body,air,draw) {
  const {side,arm,leg,upper,shoulder}=limb;
  const delta=at(...upper).sub(at(...shoulder));
  const crouch=smoothstep(854-root.y,0,275);
  const swing=angle(delta.y,delta.z)-.2+.28*air;
  const bend=.09+.44*crouch+.25*air;
  const spread=(side<0 ? .12 : .074)+.47*air+.55*clamp((side*delta.x-18)/70,0,1)+.16*crouch;
  const shoulderPivot=v(side*130,1083,15),elbow=v(side*171,919,7);
  const upperTurn=turn(Z,side*spread).multiply(turn(X,-swing));
  const elbowTurn=turn(X,-bend);
  const q=new Quaternion();
  draw(arm,leg,(p,n)=>{
    const y=p.y;
    q.identity().slerp(elbowTurn,1-smoothstep(y,855,980));
    p.sub(elbow).applyQuaternion(q).add(elbow);
    n.applyQuaternion(q);
    p.sub(shoulderPivot).applyQuaternion(upperTurn).add(shoulderPivot);
    n.applyQuaternion(upperTurn);
    // Leave room between the near sleeve and the bag's outer seam.
    if(side<0) p.x-=smoothstep(910-y,0,152)*smoothstep(p.z,-90,88)*22;
    p.sub(waist).applyQuaternion(body).add(root);
    n.applyQuaternion(body);
  });
}

export function fitElbow(shoulder,anchor,tip,code) {
  // Measure the elbow off the shoulder-to-cuff line in the torso's
  // sagittal plane. A forward bend has the same sign above the shoulder
  // or behind the back, including when the reach is horizontal.
  const dy=tip.y-shoulder.y,dz=tip.z-shoulder.z;
  const distance=Math.hypot(dy,dz);
  if(distance>1) {
    const ny=-dz/distance,nz=dy/distance;
    const flex=(anchor.y-shoulder.y)*ny+(anchor.z-shoulder.z)*nz;
    // Leave some flex at full extension. The sharp turn into the hit
    // pose needs extra room for the linear blend between MV3 keys.
    const margin=Math.max(16,distance*.04)+(code==="z05"?12:0);
    const correction=Math.max(0,margin-flex);
    anchor.y+=ny*correction;
    anchor.z+=nz*correction;
  }
}

// The original sleeves have no exposed fingers. Fit the shorter knitted
// cuffs to the elbow and wrist rings, leaving room beyond for the hands.
function gesture(limb,at,root,body,code,draw) {
  const {arm,leg,side}=limb;
  const local=body.clone().invert();
  const toLocal=p=>p.sub(root).applyQuaternion(local).add(waist);
  const shoulder=v(side*130,1083,15),joint=v(side*171,919,7),cuff=v(side*231,673,29);
  const elbow=toLocal(at(...limb.elbow));
  const wrist=toLocal(at(...limb.wrist));
  const reach=clamp((wrist.y-732)/230,0,1);
  const inside=side*wrist.x;
  // Lowered or clasped hands in the floor-length sleeves become relaxed
  // hands either side of the bag, unless the gesture reaches out or up.
  const open=(1-smoothstep(wrist.y,713,965))*(1-smoothstep(wrist.z,213,334));
  wrist.x=side*Math.max(inside,56+open*207);
  wrist.z-=open*Math.max(wrist.z-42,0);
  if(code==="c05" || code==="c052" || code==="c06") {
    wrist.z=Math.max(wrist.z,311);
    wrist.x=side*Math.max(side*wrist.x,156);
  } else if(code==="c09") {
    elbow.copy(toLocal(v(side*243,266,39)));
    wrist.copy(toLocal(v(side*151,204,160)));
  } else if(code==="z17") {
    // Brace against the floor. Keep both palms planted as the torso moves.
    elbow.copy(toLocal(v(side<0?-184:246,203,side<0?267:120)));
    wrist.copy(toLocal(v(side<0?-177:266,61,side<0?447:309)));
  } else if(code==="z18") {
    if(side<0) {
      elbow.set(-365,1048,-33);
      wrist.set(-513,1170,32);
    } else {
      elbow.set(284,921,-46);
      wrist.set(145,876,164);
    }
  } else if(code!=="z05") {
    // Lift bent arms clear of the front of the cardigan. Preserve widely
    // spread poses such as stretching and recoiling from a strike.
    const bend=reach*(1-smoothstep(side*wrist.x,173,303));
    wrist.z+=Math.max(0,245-wrist.z)*bend;
    elbow.z+=Math.max(0,105-elbow.z)*bend;
  }
  const raised=smoothstep(elbow.y,1020,1190);
  const relaxed=side<0 && code!=="z17" && code!=="c09";
  elbow.x=side*Math.max(side*elbow.x,(relaxed?248:221)+raised*114-40*smoothstep(elbow.z,100,233));
  const anchor=code==="c09"?elbow:elbow.clone().sub(shoulder).clampLength(170,246).add(shoulder);
  const dir=wrist.clone().sub(anchor);
  if(code!=="c09") dir.clampLength(166,256);
  const tip=dir.clone().add(anchor);
  const low=relaxed?1-smoothstep(tip.y,846,989):0;
  tip.x=side*Math.max(side*tip.x,84+191*low);

  // Route the casting wrist around the pouch before fitting the elbow.
  // Offsetting the sleeve afterwards bends the forearm a second time.
  if(code==="c07" && side<0) {
    const sweep=smoothstep(at(...limb.wrist).x,0,82);
    if(sweep) {
      const depth=tip.clone().sub(waist).applyQuaternion(body).z+root.z;
      const offset=v(-132*clamp(1.1-depth/420,0,1),0,177*clamp(1-depth/480,0,1));
      offset.applyQuaternion(local);
      tip.addScaledVector(offset,sweep);
      anchor.addScaledVector(offset,sweep*.52);
    }
  }

  fitElbow(shoulder,anchor,tip,code);
  const rotate=(a,b)=>new Quaternion().setFromUnitVectors(a.normalize(),b.normalize());
  const upper=rotate(joint.clone().sub(shoulder),anchor.clone().sub(shoulder));
  const lower=rotate(cuff.clone().sub(joint),tip.clone().sub(anchor));
  const q=new Quaternion(),from=v(),to=v();
  const ears=at(292,369);
  draw(arm,leg,(p,n)=>{
    const y=p.y;
    const top=y>joint.y;
    const part=top?(y-joint.y)/(shoulder.y-joint.y):(joint.y-y)/(joint.y-cuff.y);
    const t=clamp(part,0,1);
    from.copy(joint).lerp(top?shoulder:cuff,t);
    to.copy(anchor).lerp(top?shoulder:tip,t);
    q.copy(lower).slerp(upper,smoothstep(y,846,984));
    if(code==="c09") {
      q.multiply(turn(Y,-side*(1-smoothstep(y,700,925))));
      q.premultiply(turn(X,.18*(1-smoothstep(y,671,740))));
    }
    p.sub(from).applyQuaternion(q).add(to);
    n.applyQuaternion(q);
    p.sub(waist).applyQuaternion(body).add(root);
    n.applyQuaternion(body);
    if(code==="z17" && p.y<45) p.y=1+44*smoothstep(p.y,5,45);
    // During a stretch or a hit the head leans into the rising sleeve.
    // Round the inner edge of the knit away from the headband and hair.
    const dx=p.x-ears.x,dy=p.y-ears.y,dz=p.z-ears.z;
    const distance=Math.hypot(dx/230,dy/253,dz/216);
    // Leave space for the fringe in front of the recoiling left arm.
    const margin=code==="z05" && side>0?1.11:1;
    if(distance<margin) p.sub(ears).multiplyScalar(margin/Math.max(.1,distance)).add(ears);
  });
}

function poseKey(clip,key,rest,baseNormals,code,hair) {
  const source=landmarks(clip.tracks[0],key);
  const travel=code==="c02" || code==="c03" || code==="c04";
  const fitting=travel?null:fittingFrame(source,code);
  const at=fitting?.at ?? source;
  const run=code==="c03",jump=code==="c04";
  const root=at(44,55).sub(v(0,0,22));
  const air=jump?smoothstep(root.y,780,1220)*smoothstep(key,19,29):0;
  const body=torsoFrame(at,root);
  const head=headFrame(at).multiply(turn(X,.037)).multiply(turn(Y,.026));
  const ears=at(292,369),headPivot=v(0,1398,4);
  const xyz=new Float32Array(rest.length),normal=new Float32Array(rest.length);
  const p=v(),n=v(),q=new Quaternion();
  function draw(first,end,transform) {
    for(let i=first*3;i<end*3;i+=3){
      p.fromArray(rest,i);
      n.fromArray(baseNormals,i);
      transform(p,n,i/3);
      p.toArray(xyz,i);
      n.toArray(normal,i);
    }
  }
  const liftHair=["c08","c05","c052","c06","z05","j10","j19"].includes(code);
  draw(0,neck,(p,n)=>{
    // Below the chin only the loose tips remain. Above it, limit the
    // lift to side and rear locks, with equal weights across UV seams.
    let ends=run?0:smoothstep(1177-p.y,0,77);
    if(!travel) {
      const cheek=80+35*smoothstep(p.y,1193,1235);
      const locks=Math.max(smoothstep(Math.abs(p.x),cheek,cheek+20),smoothstep(-p.z,64,108));
      ends=Math.max(ends,locks*smoothstep(1250-p.y,0,143));
    }
    p.sub(headPivot).applyQuaternion(head).add(ears);
    p.y+=ends*(travel?(jump?23:5):liftHair?65:31);
    p.z-=ends*(travel?(jump?15:4):liftHair?42:20);
    n.applyQuaternion(head);
  });
  hair(at,xyz,normal,rest,root,body,head,run);
  const upper=v();
  function torso(p,n) {
    const weight=smoothstep(p.y,827,1045);
    q.identity().slerp(body,weight);
    p.sub(waist).applyQuaternion(q).add(root);
    n.applyQuaternion(q);
  }
  draw(neck,shirt,(p,n)=>{
    const t=smoothstep(p.y,1134,1190);
    upper.copy(p).sub(headPivot).applyQuaternion(head).add(ears);
    torso(p,n);
    p.lerp(upper,t);
  });
  draw(shirt,skirt,torso);
  const feet=limbs.map(l=>footPose(l,at,root,rest,code));
  limbs.forEach((limb,i)=>{
    dressLeg(limb,feet[i],root,draw);
    if(jump) jumpSleeve(limb,at,root,body,air,draw);
    else if(!travel) gesture(limb,at,root,body,code,draw);
  });
  drape(rest,xyz,normal,root,feet,code);
  // Waist button.
  draw(skirt+19*81,lining,torso);

  // The bag follows the waist. Keep it rigid, moving the ends of both
  // bindings with the pouch while the strap over the shoulder stays put.
  const gait=(feet[1].knee.z-feet[0].knee.z)/400;
  const pivot=v(-106,738,148);
  const shift=v(4+gait*8,air*14+Math.abs(gait)*6+smoothstep(854-root.y,45,270)*46,6);
  const bottom=root.y-194+shift.y;
  for(let row=7;row<16;row++){
    const i=(skirt+row*81+35)*3;
    const next=i+81*3;
    const t=clamp((xyz[i+1]-bottom)/(xyz[i+1]-xyz[next+1]),0,1);
    shift.z=Math.max(shift.z,xyz[i+2]+t*(xyz[next+2]-xyz[i+2])-root.z-112);
    if(t<1) break;
  }
  const bagTurn=turn(Z,-gait*.11).multiply(turn(Y,air*.12));
  if(code==="c05" || code==="c052" || code==="c06") {
    shift.set(-107,8,-120);
    bagTurn.copy(turn(Y,-1.37));
  } else if(code==="c09") {
    shift.set(99,148,78);
    bagTurn.copy(turn(X,-1.46));
  } else if(code==="z17") {
    shift.set(73,-1,58);
    bagTurn.copy(turn(Y,.32));
  }
  draw(strap,bag,(p,n)=>{
    const t=(1-smoothstep(p.y,779,940))*smoothstep(p.z,-30,128);
    upper.copy(p).sub(pivot).applyQuaternion(bagTurn).add(pivot).sub(waist).add(root).add(shift);
    // Round the back of the cardigan and clear its raised lace at the hip.
    p.x-=16*smoothstep(-p.x,64,142)*(1-smoothstep(p.z,25,121));
    p.z+=9*smoothstep(p.z,50,124)-9*smoothstep(-p.z,12,72);
    torso(p,n);
    p.lerp(upper,t);
    if(code==="c09") p.y=Math.max(p.y,root.y-12);
  });
  draw(bag,count,(p,n)=>{
    p.sub(pivot).applyQuaternion(bagTurn).add(pivot).sub(waist).add(root).add(shift);
    n.applyQuaternion(bagTurn);
  });
  fitting?.finish(xyz,normal);
  return {xyz,normal,root,body,key};
}

// Build only the two surrounding poses. The slider and animation clock
// share the same MV3 ticks, including the crouch, take-off and landing.
export function casualMotion(geometry,clip,code) {
  const stride=strideArms(clip,code,limbs,k=>landmarks(clip.tracks[0],k),false);
  return motionSampler(geometry,clip,code,poseKey,hairMotion(geometry,false),null,stride);
}

export function motionSampler(geometry,clip,code,buildKey,hair,prepare,interpolate) {
  const {position,normal}=geometry.attributes;
  const rest=position.array.map(x=>x*mm),baseNormals=normal.array.slice();
  const rig=prepare?.(rest,baseNormals);
  const ticks=clip.timeline;
  const keys=new Map();
  return time=>{
    const a=keyAt(ticks,time),b=Math.min(ticks.length-1,a+1);
    for(const id of keys.keys()) if(id!==a && id!==b) keys.delete(id);
    for(const id of [a,b]) if(!keys.has(id)) keys.set(id,buildKey(clip,id,rest,baseNormals,code,hair,rig));
    const from=keys.get(a),to=keys.get(b),t=a===b?0:(time-ticks[a])/(ticks[b]-ticks[a]);
    for(let i=0;i<rest.length;i++){
      position.array[i]=(from.xyz[i]+t*(to.xyz[i]-from.xyz[i]))/mm;
      normal.array[i]=from.normal[i]+t*(to.normal[i]-from.normal[i]);
    }
    // Joint-driven parts can also supply the exact key poses.
    interpolate?.(from,to,t,rest,baseNormals,position.array,normal.array);
    position.needsUpdate=normal.needsUpdate=true;
    return a+t;
  };
}
