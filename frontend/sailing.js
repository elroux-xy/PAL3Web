import {Vector2,Vector3,Frustum,Box3,Matrix4,MathUtils} from "three";
import {ground,sceneryCell,TILE} from "./navigation.js";
import {bodyBox} from "./maze-traversal.js";

// PAL3 tests the boat's centre tile against the closed chest's projected
// footprint. SCN trigger rectangles are empty on these five maps.
export function riverChests(world) {
  const l=world.layers[0],owners=new Map();
  function span(a,b) {
    const mid=(a+b)/2;
    return Math.abs(a-b)<4?[Math.trunc(mid-2.5),Math.trunc(mid+2.5)]:[Math.min(a,b),Math.max(a,b)];
  }
  for (const t of world.mechanisms?.objects??[]) {
    if (t.kind!==41 || !t.active || !t.times || t.level!==0) continue;
    const obj=world.scene.children.find(o=>o.userData.objectId===t.id);
    if (!obj) continue;
    const box=bodyBox(obj);
    if (box.isEmpty()) continue;
    box.expandByVector(new Vector3(.75*TILE,0,.75*TILE));
    const corners=[[0,0],[0,1],[1,1],[1,0]].map(([i,j])=>{
      const p=obj.localToWorld(new Vector3(i?box.max.x:box.min.x,box.min.y,j?box.max.z:box.min.z));
      return [Math.trunc((p.x-l.x)/TILE),Math.trunc((p.z-l.z)/TILE)];
    });
    const xs=corners.map(c=>c[0]),[left,right]=span(Math.min(...xs),Math.max(...xs));
    for (let x=Math.max(0,left);x<Math.min(right,l.w);x++) {
      let hits=[];
      for (let i=0;i<4;i++) {
        const [a,b]=corners[i],[c,d]=corners[(i+1)%4];
        if (a===c && x===a) {hits=[b,d];break;}
        if (x>Math.min(a,c) && x<=Math.max(a,c)) hits.push(Math.round(b+(d-b)*(x-a)/(c-a)));
      }
      if (hits.length!==2) continue;
      const [top,bottom]=span(...hits);
      for (let z=Math.max(0,top);z<Math.min(bottom,l.h);z++) owners.set(z*l.w+x,t);
    }
  }
  return owners;
}

// Each section starts faster than any of the four manual gears.
const originalSpeed=2.26;
export const boatGears=[
  {label:"低速",speed:.28},{label:"中速",speed:.68},
  {label:"高速",speed:1.26},{label:"全速",speed:1.6}
];
const approach=(v,target,step)=>v+MathUtils.clamp(target-v,-step,step);

// GameBox coordinates and one 60 Hz tick. Our X axis is reversed relative
// to Unity, so a positive helm input moves to smaller world X.
export function riverMotion(layer,width,length,hp,random=Math.random) {
  const floor=atob(layer.floor),distance=atob(layer.distance);
  const clear=(x,z)=>distance.charCodeAt(sceneryCell(layer,x,z))>1;
  const p=new Vector3(80,ground(layer,80,528)+58,528);
  const state={p,hp,gear:null,speed:originalSpeed,side:0,impact:0,bank:0,pitch:0};
  let vertical=0,last=0,held=0;
  function bank(x,z,preferred=0) {
    const a=x-width/2,b=x+width/2,front=z+length/2,rear=z-length/2;
    if (!clear(a,front)) return preferred<0 && !clear(b,front)?-1:1;
    if (!clear(b,front)) return -1;
    if (!clear(a,rear)) return 1;
    if (!clear(b,rear)) return -1;
    if (!clear(a,z)) return 1;
    if (!clear(b,z)) return -1;
    return clear(x,z)?0:1;
  }
  function observe(turn) {
    if (Math.sign(turn)!==last) {last=Math.sign(turn);held=0;}
  }
  function tick(turn) {
    observe(turn);
    if (state.impact) state.impact--;
    const speed=state.speed=approach(state.speed,boatGears[state.gear]?.speed??originalSpeed,.018);
    const change=Math.min(speed/10,.058*1.96*(turn && held++<6?.7:1));
    state.side=MathUtils.clamp(state.side-turn*change,-speed,speed);
    const x=p.x+state.side,z=p.z+speed;
    let away=bank(x,z,state.bank || Math.sign(-turn || state.side));
    if (away) {
      if (!state.bank) {
        state.hp=Math.max(0,state.hp-83-Math.floor(random()*34));
        if (!state.impact) state.impact=60;
      }
      if (!bank(p.x+away*1.58,p.z)) p.x+=away*1.58;
      else if (!bank(p.x-away*1.58,p.z)) {away=-away;p.x+=away*1.58;}
      state.bank=away;
      if (!state.hp) return "sunk";
    } else {
      if (state.bank && !bank(x-3.16,z-3.16) && !bank(x+3.16,z-3.16) &&
          !bank(x-3.16,z+3.16) && !bank(x+3.16,z+3.16)) state.bank=0;
      const delta=ground(layer,x,z)+58-p.y;
      vertical=approach(vertical,delta-MathUtils.clamp(delta,-3.2,3.2),.026);
      const rise=MathUtils.clamp(vertical,-speed,speed);
      state.pitch=MathUtils.clamp(Math.atan(rise),-Math.PI/5,Math.PI/5);
      p.set(x,p.y+rise,z);
    }
    const end=floor.charCodeAt(sceneryCell(layer,p.x,p.z));
    if (end===3) return "transfer";
    if (end===5) return "dock";
  }
  return Object.assign(state,{tick,observe});
}

export function sailingPilot(world,hp,collect) {
  const {hull,layers:[layer],waterFX:{bow,travel}}=world;
  const box=bodyBox(hull),size=box.getSize(new Vector3());
  const motion=riverMotion(layer,size.x,size.z,hp),{p}=motion;
  const tiles=collect && riverChests(world);
  const heading=new Vector2(0,1),trail=heading.clone();
  const frustum=new Frustum(),projection=new Matrix4(),bounds=new Box3(),radii=new Map();
  let accumulator=0,displayHP=hp,remaining=0;
  // Damage takes effect immediately. Animate only the visible fill, starting
  // at its current length even if another impact interrupts the previous one.
  function updateBar() {
    if (!remaining) return;
    displayHP+=(motion.hp-displayHP)/remaining;
    remaining--;
  }
  hull.visible=true;
  travel.set(0,0,0,1);
  bow.set(p.x,p.z+size.z/2,0,1);
  function view(camera) {
    hull.position.copy(p);
    heading.set(motion.side,motion.speed).normalize();
    hull.rotation.set(motion.pitch,Math.PI+Math.atan2(motion.side,motion.speed),0,"YXZ");
    camera.position.set(p.x-heading.x*260,p.y+168,p.z-heading.y*260);
    if (motion.impact) {
      const i=60-motion.impact,z=i%5,x=i<5?z:(i-1)%4,d=i*2%7;
      const recoil=d===6?0:d;
      camera.position.x+=1.6*((x===4?0:x)-heading.x*recoil);
      camera.position.y+=1.6*(i%4);
      camera.position.z+=1.6*((z===4?0:z)-heading.y*recoil);
    }
    camera.lookAt(p);
  }
  function contact(camera) {
    for (const n of world.people.children) {
      if (!n.visible || !n.userData.hostile) continue;
      const gap=Math.abs(Math.hypot(n.position.x-p.x,n.position.z-p.z)-size.z/2);
      if (gap>100) continue;
      if (!radii.has(n)) {
        // Use the initial local model, excluding shadows and marker planes.
        const box=bodyBox(n).getSize(new Vector3());
        radii.set(n,.4*Math.hypot(box.x,box.z));
      }
      if (gap>=radii.get(n)) continue;
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
      if (frustum.intersectsBox(bounds.setFromObject(n))) return n;
    }
  }
  function step(dt,input,camera,detect) {
    accumulator+=dt;
    motion.observe(input);
    while (accumulator>=1/60) {
      accumulator-=1/60;
      if (!motion.hp) {
        if (!remaining) return "sunk";
        updateBar();
        // Show the empty bar for a frame even when catching up several ticks.
        if (!remaining) return;
        continue;
      }
      const x=p.x,z=p.z,previous=motion.hp;
      const event=motion.tick(input);
      if (motion.hp!==previous) remaining=18;
      updateBar();
      view(camera);
      const distance=p.z>z?Math.hypot(p.x-x,p.z-z):0;
      trail.lerp(heading,distance/(48+distance)).normalize();
      bow.set(p.x+heading.x*size.z/2,p.z+heading.y*size.z/2,heading.x,heading.y);
      travel.x+=(Math.min(1,distance*.6)-travel.x)/15;
      travel.y+=distance;
      travel.z=heading.cross(trail);
      if (event==="sunk") continue;
      if (event) return event;
      const chest=tiles?.get(sceneryCell(layer,p.x,p.z));
      if (chest?.active) collect(chest);
      const enemy=detect && contact(camera);
      if (enemy) return enemy;
    }
  }
  return {motion,step,view,box,get displayHP(){return displayHP;}};
}

// Preview uses the same boat but stays on one map and never starts combat.
export function sailingPreview(world,collect) {
  const {hull,layers:[layer]}=world;
  if (!hull || !layer || ground(layer,80,528)==null) return;
  let pilot;
  function start() {
    pilot=sailingPilot(world,1000,collect);
    hull.position.copy(pilot.motion.p);
  }
  function stop() {
    pilot=null;
    hull.visible=false;
    world.waterFX.travel.set(0,0,0,1);
  }
  function step(dt,right,camera) {
    if (pilot.step(Math.min(dt,.1),right,camera,false)) start();
    pilot.view(camera);
  }
  return {start,stop,step,get pilot(){return pilot;}};
}
