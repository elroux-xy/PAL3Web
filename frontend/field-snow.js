import * as THREE from "three";

// SCE 140. A single camera-local batch with the native snow texture.
// Keep the weather clock independent of battle and script randomness.
export function fieldSnow(map) {
  const flakes=Array.from({length:500},()=>({life:0}));
  const points=new THREE.BufferAttribute(new Float32Array(flakes.length*3),3);
  const geometry=new THREE.BufferGeometry().setAttribute("position",points);
  const root=new THREE.Points(geometry,new THREE.PointsMaterial({
    map,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending
  }));
  root.frustumCulled=false;
  let last,budget=0;
  function update(camera,now) {
    const dt=Math.max(0,Math.min(.2,now-(last??now)));
    last=now;
    if (!root.visible) return;
    root.position.copy(camera.position);
    root.quaternion.copy(camera.quaternion);
    root.material.size=.5*camera.projectionMatrix.elements[5];
    budget+=dt*200;
    let births=Math.floor(budget),count=0;
    budget-=births;
    for (const f of flakes) {
      if (f.life<=0) {
        if (!births) continue;
        births--;
        f.x=100*Math.random()-50;f.y=60*Math.random()-10;f.z=-50-50*Math.random();
        f.life=1+2*Math.random();f.speed=6+4*Math.random();
        f.dx=f.dz=0;
      }
      f.life-=dt;
      if (!(Math.floor(f.life*15)&1)) {f.dx=4*Math.random()-2;f.dz=4*Math.random()-2;}
      points.setXYZ(count++,f.x+=f.dx*dt,f.y-=f.speed*dt,f.z+=f.dz*dt);
    }
    geometry.setDrawRange(0,count);
    points.needsUpdate=true;
  }
  return {root,update,dispose(){geometry.dispose();root.material.dispose();}};
}
