import * as THREE from "three";
import {loadWorld} from "./scene-render.js";
import {tilePoint} from "./exploration.js";
import {terrain,travel,TILE} from "./navigation.js";
import {fieldVector,runSpeed,wheelTurn} from "./field-input.js";
import {route} from "./story-actors.js";
import {contactShadow} from "./contact-shadow.js";

const rad=THREE.MathUtils.degToRad;
export async function caveRound({api,data,actor,camera,signal,story}) {
  const world=await loadWorld(api,data.room,()=>!signal.aborted,()=>{});
  if (!world) return;
  const layer=world.layers[0],team={},center=new THREE.Vector3();
  for (const [id,role] of Object.entries(data.roles)) {
    const a=team[id]=actor(role);
    a.root.name=role;
    world.scene.add(a.root);
    contactShadow(a.root);
  }
  const player=team[-1],p=player.root.position;
  function position(list) {
    for (const [id,x,z] of list) {
      const a=team[id],q=a.root.position;
      q.copy(tilePoint(layer,[x,z]));
      q.y=terrain(layer,q.x,q.z)??0;
      a.root.rotation.y=0;a.play("c01");
    }
  }
  position(data.start);
  player.root.rotation.y=Math.PI;
  let elapsed=0,ending,age=0,posed=false,acted=false,held=false,path=[];
  let yaw=180;
  const wheel=wheelTurn(step=>{yaw+=step;});
  const offset=(yaw,pitch,length)=>new THREE.Vector3().setFromSphericalCoords(length,rad(90+pitch),rad(-yaw));
  function view() {
    if (!posed) {
      center.copy(p);center.y+=30;
      camera.position.copy(center).add(offset(yaw,-37,858));
    } else {
      const [yaw,pitch,length,x,y,z]=ending.camera;
      center.set(x,y,z).sub(offset(yaw,pitch,length));
      const t=THREE.MathUtils.smoothstep(age-4,0,ending.pan[2]);
      camera.position.copy(center).add(offset(yaw,THREE.MathUtils.lerp(pitch,ending.pan[1],t),length));
    }
    camera.lookAt(center);camera.updateMatrixWorld();
  }
  view();
  const ray=new THREE.Raycaster(),target=new THREE.Vector3();
  function steer(e,canvas) {
    const rect=canvas.getBoundingClientRect();
    ray.setFromCamera({x:2*(e.clientX-rect.left)/rect.width-1,y:1-2*(e.clientY-rect.top)/rect.height},camera);
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-p.y),target)) return;
    const x=Math.floor((target.x-layer.x)/TILE),z=Math.floor((target.z-layer.z)/TILE);
    path=route(layer,p,x,z);
  }
  function move(a,dx,dz,length) {
    const q=a.root.position,len=Math.hypot(dx,dz);
    const amount=len && travel(layer,q,dx/len*length,dz/len*length);
    if (amount) a.root.rotation.y=Math.atan2(dx,dz);
    const clip=amount?"c03":"c01";
    if (a.action!==clip) a.play(clip);
    return amount;
  }
  function escape(a,dt) {
    const q=a.root.position,d=q.distanceTo(p);
    a.running=d<(a.running?144*1.4:144);
    if (!a.running) return move(a,0,0,0);
    // Probe twelve escape directions. Score reachable ground, not the far side of a wall.
    const away=Math.atan2(q.x-p.x,q.z-p.z);
    let best=-Infinity,dx=0,dz=0;
    for (let i=0;i<12;i++) {
      const angle=away+i*Math.PI/6,x=Math.sin(angle),z=Math.cos(angle);
      const end=q.clone();
      travel(layer,end,x*144,z*144);
      const score=end.distanceTo(p)+12*Math.cos(angle-a.root.rotation.y);
      if (score>best) {best=score;dx=x;dz=z;}
    }
    move(a,dx,dz,174*dt);
  }
  function advance(dt,keys) {
    elapsed+=dt;
    if (elapsed>=60) {ending=data.endings.lose;return;}
    const down=(a,b)=>Number(keys.has(a)||keys.has(b));
    const right=down("KeyD","ArrowRight")-down("KeyA","ArrowLeft");
    const forward=down("KeyW","ArrowUp")-down("KeyS","ArrowDown");
    const [dx,dz]=fieldVector(yaw,right,forward);
    if (dx || dz) path=[];
    const next=path[0];
    if (next) {
      const d=Math.hypot(next.x-p.x,next.z-p.z);
      if (d<2 || !move(player,next.x-p.x,next.z-p.z,Math.min(d,runSpeed*dt))) path.shift();
    } else move(player,dx,dz,runSpeed*dt);
    for (const a of [team[1],team[2]]) {
      if (a.root.position.distanceTo(p)<24) {ending=data.endings.win;break;}
      escape(a,dt);
    }
  }
  function bind({label,play,finish}) {
    const timer=label("",724,0,72,30,"caveTime roundClock");
    let messageShown=false;
    const fade=label("",0,0,800,600,"roundFade");
    return (dt,keys)=>{
      if (ending) elapsed+=dt;
      else wheel.tick(dt);
      for (let left=dt;left>0 && !ending;left-=1/60) advance(Math.min(left,1/60),keys);
      timer.textContent=String(Math.floor(Math.max(0,60-elapsed))).padStart(3,"0");
      if (ending) {
        // Story SCE 1002/1003 own the poses, sound, message and field return.
        if (story) return finish({won:ending===data.endings.win});
        age+=dt;
        fade.style.opacity=Math.max(0,1-Math.abs(age-2)/2);
        if (!posed && age>=2) {posed=true;position(ending.positions);}
        if (!acted && age>=4) {
          acted=true;
          for (const [id,clip] of Object.entries(ending.clips)) team[id].play(clip,1);
        }
        if (age>=4+ending.pan[2]) {
          if (!messageShown) {
            messageShown=true;play(ending.sound);
            label(ending.message,300,54,200,44,"caveResult");
          }
          if (age>=4+ending.pan[2]+ending.hold) finish();
        }
      }
      for (const a of Object.values(team)) a.sample(dt);
      view();
    };
  }
  return {scene:world.scene,dispose:world.dispose,bind,
    wheel(e,canvas){if (!ending) wheel.push(e,canvas.clientHeight);},
    press(e,canvas){if (e.button===0) {held=true;steer(e,canvas);}},
    move(e,canvas){if (held) steer(e,canvas);},release(){held=false;}};
}
