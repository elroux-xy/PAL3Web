import * as T from "three";

// Original low-poly models. Local +Z is the nose, X is the wing span.
// Birds: back, belly, remiges, half-span, tail, bill, wing beats (rad/s).
const birds={
  sparrow:[0x996644,0xe1c697,0x503833,10,5,1.3,34],
  swallow:[0x16273f,0xfff3d0,0x1d2839,14,10,1.1,25],
  magpie:[0x182037,0xf4f2dd,0x24405a,16,13,2,30],
  dove:[0xa6a5b0,0xeee4db,0x595769,15,7,1.6,22],
  gull:[0xdfebed,0xfff9e7,0x556476,22,7,3,15],
  kite:[0x774626,0xbc8547,0x392820,24,11,2.5,12],
  egret:[0xf5f4e8,0xfffffa,0xc4d4da,21,8,5,12],
  crane:[0xe9ece1,0xfffceb,0x242536,25,10,5,10]
};
// Ground colour, markings, wing length and wing beat.
const butterflies={
  amber:[0xff9126,0xffed8c,3.4,32],azure:[0x36a6ec,0xc3ffff,3.9,32],
  white:[0xfdf7e5,0xffe8a8,3.2,35],swallowtail:[0x29213d,0xffdf66,4.6,24],
  ringlet:[0x9d5734,0xffbc63,3.3,28],sulphur:[0xffdc25,0xfffd8e,3.1,37],
  emperor:[0x5b48b4,0xe1e9ff,4.3,27],tiger:[0xffba39,0xffecc7,4.1,23]
};
// Back, flank, fins, half-length, body depth, tail beat.
const fish={
  koi:[0xf9eac7,0xfffbec,0xe45b22,7.3,1.85,6.6],
  gold:[0xf18b0c,0xffd04d,0xec6121,5.1,2.1,6.6],
  crucian:[0x73743b,0xcbbb78,0x846634,5.8,1.8,7.8],
  minnow:[0x475b52,0xb0dbcc,0x67877a,3.9,.84,10.4],
  blackcarp:[0x1b2932,0x506365,0x253345,8.2,1.7,5.1],
  bitterling:[0x366e78,0xb3d5bb,0xef9068,4.2,1.35,11.8],
  grasscarp:[0x55622f,0xa3b772,0x636743,7.9,1.56,5.6],
  barbel:[0x5b6658,0xd8ca92,0xc98548,6.4,1.12,8.8]
};
export function frequency(name) {return (birds[name]??butterflies[name]??fish[name]).at(-1);}

function model(name) {
  const xyz=[],rgb=[],joints=[],indices=[];
  function vertex([x,y,z],color,joint) {
    xyz.push(x,y,z);rgb.push(color>>16,color>>8&255,color&255);joints.push(joint);
    return joints.length-1;
  }
  function fan(color,joint,...ps) {
    const ids=ps.map(p=>vertex(p,color,joint));
    for(let i=2;i<ids.length;i++) indices.push(ids[0],ids[i-1],ids[i]);
  }
  function oval(x,y,z,w,h,len,upper,lower=upper) {
    const rings=[];
    for(let i=0;i<=4;i++) {
      const ring=[],a=i*Math.PI/4;
      for(let j=0;j<8;j++) {
        const b=j*Math.PI/4;
        ring.push(vertex([x+w*Math.sin(a)*Math.sin(b),y+h*Math.sin(a)*Math.cos(b),z+len*Math.cos(a)],
          j<2 || j>6?upper:lower,0));
      }
      if(i) for(let j=0;j<8;j++) {
        const prev=rings[i-1],k=(j+1)%8;
        if(i>1) indices.push(prev[j],prev[k],ring[j]);
        if(i<4) indices.push(prev[k],ring[k],ring[j]);
      }
      rings.push(ring);
    }
  }
  if(birds[name]) {
    const [back,belly,tip,span,tail,bill]=birds[name],s=span/15;
    const long=bill>=5,fork=name==="swallow" || name==="kite";
    const neck=long?8:4,head=long?3:1.1;
    oval(0,0,0,1.55*s,1.65*s,4.8*s,back,belly);
    if(long) oval(0,1.4*s,5*s,.72*s,1.1*s,3.7*s,belly);
    oval(0,head*s,neck*s,1.22*s,1.2*s,1.6*s,back,belly);
    if(name==="crane") oval(0,4.05*s,neck*s,.78*s,.34*s,1.1*s,0xc83225);
    for(const sign of [-1,1]) {
      const u=sign*span,k=s*sign;
      fan(name==="gull" || long?0xf2a529:0x2f211c,0,[0,(head+.46)*s,(neck+1)*s],
        [.61*k,head*s,(neck+1)*s],[0,head*s,(neck+1)*s+bill],[0,(head-.3)*s,(neck+1)*s]);
      oval(k*1.08,(head+.2)*s,(neck+.42)*s,.22*s,.24*s,.24*s,0x140f10);
      fan(tip,0,[0,0,-2*s],[2*k,0,-4*s],[2.6*k,.3,-tail-2],[0,.3,-tail*(fork?.56:1)-1]);
      if(long) fan(0x30291b,0,[.45*k,-.4,-3*s],[.72*k,-.6,-3*s],[.65*k,-1,-16*s]);
      const wrist=[u*.55,1.45*s,3*s],inner=[u*.51,.65*s,-3.6*s];
      fan(back,1,[0,0,2*s],wrist,inner,[0,0,-2.7*s]);
      const point=[u,.35*s,(fork?-3:-1)*s];
      fan(tip,1,wrist,point,[u*.8,0,-3.7*s],inner);
      fan(name==="magpie"?belly:back,1,wrist,[u*.83,.68*s,.14*s],[u*.52,1,-1.7*s]);
      for(let j=0;j<4;j++) {
        const a=.51+.072*j;
        fan(tip,1,inner,[u*(a+.102),.2*s,-3.15*s],[u*(a+.09),-.04*s,(-5+.29*j)*s]);
      }
    }
  } else if(butterflies[name]) {
    const [base,spot,size]=butterflies[name],edge=0x261827;
    oval(0,0,0,.24,.27,1.65,edge);
    for(const sign of [-1,1]) {
      const p=(x,z,y=0)=>[size*sign*x,size*y,size*z];
      const tail=name==="swallowtail",striped=name==="tiger";
      fan(edge,1,p(0,.2),p(.88,.85),p(1,.35),p(.7,-.12),p(0,-.17));
      fan(edge,1,p(0,0),p(.68,.06),p(.73,-.42),p(.43,-.66),p(.1,-.4));
      if(tail) fan(edge,1,p(.52,-.42),p(.62,-.4),p(.66,-1.1));
      fan(base,1,p(.04,.14,.012),p(.81,.71,.012),p(.88,.32,.012),p(.61,-.02,.012),p(.1,-.04,.012));
      fan(base,1,p(.07,-.06,.012),p(.59,-.04,.012),p(.63,-.35,.012),p(.42,-.57,.012),p(.18,-.38,.012));
      for(const [x,z] of [[.68,.39],[.46,-.33]]) {
        const c=name==="ringlet"?edge:spot;
        fan(c,1,p(x-.14,z,.022),p(x,z+.15,.022),p(x+.13,z,.022),p(x,z-.12,.022));
        if(tail || striped) fan(striped?edge:spot,1,p(.06,0,.03),p(x,z+.19,.03),p(x,z+.26,.03));
      }
      fan(edge,0,p(.06,.29),p(0,.29),p(.19,.66,.09));
    }
  } else {
    const [back,side,fin,l,h]=fish[name];
    oval(0,0,0,h*.76,h,l,back,side);
    for(const sign of [-1,1]) {
      const x=h*sign;
      fan(fin,0,[0,0,l*.34],[1.67*x,-h*.42,-l*.27],[.55*x,0,-l*.28]);
      fan(fin,0,[0,0,-l*.55],[x*.55,h*sign,-l*1.35],[0,0,-l*1.14]);
      oval(.42*x,.38*h,.71*l,.19*h,.15*h,.19*h,0x101720);
      if(name==="barbel") fan(fin,0,[0,0,l],[x*.22,0,l*.85],[x*1.5,0,l]);
    }
    if(name==="koi") {
      oval(0,1,.55*l,.98,.62,1.84,fin);
      oval(-.36,1.28,-.24*l,.96,.68,2.21,fin);
    }
    fan(fin,0,[0,h*.7,l*.33],[0,h*1.53,-l*.3],[0,h*.56,-l*.68]);
  }
  const g=new T.BufferGeometry();
  g.setAttribute("position",new T.Float32BufferAttribute(xyz,3));
  g.setAttribute("pigment",new T.Uint8BufferAttribute(rgb,3,true));
  g.setAttribute("wing",new T.Float32BufferAttribute(joints,1));
  g.setIndex(indices);
  return g;
}

// Each animal is a real mesh with a local wing hinge or a travelling
// tail wave. Pose attributes change once per frame, before the mirror.
function material(type) {
  const aquatic=type==="fish";
  return new T.ShaderMaterial({
    side:T.DoubleSide,transparent:aquatic,depthWrite:!aquatic,forceSinglePass:true,
    defines:{[type.toUpperCase()]:1},
    vertexShader:`
      attribute vec3 pigment;
      attribute float wing;
      attribute vec3 pose;
      varying vec3 tint;
      void main(){
        vec3 p=position;
        tint=pigment*pose.z;
        #ifdef FISH
          float bend=clamp(-p.z*.12+.2,0.,1.);
          p.x+=sin(pose.x+p.z*.38)*bend*bend*2.1;
        #else
          if(wing>.5) {
            float angle=pose.x;
            #ifdef BIRDS
              angle-=pose.y*smoothstep(4.,15.,abs(p.x));
            #endif
            p.xy=vec2(p.x*cos(angle)-sign(p.x)*p.y*sin(angle),abs(p.x)*sin(angle)+p.y*cos(angle));
          }
        #endif
        vec4 pos=modelMatrix*instanceMatrix*vec4(p,1.);
        #ifdef FISH
          // Original water is opaque. Keep actual vertices submerged,
          // projecting their depth along the eye ray to the water skin.
          vec3 ray=cameraPosition-pos.xyz;
          float lift=pose.y-pos.y+.12;
          pos.xz+=ray.xz*min(lift/max(.001,ray.y),9./max(9.,length(ray.xz)));
          pos.y=pose.y+.15;
        #endif
        gl_Position=projectionMatrix*viewMatrix*pos;
      }`,
    fragmentShader:`
      varying vec3 tint;
      void main(){
        #ifdef FISH
          gl_FragColor=vec4(mix(tint,vec3(.06,.28,.27),.24),.72);
        #else
          gl_FragColor=vec4(tint,1.);
        #endif
      }`
  });
}

export function wildlifeBatch(scene,type) {
  const meshes=new Map(),mat=material(type),matrix=new T.Matrix4(),scale=new T.Vector3();
  const forward=new T.Vector3(),right=forward.clone(),up=forward.clone();
  function add(name,p,heading,size,bank,phase,other,light) {
    let mesh=meshes.get(name);
    if(!mesh) {
      const g=model(name);
      g.setAttribute("pose",new T.InstancedBufferAttribute(new Float32Array(16*3),3));
      mesh=new T.InstancedMesh(g,mat,16);
      mesh.userData.skipWaterPass=type==="fish";
      mesh.frustumCulled=false;mesh.name=name;mesh.count=0;
      mesh.raycast=()=>{};
      scene.add(mesh);meshes.set(name,mesh);
    }
    forward.copy(heading).normalize();
    right.set(forward.z,0,-forward.x).normalize().applyAxisAngle(forward,bank);
    up.crossVectors(forward,right);
    matrix.makeBasis(right,up,forward).scale(scale.setScalar(size)).setPosition(p);
    mesh.setMatrixAt(mesh.count,matrix);
    mesh.geometry.attributes.pose.setXYZ(mesh.count++,phase,other,light);
  }
  // Only one visible shoal can disturb the surface. Anchor the ring to
  // the water at emission, and forget it on culling or a level change.
  let ring,owner,cycle;
  function ripple(route,light) {
    if(!route || route!==owner) {
      if(ring) ring.visible=false;
      owner=route;cycle=undefined;
    }
    if(!route) return;
    const leader=route.poses[0],t=route.time+route.seed*11;
    const tick=Math.floor(t/5.14),age=t-tick*5.14;
    if(cycle!==undefined && tick!==cycle && leader.cruising) {
      if(!ring) {
        ring=new T.Mesh(new T.RingGeometry(.91,1,36),
          new T.MeshBasicMaterial({color:0xd9faff,transparent:true,depthWrite:false}));
        ring.name="shoalRipple";
        ring.rotation.x=-Math.PI/2;
        ring.raycast=()=>{};
        ring.userData.skipWaterPass=true;
        scene.add(ring);
      }
      ring.position.copy(leader.p).setY(route.center.y+.28);
      ring.visible=true;
    }
    cycle=tick;
    if(!ring?.visible) return;
    ring.visible=age<1.2;
    ring.scale.setScalar(2+age*13);
    ring.material.opacity=.34*light*(1-age/1.2)**2;
  }
  return {meshes,add,ripple,
    begin(){for(const m of meshes.values()) m.count=0;},
    finish(){
      for(const m of meshes.values()) {
        m.visible=m.count>0;
        if(!m.visible) continue;
        m.instanceMatrix.needsUpdate=true;
        m.geometry.attributes.pose.needsUpdate=true;
      }
    },
    dispose(){
      for(const m of meshes.values()) {m.removeFromParent();m.geometry.dispose();m.dispose();}
      if(ring) {ring.removeFromParent();ring.geometry.dispose();ring.material.dispose();}
      meshes.clear();mat.dispose();
    }
  };
}
