import {gameTime} from "./activity.js";
import {renderScale} from "./render-scale.js";
import {assetURL} from "./resources.js";
import {cameraPose} from "./combat-director.js";
import {hdModels} from "./model-quality.js";
import {actorShadows} from "./hd-light.js";
import * as THREE from "three";
import {allyRoll,lineupAlpha} from "./combat-rules.js";

const tint=[0,0x399aad,0xde7531,0x52b66b,0xde75bd,0xd6ae5a];

// The two entry lists are linear shots, holds, and instantaneous cuts.
// Skip zero-length shots at a boundary, including the final CTrail switch.
export function cameraFrame(shots,ms) {
  for (const shot of shots) {
    if (ms<shot.ms) {
      const pose=shot.start.map((v,i)=>v+(shot.end[i]-v)*ms/shot.ms);
      return {pose,trail:shot.trail};
    }
    ms-=shot.ms;
  }
  return {pose:shots.at(-1).end,trail:false};
}

function aim(camera,[x,y,z,yaw,pitch,roll]) {
  const sy=Math.sin(yaw),cy=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
  const sr=Math.sin(roll),cr=Math.cos(roll);
  camera.position.set(x,y,z);
  camera.up.set(-cy*sr-sy*sp*cr,cp*cr,-sy*sr+sp*cr*cy);
  camera.lookAt(x+sy*cp,y+sp,z-cy*cp);
  camera.updateMatrixWorld();
}

// Capture the visible 256 x 192 portion of the original 256 x 256 trail
// surface. Keep the HUD outside this pass. Composite in display space.
function createTrail() {
  const history=Array.from({length:8},()=>{
    const frame=new THREE.FramebufferTexture(256,192);
    frame.minFilter=frame.magFilter=THREE.LinearFilter;
    return frame;
  });
  const weights=history.map((_,i)=>{
    const alpha=158-(7-i)*8;
    return alpha*Math.floor(alpha/2)/(255*255);
  });
  const pass=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  const maps=history.slice();
  const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({
    depthWrite:false,depthTest:false,
    uniforms:{frames:{value:maps},weights:{value:weights}},
    vertexShader:`varying vec2 vUv;
      void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`uniform sampler2D frames[8];
      uniform float weights[8];
      varying vec2 vUv;
      void main(){
        vec3 color=vec3(0.);
        ${weights.map((_,i)=>"color+=texture2D(frames["+i+"],vUv).rgb*weights["+i+"];").join("\n")}
        gl_FragColor=vec4(color,1.);
      }`
  }));
  quad.frustumCulled=false;
  pass.add(quad);
  let head=0,last=0;
  function composite(renderer,ms) {
    // At most one new history slot per rendered update. A slow frame must
    // not overwrite every slot that would have fallen within the interval.
    if (ms-last>=20) {
      head=(head+1)%8;
      last+=20;
    }
    renderer.copyFramebufferToTexture(history[head]);
    for (let i=0;i<8;i++) maps[i]=history[(head+1+i)%8];
    renderer.render(pass,camera);
  }
  function dispose() {
    for (const frame of history) frame.dispose();
    quad.geometry.dispose();
    quad.material.dispose();
  }
  return {composite,dispose};
}

function tile(config,angle,map,center=false,color=0xffffff) {
  const width=config.radius*(center?1:2);
  // GameBox maps (-radius,-radius) to UV (0,0). Rotate the geometry first,
  // then turn the complete tile about its world-space vertical axis.
  const geometry=new THREE.PlaneGeometry(width,width).rotateX(Math.PI/2);
  const material=new THREE.ShaderMaterial({
    side:THREE.DoubleSide,transparent:true,depthWrite:false,
    blending:THREE.AdditiveBlending,
    uniforms:{art:{value:map},tint:{value:new THREE.Color().setHex(color,THREE.LinearSRGBColorSpace)},alpha:{value:0}},
    vertexShader:`varying vec2 vUv;
      void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform sampler2D art;
      uniform vec3 tint;
      uniform float alpha;
      varying vec2 vUv;
      void main(){gl_FragColor=texture2D(art,vUv)*vec4(tint,alpha);}`
  });
  const mesh=new THREE.Mesh(geometry,material);
  mesh.position.set(config.x,center?0:.5,config.z);
  mesh.rotation.y=angle;
  mesh.renderOrder=3;
  return mesh;
}

export function presentation(scene,camera,renderer,catalog,field,encounter,ring,center,banner) {
  const {lineup,opening}=catalog;
  const ambushed=encounter==="enemy";
  const shots=opening.shots[ambushed?20:0];
  const ally=tile(lineup.ally,allyRoll(lineup.ally.roll,field),ring);
  const glow=tile(lineup.ally,0,center,true,tint[field]);
  const enemy=tile(lineup.enemy,lineup.enemy.roll,ring);
  for(const marker of [ally,glow,enemy]) marker.userData.skipWaterPass=true;
  scene.add(ally,glow,enemy);
  const intro=banner.querySelector("#simAmbush"),foe=banner.querySelector("#simEnemyAction");
  const deadlines=new Map();
  let message=opening[encounter];
  function show(el,text,panel) {
    el.textContent=text;
    el.style.backgroundImage="url("+assetURL("texture/"+catalog.pack+"/"+panel)+")";
    el.hidden=false;
  }
  function clearAnnouncements() {
    message=null;
    intro.hidden=foe.hidden=true;
    deadlines.clear();
  }
  let trail,start,complete=false,formation,returning;
  let victoryAt,victoryLimit;
  // Optional simulator camera. The sword groups themselves contain no
  // camera tasks. Use the positions from flexcam 13 for a closed preview.
  function preview(source,ally) {
    // A full orbit goes behind the walls and trees of several combat
    // arenas. Keep a shallow arc on the playable side of the backdrop.
    const origin=new THREE.Vector3().fromArray(catalog.swordPreview[0].start);
    const points=catalog.swordPreview.map(s=>{
      const delta=new THREE.Vector3().fromArray(s.end).sub(origin);
      return origin.clone().add(delta.multiply(new THREE.Vector3(.36,.40,.08)));
    });
    const curve=new THREE.CatmullRomCurve3([origin,...points]);
    const lineup=ally?catalog.lineup.ally:catalog.lineup.enemy;
    const focus=new THREE.Vector3(lineup.x,60,lineup.z);
    const actor=new THREE.Vector3(source.x,55,source.z);
    return (base,t)=>{
      const w=Math.sin(Math.PI*t);
      const blend=Math.min(1,w*3);
      const p=new THREE.Vector3().fromArray(base.pose).lerp(curve.getPoint(t*t*(3-2*t)),blend);
      const look=actor.clone().lerp(focus,THREE.MathUtils.smoothstep(t,.05,.5));
      const d=look.sub(p).normalize();
      const yaw=base.pose[3],delta=Math.atan2(d.x,-d.z)-yaw;
      return {trail:false,pose:[...p.toArray(),yaw+Math.atan2(Math.sin(delta),Math.cos(delta))*blend,
        THREE.MathUtils.lerp(base.pose[4],Math.asin(d.y),blend),0]};
    };
  }
  const centerPoint=new THREE.Vector3(lineup.ally.x,0,lineup.ally.z);
  function announce(text,enemy=false,duration=1700) {
    if (complete) return;
    if (message) clearAnnouncements();
    const el=enemy?foe:intro;
    show(el,text,opening[enemy?"enemy":"ally"].panel);
    deadlines.set(el,gameTime()+duration);
  }
  function changeFormation(open,now) {
    if (open) {
      formation={tick:now,segment:0,time:0,velocity:null,position:camera.position.clone()};
      returning=null;
    } else {
      const diff=centerPoint.clone().sub(camera.position).normalize();
      const yaw=Math.atan2(diff.x,-diff.z);
      const dest=opening.shots[7][0];
      const nearest=dest.end[3]+Math.atan2(Math.sin(yaw-dest.end[3]),Math.cos(yaw-dest.end[3]));
      returning={time:now,shot:{...dest,start:[...camera.position.toArray(),nearest,Math.asin(diff.y),0]}};
      formation=null;
    }
  }
  function trackFormation(now) {
    // List 6 retains velocity across its four mechanics tasks and tracks
    // the allied center. Integrate at the original 20 ms step.
    const f=formation;
    while (f.tick+20<=now && f.segment<opening.shots[6].length) {
      const task=opening.shots[6][f.segment];
      if (!f.time) {
        f.direction=new THREE.Vector3().fromArray(task.end).sub(f.position).multiplyScalar(1000/task.ms);
        f.velocity??=f.direction.clone();
      }
      const speed=f.velocity.length();
      f.velocity.addScaledVector(f.direction,.02).setLength(speed);
      f.position.addScaledVector(f.velocity,.02);
      f.tick+=20;
      f.time+=20;
      if (f.time>=task.ms) {f.segment++;f.time=0;}
    }
    camera.position.copy(f.position);
    camera.up.set(0,1,0);
    camera.lookAt(centerPoint);
    camera.updateMatrixWorld();
  }
  const cast={ally:-Infinity,enemy:-Infinity};
  const scale=renderScale(renderer,2,true);
  function resize() {
    const {clientWidth:w,clientHeight:h}=renderer.domElement;
    if (!w || !h) return;
    if (trail) renderer.setDrawingBufferSize(256,192,1);
    else scale.resize(w,h);
    camera.aspect=w/h;
    // Keep the reference 4:3 view on wide monitors and fit the sides on phones.
    const horizontal=camera.aspect<4/3?55:50;
    camera.fov=2*THREE.MathUtils.radToDeg(Math.atan(Math.tan(horizontal*Math.PI/360)/Math.min(4/3,camera.aspect)));
    camera.updateProjectionMatrix();
  }
  function opacity(mesh,alpha) {
    mesh.visible=alpha>0;
    mesh.material.uniforms.alpha.value=alpha;
  }
  function update(now,direct) {
    if (complete) {
      if (victoryAt!=null) aim(camera,cameraPose(catalog.victory,Math.max(0,Math.min(now-victoryAt,victoryLimit)),shots.at(-1).end).pose);
      return;
    }
    if (start==null) {
      start=now;
      if (message) show(intro,message.text,message.panel);
    }
    const ms=now-start;
    const shot=direct(returning?cameraFrame([returning.shot],now-returning.time):cameraFrame(shots,ms));
    if (formation) trackFormation(now);
    else aim(camera,shot.pose);
    if (shot.trail!==!!trail) {
      trail?.dispose();
      trail=shot.trail?createTrail():null;
      resize();
    }
    if (message && ms>=3000) clearAnnouncements();
    for (const [el,until] of deadlines) if (now>=until) {
      el.hidden=true;
      deadlines.delete(el);
    }
    const initial=ambushed?0:lineupAlpha(ms,4000);
    // Native overlapping quads use additive blending. Sum their contributions
    // rather than resetting the opening clock when a spell starts.
    const party=formation?1:initial+lineupAlpha(now-cast.ally,2000);
    opacity(ally,party);
    opacity(glow,party);
    opacity(enemy,formation?0:initial+lineupAlpha(now-cast.enemy,2000));
  }
  function finish(win,arena) {
    if (win) victoryAt=gameTime();
    victoryLimit=arena==="z06"?4000:Infinity;
    complete=true;
    clearAnnouncements();
    ally.visible=glow.visible=enemy.visible=false;
    aim(camera,shots.at(-1).end);
    if (trail) {
      trail.dispose();
      trail=null;
      resize();
    }
  }
  return {resize,update,preview,finish,changeFormation,announce,
    render(now,surface){
      if (!trail) scale.frame(performance.now());
      surface?.update(renderer,camera,now);
      if(hdModels) actorShadows(renderer,scene,camera);
      renderer.render(scene,camera);
      trail?.composite(renderer,now-start);
    },
    cast(isAlly,now){cast[isAlly?"ally":"enemy"]=now;},
    dispose(){clearAnnouncements();trail?.dispose();}
  };
}
