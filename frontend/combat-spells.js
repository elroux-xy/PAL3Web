import {assetURL} from "./resources.js";
import {battleStrikes} from "./combat-strikes.js";
import {spellPaint} from "./spell-paint.js";
import {accentPlan} from "./spell-accents.js";
import {graphics} from "./graphics.js";
import {effectTime} from "./combat-director.js";
import * as THREE from "three";
import {build} from "./scene-render.js";
import {cvdMotion} from "./scene-motion.js";

const V=THREE.Vector3,rad=Math.PI/180,clamp=THREE.MathUtils.clamp;
const random=(lo,hi)=>lo+Math.random()*(hi-lo);

// GameBox modulates the original texture bytes. All faces with a common
// texture and blend mode share one draw call, including particle sprites.
function batch(parent,map,additive,overlay,ink=false) {
  const geometry=new THREE.BufferGeometry();
  const material=new THREE.ShaderMaterial({
    side:THREE.DoubleSide,transparent:true,depthWrite:false,depthTest:!overlay,
    blending:additive?THREE.AdditiveBlending:THREE.NormalBlending,
    defines:ink?{ACCENTS:1}:{},
    uniforms:{atlas:{value:map},weight:{value:1}},
    vertexShader:`attribute vec4 tint; varying vec4 color4; varying vec2 tex;
      #ifdef ACCENTS
        attribute float brush;
        varying float style;
      #endif
      void main(){
        #ifdef ACCENTS
          style=brush;
        #endif
        color4=tint;tex=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`uniform sampler2D atlas; varying vec4 color4; varying vec2 tex;
      uniform float weight;
      #ifdef ACCENTS
        varying float style;
      #endif
      void main(){
        #ifdef ACCENTS
          if(style>.5) {
            vec2 p=tex*2.-1.;
            float r=style>1.5 && style<2.5 ? length(p) : abs(p.x);
            float soft=pow(max(0.,1.-r),2.);
            float core=style>1.5 ? 0. : 1.-smoothstep(.02,.23,r);
            gl_FragColor=vec4(mix(color4.rgb,vec3(.83,.95,1.),core),color4.a*soft);
            return;
          }
        #endif
        gl_FragColor=texture2D(atlas,tex)*color4;
        gl_FragColor.a*=weight;
      }`
  });
  material.forceSinglePass=true;
  const mesh=new THREE.Mesh(geometry,material);
  mesh.renderOrder=overlay?12:11;
  mesh.frustumCulled=false;
  parent.add(mesh);
  let count=0,capacity=0;
  function allocate() {
    capacity=Math.max(4,capacity);
    const layout=[["position",3],["uv",2],["tint",4]];
    if(ink) layout.push(["brush",1]);
    for (const [name,size] of layout) {
      const attr=new THREE.BufferAttribute(new Float32Array(4*capacity*size),size);
      attr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name,attr);
    }
    const indices=[];
    for (let i=0;i<capacity*4;i+=4) indices.push(i,i+1,i+2,i,i+2,i+3);
    geometry.setIndex(indices);
  }
  function quad(a,b,c,d,color,u=0,v=0,w=1,h=1,brush=0) {
    const {position,uv,tint}=geometry.attributes;
    const j=count++*4;
    if(ink) geometry.attributes.brush.array.fill(brush,j,j+4);
    let k=j;
    for (const p of [a,b,c,d]) {
      position.setXYZ(k,p.x,p.y,p.z);
      tint.setXYZW(k++,color[0],color[1],color[2],color[3]);
    }
    uv.setXY(j,u,v+h);uv.setXY(j+1,u+w,v+h);uv.setXY(j+2,u+w,v);uv.setXY(j+3,u,v);
  }
  const corners=[new V(),new V(),new V(),new V()];
  function tile(center,right,up,color,cols,rows,index) {
    const [a,b,c,d]=corners;
    a.copy(center).sub(right).sub(up);
    b.copy(center).add(right).sub(up);
    c.copy(center).add(right).add(up);
    d.copy(center).sub(right).add(up);
    quad(a,b,c,d,color,index%cols/cols,Math.floor(index/cols)/rows,1/cols,1/rows);
  }
  return {quad,tile,allocate,reserve(n){capacity+=n;},
    accent(a,b,c,d,color,brush){quad(a,b,c,d,color,0,0,1,1,brush);},
    append(draw,ms) {
      const native=count;
      try {draw(this,ms);}
      catch(error) {count=native;throw error;}
    },
    flush(weight=1){
      material.uniforms.weight.value=weight;
      mesh.visible=count>0;
      geometry.setDrawRange(0,count*6);
      for (const attr of Object.values(geometry.attributes)) attr.needsUpdate=true;
      count=0;
    }
  };
}

function state(node,seconds,transformation) {
  const {pos,angles,size,color,kind}=node;
  const position=new V(...pos),rotation=new V(...angles);
  const scale=new V(size,kind==="cylinder" || kind==="grid"?1:size,size);
  const tint=[color>>16&255,color>>8&255,color&255,color>>>24];
  const orbit=new V();
  let offset=0;
  for (const t of node.tasks) {
    if (seconds<t.at) continue;
    const dt=Math.min(seconds-t.at,t.duration);
    position.addScaledVector(new V(...t.move),dt);
    // CEffModel turns per update (60 Hz reference), but moves per second.
    rotation.addScaledVector(new V(...t.spin),kind==="model"?dt*60:dt);
    scale.addScaledVector(new V(...t.stretch),dt);
    offset+=t.stretch[2]*dt;
    for (let i=kind==="explosive"?3:0;i<4;i++) tint[i]=clamp(tint[i]+dt*t.color[(i+1)%4],0,255);
    const [x,y,z,r,speed]=t.orbit;
    orbit.set(0,0,r);
    // In the retail temple sequence the zero-axis 255/468 emitters
    // revolve about vertical, with alternating signed angular velocities.
    if (transformation && kind==="particle" && !x && !y && !z)
      orbit.set(r*Math.sin(dt*speed*rad),0,r*Math.cos(dt*speed*rad));
    if (r && (x || y || z)) orbit.applyAxisAngle(new V(x,y,z).normalize(),dt*speed*rad);
  }
  const euler=new THREE.Euler(rotation.x*rad,rotation.y*rad,rotation.z*rad);
  if (kind==="cylinder") scale.z=scale.x;
  if (kind==="grid") scale.y=1;
  return {position:position.add(orbit),euler,scale,color:tint.map(c=>c/255),offset};
}

function axes(camera,angle) {
  const right=new V(1,0,0).applyQuaternion(camera.quaternion);
  const up=new V(0,1,0).applyQuaternion(camera.quaternion);
  const normal=new V().crossVectors(right,up);
  return [right.applyAxisAngle(normal,-angle),up.applyAxisAngle(normal,-angle)];
}

function surface(node,b,camera) {
  const [cols,rows,frames,fps]=node.atlas.map(v=>Math.max(1,v));
  const {kind,shape}=node;
  if (kind==="quad") {
    b.reserve(1);
    return (s,age)=>{
      const frame=Math.round(age*node.atlas[3]);
      if (frame>=frames*Math.max(1,node.tasks.at(-1).loops) && node.atlas[3]>0) return;
      const [right,up]=node.billboard?axes(camera,s.euler.y):
        [new V(1,0,0).applyEuler(s.euler),new V(0,0,-1).applyEuler(s.euler)];
      // Original effect quads put the first scanline at the bottom of
      // each cell. Keep atlas row order and PAR particle UVs unchanged.
      b.tile(s.position,right.multiplyScalar(s.scale.x),up.multiplyScalar(-s.scale.y),s.color,cols,rows,frame%frames);
    };
  }
  const [angle,width,div,shrinkTop,shrinkBottom,top,bottom,dt,db,riseT,riseB,repeat]=shape;
  const n=clamp(Math.round(div),1,256);
  if (kind==="shock") {
    const m=clamp(Math.round(angle),1,64),count=clamp(Math.round(width),1,32);
    const starts=Array.from({length:m*count},()=>Math.random()*frames);
    b.reserve(starts.length);
    return (s,age)=>{
      const right=new V(div*node.size/2,0,0).applyEuler(s.euler);
      const up=new V(0,top*node.size/2,0).applyEuler(s.euler);
      for (const [i,start] of starts.entries()) {
        const frame=start+age*fps;
        if (frame>frames*(node.tasks[0].loops+start+(i%count)*bottom)) continue;
        const p=new V(0,(top/2+Math.floor(i/count)*(top-repeat))*node.size,0).applyEuler(s.euler).add(s.position);
        b.tile(p,right,up,s.color,cols,rows,Math.round(frame)%frames);
      }
    };
  }
  if (kind==="explosive") {
    const m=clamp(Math.round(angle),1,128);
    b.reserve(m*n);
    const cells=[];
    for (let x=0;x<m;x++) for (let z=0;z<n;z++) {
      const power=Math.max(1,bottom,top-Math.abs(z-m/2)*Math.abs(x-n/2)*Math.max(0,riseT));
      const speed=()=>random(-power/2,power/2),spin=()=>random(-1280,1280)*rad;
      const vel=new V(speed(),speed(),speed());
      if (vel.length()<bottom) vel.setLength(bottom);
      cells.push({x,z,vel:vel.add(new V(dt,db,repeat)),rot:new V(spin(),spin(),spin())});
    }
    return (s,age)=>{
      const t=Math.max(0,age-node.tasks[0].color[1]);
      for (const {x,z,vel,rot} of cells) {
        const p=new V((x+.5-m/2)*width,0,(n/2-z-.5)*width).addScaledVector(vel,t);
        const turn=new THREE.Euler(rot.x*t,rot.y*t,rot.z*t);
        const corner=(x,z)=>new V(x*width/2,0,z*width/2).applyEuler(turn).add(p)
          .multiply(s.scale).applyEuler(s.euler).add(s.position);
        b.quad(corner(-1,1),corner(1,1),corner(1,-1),corner(-1,-1),s.color,x/m,z/n,1/m,1/n);
      }
    };
  }
  if (kind==="grid") {
    const m=clamp(Math.round(angle),1,128);
    b.reserve(m*n);
    return (s,age)=>{
      function point(x,z) {
        const sin=Math.sin((age+x+1)*bottom+z+1),cos=Math.cos((age+z+1)*bottom+x+1);
        return new V((x-m/2)*width+(sin-cos)*top,Math.sin(age*dt+x)*repeat,
          (n/2-z)*width+(cos+sin)*top).multiply(s.scale).applyEuler(s.euler).add(s.position);
      }
      for (let x=0;x<m;x++) for (let z=0;z<n;z++) {
        b.quad(point(x,z),point(x+1,z),point(x+1,z+1),point(x,z+1),s.color,x/m,z/n,1/m,1/n);
      }
    };
  }
  // The two edges of a cylinder have independent radius and pitch. Several
  // wind spells wind this strip through five revolutions.
  const points=[];
  for (let i=0;i<=n;i++) {
    const a=angle*i/n;
    const point=(radius,y)=>new V(Math.sin(a*rad)*radius,y,Math.cos(a*rad)*radius);
    points.push(point(bottom+db*a-(i%2)*shrinkBottom,riseB*a),point(top+dt*a-(i%2)*shrinkTop,width+riseT*a));
  }
  b.reserve(n);
  const out=points.map(p=>p.clone());
  return (s,age)=>{
    for (let i=0;i<points.length;i++) out[i].copy(points[i]).multiply(s.scale).applyEuler(s.euler).add(s.position);
    const frame=Math.round(age*fps)%frames;
    for (let i=0;i<n;i++) {
      const k=2*i;
      b.quad(out[k],out[k+2],out[k+3],out[k+1],s.color,(frame%cols+repeat*i/n)/cols,
        Math.floor(frame/cols)/rows-s.offset,repeat/n/cols,1/rows);
    }
  };
}

// The authored PAR curves control emission, lifespan, color and apparent
// size. Generate births once so frame drops cannot change the particle count.
function particles(node,b,camera,file,start,end,transformation=false,worldRoot=null) {
  const {curves,rows,cols,cycle,points,box,scope}=file;
  function sample(i,c,t) {
    const values=curves[i][c];
    if (!values) return 0;
    const f=clamp(t,0,1)*32,k=Math.min(31,Math.floor(f));
    return THREE.MathUtils.lerp(values[k],values[k+1],f-k);
  }
  // A short task can disable looping while the current emitter cycle is
  // still producing particles (e.g. 0.1 s task, 2.5 s leaves in 罡风惊天).
  const units=[],live=new Set();
  const ticks=Math.max(1,Math.round(cycle/.02));
  const cycles=Math.max(1,Math.ceil((end-start-.00001)/(.02*ticks)));
  let carry=0,last=end;
  function emit(i) {
    const t=start+i*.02,phase=(i%ticks+1)/ticks;
    const range=i=>random(sample(i,0,phase),sample(i,1,phase));
    for (const u of live) if (u.until<=t) live.delete(u);
    carry+=random(...[0,1].map(c=>Math.trunc(sample(6,c,phase)*file.speed)))*.02;
    while (carry>=1) {
      carry--;
      if (live.size>=file.capacity) {
        if (!file.overflow) continue;
        const retired=file.overflow===2?[...live][Math.floor(Math.random()*live.size)]:live.values().next().value;
        retired.until=t;
        live.delete(retired);
      }
      const speed=range(5),life=Math.max(.02,range(7));
      const position=points.length?new V(...points[Math.floor(Math.random()*points.length)]):
        new V(...[0,1,2].map(c=>random(box[c],box[c+3])));
      position.add(new V(...file.position));
      // Persistent Space=0 emitters are direct children of the field scene.
      // Remember their position at birth, not the position on the next draw.
      if (worldRoot) position.multiplyScalar(node.size).add(worldRoot.position);
      // Each spark leaves the moving emitter at its birth position. Advance
      // its own velocity in world units so the spiral retains a trailing arc.
      if (transformation) position.add(state(node,t,true).position);
      const velocity=new V(...scope.map((v,c)=>sample(4,c,phase)*speed+random(-v,v)*(worldRoot?1:node.size)));
      const u={position,velocity,born:t,life,until:t+life,row:Math.floor(Math.random()*rows),elapsed:0,
        direction:file.spin[2] && Math.random()<.5?-1:1,angle:0};
      live.add(u);
      if (!worldRoot) units.push(u);
      last=Math.max(last,t+life);
    }
  }
  if (!worldRoot) for (let i=0;i<cycles*ticks;i++) emit(i);
  b.reserve(worldRoot?file.capacity:Math.min(units.length,file.capacity));
  let next=0;
  return {end:last,draw(s,age){
    // Long-lived world particles survive emitter cycle boundaries. Keep only
    // the bounded live set. Battle groups still use their authored local clock.
    if (worldRoot) while (next*.02<=age) emit(next++);
    for (const unit of worldRoot?live:units) {
      const t=age+start-unit.born,p=t/unit.life;
      if (p<0 || age+start>=unit.until) continue;
      // Advance drag, gravity and angular speed together at the PAL3 tick.
      const [threshold,,sizeDrag,resistance]=file.drag;
      while (unit.elapsed+.02<=t+.000001) {
        unit.elapsed+=.02;
        const phase=unit.elapsed/unit.life,speed=unit.velocity.length();
        if (speed>threshold && speed>0) {
          const drag=resistance*(speed+(sizeDrag?sample(0,0,phase):0));
          unit.velocity.multiplyScalar(1-.02*drag/speed);
        }
        unit.position.addScaledVector(unit.velocity,.02);
        unit.position.y-=file.gravity*.0002;
        unit.velocity.y-=file.gravity*.02;
        unit.angle=(unit.angle+.02*(random(file.spin[0],file.spin[1])+sample(1,0,phase)))*unit.direction;
      }
      const pos=unit.position.clone().addScaledVector(unit.velocity,t-unit.elapsed);
      if (worldRoot) pos.sub(worldRoot.position);
      else if (!transformation) pos.multiplyScalar(s.scale.x).add(s.position);
      // The two temple controllers paint a luminous head and a spark trail.
      const r=Math.abs(sample(0,0,p)*s.scale.x)*(transformation?1:.5);
      const color=[0,1,2].map(i=>sample(3,i,p)/255);
      color.push(sample(2,0,p));
      const [right,up]=axes(camera,unit.angle*rad);
      b.tile(pos,right.multiplyScalar(r),up.multiplyScalar(r),color,cols,rows,unit.row*cols+Math.floor(p*cols));
    }
  }};
}

// Pre-roll a cycle so the field emitter is already full on entering the room.
export function fieldParticles(root,camera,{file,map,scale=20,size=1}) {
  const b=batch(root,map,true,false);
  const state={position:new V(),scale:new V(scale,scale,scale)};
  b.reserve(file.capacity);
  b.allocate();
  const emitter={reserve(){},tile:b.tile};
  let layer,age=0;
  if (file.space===0) {
    const last=new V();
    return dt=>{
      if (!root.visible) {layer=null;return;}
      // A warp (ten NAV tiles in a frame) must not leave a second halo behind.
      if (!layer || last.distanceToSquared(root.position)>120**2) {
        layer=particles({size},emitter,camera,file,0,0,false,root);
        age=file.cycle;
      }
      last.copy(root.position);
      age+=dt;
      layer.draw(state,age);
      b.flush();
    };
  }
  function restart() {
    layer=particles({size},emitter,camera,file,0,2*file.cycle);
    age=file.cycle;
  }
  restart();
  return dt=>{
    age+=dt;
    if (age>=2*file.cycle) restart();
    layer.draw(state,age);
    b.flush();
  };
}

function meteor(node,b,camera) {
  const [amount,width,steps,vy,vz,lumLoss,thinning,x,y,z,vx]=node.shape;
  const count=clamp(Math.abs(Math.round(amount)),1,64),capacity=clamp(Math.round(steps),2,128);
  const paths=[];
  b.reserve(count*capacity);
  for (let i=0;i<count;i++) {
    const a=i*2*Math.PI/count;
    const velocity=new V(vx,count===1?vy:Math.sin(a)*vy,count===1?vz:Math.cos(a)*vz);
    const pos=new V(...node.pos),target=new V(x,y,z),path=[];
    for (let j=0;j<=node.tasks[0].duration*50;j++) {
      path.push(pos.clone());
      velocity.addScaledVector(target.clone().sub(pos),.02);
      pos.addScaledVector(velocity,.02);
    }
    paths.push(path);
  }
  return (s,age)=>{
    const k=Math.floor((age-node.tasks[0].color[1])*50);
    for (const path of paths) {
      for (let j=0;j<capacity && k-j>0;j++) {
        const head=path[k-j],tail=path[k-j-1];
        if (!head || !tail) continue;
        const side=new V().subVectors(tail,head).cross(camera.position.clone().sub(head)).normalize();
        const alpha=s.color[3]-lumLoss*j/50/255,r=(width-thinning*j/50)/2;
        if (alpha<=0 || r<=0) break;
        b.quad(tail.clone().addScaledVector(side,-r),head.clone().addScaledVector(side,-r),
          head.clone().addScaledVector(side,r),tail.clone().addScaledVector(side,r),[...s.color.slice(0,3),alpha],
          j/capacity,0,1/capacity,1);
      }
    }
  };
}

function objectModel(parent,node,file,textures,start) {
  const root=build(file.groups,file.maps.map(id=>textures.get(id)));
  // CEffModel owns its materials. In particular, a zero flexeff tint
  // (17 sword skills) does not hide the mesh. Only SpeedAlpha fades it.
  const fades=node.tasks.filter(t=>t.color[0]!==0);
  // Huaying's final four frame intervals form a closed wing beat.
  // The full 11-key clip has a lead-in and would jump if wrapped to 0.
  const wing=node.asset==="effect/huaying/3.cvd"?file.groups[0].times:null;
  function wingTime(seconds) {
    // Each of her descent, turn, hover and ascent tasks restarts the clip.
    const task=node.tasks.findLast(t=>t.at<=seconds);
    const time=seconds-task.at,end=wing.at(-1),loop=wing.at(-5);
    return time<=end?time:loop+(time-loop)%(end-loop);
  }
  const clips=[];
  root.children.forEach((mesh,i)=>{
    const part=file.groups[i];
    mesh.material.dispose();
    const transparent=part.blend!==0 || fades.length>0;
    mesh.material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide,map:textures.get(file.maps[part.material]),
      transparent,depthWrite:!transparent});
    mesh.frustumCulled=false;
    if (part.transforms) clips.push(cvdMotion(mesh,part));
  });
  parent.add(root);
  return (s,age)=>{
    root.visible=!!s;
    if (!s) return;
    root.rotation.copy(s.euler);
    root.position.copy(s.position);
    root.scale.copy(s.scale);
    const time=wing?wingTime(start+age):age;
    for (const clip of clips) clip?.sample(Math.min(time,clip.duration));
    if (fades.length) {
      let opacity=1;
      for (const t of fades) {
        const dt=clamp(start+age-t.at,0,t.duration);
        opacity=clamp(opacity+t.color[0]*dt,0,1);
      }
      for (const mesh of root.children) mesh.material.opacity=opacity;
    }
  };
}

function instance(group,assets,textures,origin,camera,transformation,plan,options,paint) {
  let ink=plan?.shared?paint:null,accent;
  const root=new THREE.Group(),batches=new Map();
  root.position.copy(origin);
  // Keep future subgroups and delayed sounds alive through a natural
  // victory. Residual particles after the emitter stops do not hold it.
  const blockingUntil=group.taskEnd;
  const layers=group.nodes.map(node=>{
    const start=Math.min(...node.tasks.map(t=>t.at)),end=Math.max(...node.tasks.map(t=>t.at+t.duration));
    const file=assets[node.asset];
    if (node.kind==="model") return {node,start,end,draw:objectModel(root,node,file,textures,start)};
    // PAL3 battle PAR textures include black-background JPEGs. The
    // battle renderer always adds them, including BlendMode=1 leaves.
    // Group 416 shatters the same opaque black-backed m02 glyph it
    // first draws additively. Its shard node alone lacks the blend flag.
    const thunderShards=group.id===416 && node.kind==="explosive";
    const id=file?.map??node.map,additive=!!file || node.additive || thunderShards;
    const key=[id,additive,node.overlay].join("/");
    if (!batches.has(key)) batches.set(key,batch(root,textures.get(id),additive,node.overlay,node===plan?.layer));
    const b=batches.get(key);
    if(node===plan?.layer) ink=b;
    if (file) return {node,start,...particles(node,b,camera,file,start,end,transformation)};
    return {node,start,end,draw:node.kind==="meteor"?meteor(node,b,camera):surface(node,b,camera)};
  });
  if(ink) {
    try {
      accent=plan.draw(plan,root,camera,options.lights,options.renderer,state);
      if(!plan.shared) ink.reserve(accent.capacity);
    } catch(error) {console.warn("特效增强不可用，保留原版",group.id,error);}
  }
  for (const b of batches.values()) b.allocate();
  function retire() {accent?.dispose();accent=null;}
  function compose(ms) {
    let weight=1;
    if(accent && (ms>=plan.end || graphics("spells")!=="enhanced" ||
        plan.applied && !plan.applied.some(Boolean))) retire();
    if(accent && ms>=plan.start) {
      try {
        ink.append(accent.draw,ms);
        const fade=Math.min(1,(plan.end-ms)/220);
        const ramp=plan.shared?Math.min(1,(ms-plan.start)/240):1;
        weight=1-(1-plan.weight)*fade*ramp;
      } catch(error) {
        retire();
        console.warn("特效增强中断，恢复原版",group.id,error);
      }
    }
    for(const b of batches.values()) b.flush(weight);
    return !!accent;
  }
  return {root,layers,compose,retire,blockingUntil};
}

// SCN +4 uses the same FlexEff nodes as SCE 143, but its clock repeats
// until the object is disabled. Reuse the geometry across every cycle.
export function attachedEffect(root,group,maps) {
  const camera={position:new V(),quaternion:new THREE.Quaternion()};
  const textures=new Map(group.nodes.map(n=>[n.map,maps[n.map]]));
  const job=instance(group,{},textures,new V(),camera,false,null,{},null);
  root.add(job.root);
  return (view,ms,visible)=>{
    job.root.visible=visible;
    if(!visible) return;
    camera.quaternion.copy(view.quaternion);
    camera.position.copy(view.position).sub(root.position);
    const t=ms/1000;
    for(const {node,start,end,draw} of job.layers)
      if(t>=start && t<end) draw(state(node,t),t-start);
    job.compose(ms);
  };
}

export function spellEffects(scene,camera,catalog,read,texture,sounds,options={}) {
  const active=new Set(),cache=new Map();
  const paint=options.lights && ["battle","story"].includes(options.context)?spellPaint(scene,camera):null;
  const strikes=paint && options.context==="battle" && options.views?battleStrikes(paint,camera,options):null;
  async function load(id) {
    const {groups,assets}=await read("combat/spells/"+id);
    const keys=[],maps=new Map();
    for (const g of groups) {
      keys.push(...g.sounds.map(c=>c.sound));
      for (const n of g.nodes) {
        const file=assets[n.asset];
        for (const k of file?.maps??[file?.map??n.map]) maps.set(k,file?.maps?"weapon":"spell");
      }
    }
    const textures=new Map();
    await Promise.all([sounds.prepare(keys),...[...maps].map(async ([key,kind])=>{
      const t=await texture(assetURL("texture/"+catalog.pack+"/"+key),kind);
      textures.set(key,t);
    })]);
    return {groups,assets,textures,ability:id>0 || options.context==="battle"?id:undefined,transformation:id===-255 || id===-468};
  }
  function prepare(id) {
    // No linked group for these actions.
    if ([213,7710,7711,4101,4404].includes(id)) return null;
    if (!cache.has(id)) cache.set(id,load(id).catch(e=>console.warn("法术表现加载失败",id,e)));
    return cache.get(id);
  }
  function center(ally) {
    const {x,z}=catalog.lineup.ally,[ex,ez]=catalog.positions[10];
    return ally?new V(x,0,z):new V(ex,0,ez);
  }
  function start(data,source,targets,all,now,cmd) {
    if (!data || !targets.length) return;
    const first=targets[0],targetCenter=center(first.ally);
    const origins={sourceCenter:center(source.ally),targetCenter,
      source:new V(source.x,0,source.z),target:all?targetCenter:new V(first.x,0,first.z)};
    return spawn(data,origins,now,targets,{source,cmd,views:options.views});
  }
  function spawn({groups,assets,textures,transformation,ability},origins,now,targets=[],cast) {
    const feedback=[];
    for (let group of groups) {
      let origin=origins[group.origin]??new V(...group.position);
      // Only the three walk-on springs. Keep the SCE 142/144 height (including
      // the cabin), but give the offset rings and columns one axis at the feet.
      // Other cutscenes share 457 and must retain its authored offsets.
      if (group.id===457 && origins.recovery) {
        origin=new V(origins.recovery.x,origin.y,origins.recovery.z);
        group={...group,nodes:group.nodes.map(n=>({...n,pos:[0,n.pos[1],0]}))};
      }
      if(options.context==="story" && options.placed?.(group.id,origin)) continue;
      const plan=options.lights && accentPlan(options.context,ability,group);
      if(plan && targets.length){
        plan.targets=targets;
        plan.cast=cast;
        plan.center=targets.length===1?new V(targets[0].x,0,targets[0].z):origins.targetCenter;
        // Each activation owns its results, even for simultaneous casts
        // sharing a cached program. Never perform another success roll.
        feedback.push(results=>{
          plan.applied=targets.map((_,i)=>{
            const hit=results[i];
            if(!hit || hit.shielded) return false;
            if(plan.motif==="revive") return !!hit.revived;
            if(["poison","boost","shield","weaken","cleanse"].includes(plan.motif))
              return !!hit.status;
            return !!(hit.amount || hit.heal || hit.revived || hit.status);
          });
        });
      }
      const job=instance(group,assets,textures,origin,camera,transformation,plan,options,paint);
      scene.add(job.root);
      active.add({...job,start:now,groups,cues:group.sounds,cursor:0});
    }
    if(feedback.length) return results=>{for(const apply of feedback) apply(results);};
  }
  function remove(job) {
    job.retire();
    active.delete(job);
    scene.remove(job.root);
    job.root.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
  }
  function update(now,only) {
    // During absolute sword actions unrelated spell clocks are frozen.
    paint?.begin();
    for (const job of active) {
      if (only && only!==job.groups) continue;
      const ms=effectTime(job.groups,now-job.start),t=ms/1000;
      while (job.cursor<job.cues.length && job.cues[job.cursor].at<=ms) sounds.play(job.cues[job.cursor++].sound);
      let alive=ms<job.blockingUntil || job.cursor<job.cues.length;
      for (const {node,start,end,draw} of job.layers) {
        if (t<end) alive=true;
        if (t>=start && t<end) draw(state(node,t),t-start);
        else if (node.kind==="model") draw(null);
      }
      const tail=job.compose(ms);
      if (!alive && !tail) remove(job);
    }
    if(!only) strikes?.draw(now);
    paint?.flush();
  }
  return {prepare,start,spawn,update,strikes,
    resume(only,delay){
      strikes?.resume(delay);
      for (const job of active) if (job.groups!==only) job.start+=delay;
    },
    blocking(now){return [...active].some(job=>effectTime(job.groups,now-job.start)<job.blockingUntil);},
    clear(){strikes?.clear();for (const job of active) remove(job);paint?.begin();paint?.flush();},
    dispose(){for(const job of active) remove(job);strikes?.clear();paint?.dispose();}};
}
