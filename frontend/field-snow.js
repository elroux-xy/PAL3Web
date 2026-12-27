import * as THREE from "three";

// SCE 140 and regional weather share one batch and the native snow texture.
// Keep the weather clock independent of battle and script randomness.
export function fieldSnow(map,region) {
  let seed=13579;
  const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  // Unity wind is in metres; PAL3's world X runs in the opposite direction.
  const limit=region?Math.ceil(region.count/4):0;
  const seeds=Float32Array.from({length:limit*4},random);
  const flakes=Array.from({length:500},()=>({life:0}));
  const points=new THREE.BufferAttribute(new Float32Array(Math.max(limit,flakes.length)*3),3);
  const geometry=new THREE.BufferGeometry().setAttribute("position",points);
  const root=new THREE.Points(geometry,new THREE.PointsMaterial({
    map,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending
  }));
  root.frustumCulled=false;
  root.raycast=()=>{};
  root.userData.skipWaterPass=true;
  geometry.setDrawRange(0,0);
  let last,budget=0;
  // Wrap a stationary world volume around the eye. Turning the camera never
  // rotates the wind, and returning to the same time gives the same field.
  const wrap=(x,d)=>x-d*Math.floor(x/d+.5);
  function drift(camera,time,quality) {
    const {x,y,z}=camera.position;
    const {wind:[vx,vz,speed]}=region;
    const n=Math.ceil(limit*[1,.7,.46,.28][quality]);
    root.quaternion.identity();
    root.material.size=1.05*camera.projectionMatrix.elements[5];
    root.material.opacity=.77;
    let count=0;
    for(let i=0;i<n*4;i+=4) {
      const phase=seeds[i+3],t=time*(.73+.54*phase);
      const dx=wrap(420*seeds[i]-x-20*vx*t+5*Math.sin(t+phase*19),420);
      const dy=wrap(260*seeds[i+1]-y-20*speed*t,260);
      const dz=wrap(420*seeds[i+2]-z+20*vz*t+3*Math.cos(t+phase*19),420);
      if(dx*dx+dy*dy+dz*dz>18*18) points.setXYZ(count++,dx,dy,dz);
    }
    geometry.setDrawRange(0,count);
    points.needsUpdate=true;
  }
  function update(camera,now,enhanced=false,quality=0) {
    const dt=Math.max(0,Math.min(.2,now-(last??now)));
    last=now;
    if (!root.visible) return;
    root.position.copy(camera.position);
    if(enhanced && region) return drift(camera,now,quality);
    root.material.opacity=1;
    root.quaternion.copy(camera.quaternion);
    root.material.size=.5*camera.projectionMatrix.elements[5];
    budget+=dt*200;
    let births=Math.floor(budget),count=0;
    budget-=births;
    for (const f of flakes) {
      if (f.life<=0) {
        if (!births) continue;
        births--;
        f.x=100*random()-50;f.y=60*random()-10;f.z=-50-50*random();
        f.life=1+2*random();f.speed=6+4*random();
        f.dx=f.dz=0;
      }
      f.life-=dt;
      if (!(Math.floor(f.life*15)&1)) {f.dx=4*random()-2;f.dz=4*random()-2;}
      points.setXYZ(count++,f.x+=f.dx*dt,f.y-=f.speed*dt,f.z+=f.dz*dt);
    }
    geometry.setDrawRange(0,count);
    points.needsUpdate=true;
  }
  return {root,update,dispose(){root.removeFromParent();geometry.dispose();root.material.dispose();}};
}
