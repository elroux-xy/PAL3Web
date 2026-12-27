import * as THREE from "three";
import {fieldRituals} from "./field-rituals.js";

// M25/1, +4 group 275. All waves share the same ring of meteor paths.
// Sample the native 20 ms integrator once, then instance only live waves.
function heavenCage(root,item,maps,plane) {
  const c=item.cage;
  const [,width,capacity,vy,vz,fade,thin,x,y,z,vx,lum]=c.shape;
  const positions=[],velocities=[],marks=[],uvs=[],indices=[];
  const target=new THREE.Vector3(x,y,z),delta=new THREE.Vector3();
  for (const origin of c.origins) {
    const p=new THREE.Vector3(...origin),velocity=new THREE.Vector3(vx,vy,vz);
    for (let step=1;step<=c.duration*50;step++) {
      velocity.addScaledVector(delta.subVectors(target,p),.02);
      p.addScaledVector(velocity,.02);
      const i=positions.length/3;
      // Two shared ribbon edges plus a billboard, expanded only at the tip.
      for (const side of [-1,1,0,0,0,0]) {
        positions.push(p.x,p.y,p.z);
        velocities.push(velocity.x,velocity.y,velocity.z);
        marks.push(step,side);
      }
      uvs.push(0,0,0,0, 0,1,1,1,1,0,0,0);
      if (step>1) indices.push(i-6,i-5,i, i,i-5,i+1);
      indices.push(i+2,i+3,i+4, i+2,i+4,i+5);
    }
  }
  const geometry=new THREE.InstancedBufferGeometry();
  const frames=new THREE.InstancedBufferAttribute(new Float32Array(c.starts.length),1);
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute("velocity",new THREE.Float32BufferAttribute(velocities,3));
  geometry.setAttribute("mark",new THREE.Float32BufferAttribute(marks,2));
  geometry.setAttribute("uv",new THREE.Float32BufferAttribute(uvs,2));
  geometry.setAttribute("frame",frames);
  geometry.setIndex(indices);
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
    uniforms:{
      head:{value:maps[c.material]},radius:{value:c.size},limit:{value:capacity},
      trail:{value:new THREE.Vector4(width,thin,lum,fade)},
      tint:{value:new THREE.Vector4((c.color>>>16)&255,(c.color>>>8)&255,c.color&255,c.color>>>24).divideScalar(255)}
    },
    vertexShader:`
      attribute vec3 velocity;
      attribute vec2 mark;
      attribute float frame;
      uniform float radius;
      uniform vec4 trail;
      varying vec3 tex;
      varying float age;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        age=frame-mark.x;
        tex=vec3(uv,abs(mark.y));
        if(mark.y==0.){
          if(age==0.) p.xy+=(uv-.5)*2.*radius;
        } else {
          vec3 side=normalize(cross(mat3(modelViewMatrix)*velocity,p.xyz));
          p.xyz+=side*mark.y*.5*max(0.,trail.x-trail.y*age*.02);
        }
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      uniform sampler2D head;
      uniform vec4 trail,tint;
      uniform float limit;
      varying vec3 tex;
      varying float age;
      void main(){
        if(tex.z==0.) gl_FragColor=texture2D(head,tex.xy)*tint;
        else {
          float light=trail.z-trail.w*age*.02;
          if(age<0. || age>=limit || light<=0.) discard;
          gl_FragColor=vec4(tint.rgb,light/255.);
        }
      }`
  });
  material.forceSinglePass=true;
  root.add(new THREE.Mesh(geometry,material));

  // PAL3 starts another group after 9.5 s while the last waves are still alive.
  const period=9.5;
  const cycles=[0,period].map(offset=>({offset,discs:c.discs.map(q=>{
    const mesh=plane(q.material,q.pos,false,1,q.color);
    root.add(mesh);
    return {mesh,q};
  })}));
  return seconds=>{
    let count=0;
    for (const {offset,discs} of cycles) {
      const t=seconds%period+offset,active=t<=seconds && t<c.lifetime;
      for (const {mesh,q} of discs) {
        mesh.visible=active;
        if (!active) continue;
        let size=q.size,angle=q.angles[1],alpha=q.color>>>24;
        for (const task of q.tasks) {
          const dt=THREE.MathUtils.clamp(t-task.at,0,task.duration);
          size+=task.stretch[0]*dt;
          angle+=task.spin[1]*dt;
          alpha+=task.color[0]*dt;
        }
        mesh.scale.set(2*size,2*size,1);
        mesh.rotation.z=THREE.MathUtils.degToRad(angle);
        mesh.material.opacity=alpha/255;
      }
      if (active) for (const start of c.starts) {
        const age=t-start;
        if (age>=.02 && age<c.duration) frames.setX(count++,Math.floor(age*50));
      }
    }
    frames.needsUpdate=true;
    geometry.instanceCount=count;
  };
}

// The original textures and packed colour bytes are blended in display space.
export function sceneEffects(scene,placements,maps,buildModel,ambient) {
  const updates=[],roots=[];
  function anchor(item){
    const root=new THREE.Group();
    root.position.fromArray(item.pos);
    root.userData=item;
    root.visible=!item.dormant;
    scene.add(root);
    roots.push(root);
    return root;
  }
  function plane(tex,origin,billboard=false,alpha=1,tint=0xffffff) {
    const material=new THREE.MeshBasicMaterial({
      map:maps[tex],transparent:true,opacity:alpha,depthWrite:false,
      blending:THREE.AdditiveBlending,side:THREE.DoubleSide
    });
    material.color.setHex(tint & 0xffffff, THREE.LinearSRGBColorSpace);
    material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace("#include <colorspace_fragment>","");
    };
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(1,1),material);
    mesh.position.fromArray(origin);
    if (billboard) mesh.onBeforeRender=(renderer,scene,camera)=>{
      mesh.quaternion.copy(camera.quaternion);
      mesh.updateMatrixWorld();
      mesh.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse,mesh.matrixWorld);
    };
    else mesh.rotation.x=-Math.PI/2;
    scene.add(mesh);
    return mesh;
  }
  for (const item of placements) {
    if (item.cage) updates.push(heavenCage(anchor(item),item,maps,plane));
    else if (item.program) anchor(item);
    else if (item.kind===1 && item.ray!=null) {
      // PAL3: a rotating seal and two open, different-speed hexagonal rays.
      const root=anchor(item),disc=plane(item.material,[0,0,0]);
      ambient.add(root,item,[0,0,0]);
      disc.scale.set(72,72,1);
      disc.geometry.rotateZ(-Math.PI/2);
      root.add(disc);
      function cone(top,bottom,height,color) {
        const ray=plane(item.ray,[0,height/2,0],false,1,color);
        ray.geometry.dispose();
        ray.geometry=new THREE.CylinderGeometry(top,bottom,height,6,1,true,Math.PI/2,-Math.PI*2);
        ray.rotation.x=0;
        const uv=ray.geometry.getAttribute("uv");
        for(let i=0;i<uv.count;i++) uv.setXY(i,2*uv.getX(i),.94*(1-uv.getY(i)));
        root.add(ray);
        return ray;
      }
      const outer=cone(41,28,50,0xf5bc1c),inner=cone(34,18,68,0x0a43e3);
      updates.push(seconds=>{
        const turn=-THREE.MathUtils.degToRad(6.4)*seconds;
        disc.rotation.z=outer.rotation.y=turn;
        inner.rotation.y=turn*10;
      });
    }
    else if (item.kind===2) {
      const root=new THREE.Group(), stone=buildModel(item.model);
      root.position.fromArray(item.pos);
      root.userData=item;
      scene.add(root);
      ambient.add(root,item);
      const disc=plane(item.material,[0,3,0]);
      disc.scale.set(60,60,1);
      const ray=plane(item.ray,[0,26,0],false,1,0xf5bc1c);
      ray.geometry.dispose();
      ray.geometry=new THREE.CylinderGeometry(40,24,50,12,1,true);
      const uv=ray.geometry.getAttribute("uv");
      // The bright edge is at the top of the decoded DDS (flipY=false).
      for (let i=0;i<uv.count;i++) uv.setXY(i,4*uv.getX(i),.94*uv.getY(i));
      ray.rotation.x=0;
      root.add(disc,ray);
      if (stone) {
        stone.name="saveStone";
        root.add(stone);
      }
      updates.push(t=>{
        disc.rotation.z=-t;
        ray.rotation.y=-t;
        // Only the seal and rays turn continuously. The rune floats in place.
        if (stone) stone.position.y=25+8*Math.sin(3*t);
      });
    } else if (item.quads) {
      const root=anchor(item);
      ambient.add(root,item);
      const period=Math.max(...item.quads.flatMap(q=>q.tasks.map(([t,d])=>t+d)));
      for (const q of item.quads) {
        const mesh=plane(q.material,q.pos,false,(q.color>>>24)/255,q.color);
        root.add(mesh);
        updates.push(seconds=>{
          const t=seconds%period;
          let size=q.size, angle=q.angle;
          for (const [start,duration,stretch,spin] of q.tasks) {
            const elapsed=THREE.MathUtils.clamp(t-start,0,duration);
            size+=stretch*elapsed;
            angle+=spin*elapsed;
          }
          mesh.visible=t>=q.tasks[0][0] && t<q.tasks.at(-1)[0]+q.tasks.at(-1)[1];
          mesh.scale.set(2*size,2*size,1);
          mesh.rotation.z=THREE.MathUtils.degToRad(angle);
        });
      }
    } else if (item.frames) {
      const fixture=item.model && buildModel(item.model);
      const root=fixture || new THREE.Group();
      root.position.fromArray(item.pos);
      Object.assign(root.userData,item);
      if(fixture) root.userData.key=item.model;
      scene.add(root);
      const mesh=plane(item.frames[0],item.wick??[0,0,0],true);
      root.add(mesh);
      ambient.add(root,item,item.wick,mesh);
      mesh.position.y+=item.height/2;
      mesh.scale.set(item.width,item.height,1);
      updates.push(t=>{mesh.material.map=maps[item.frames[Math.floor(t*20)%item.frames.length]];});
    } else {
      const fog=item.kind===0;
      const mesh=plane(item.material,item.pos,fog);
      mesh.userData=item;
      mesh.visible=!item.dormant;
      if(!fog) ambient.add(mesh,item,[0,0,0]);
      mesh.position.y+=fog ? 24 : 2;
      const size=fog ? 120 : 90;
      mesh.scale.set(size,size,1);
      updates.push(t=>{
        mesh.material.opacity=(fog ? .28 : .75)+.18*Math.sin(t*3);
        if (!fog) mesh.rotation.z=t;
      });
    }
  }
  return fieldRituals(scene,roots,maps,updates);
}
