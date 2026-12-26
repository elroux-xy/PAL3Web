// WebGL cube order +X,-X,+Y,-Y,+Z,-Z. Each pair is traversed left to
// right (horizontal edge) or top to bottom (vertical edge) in texture space.
const seams=[
  [0,"L",4,"R"],[0,"R",5,"L"],[0,"T",2,"R",true],[0,"B",3,"R"],
  [1,"L",5,"R"],[1,"R",4,"L"],[1,"T",2,"L"],[1,"B",3,"L",true],
  [4,"T",2,"B"],[4,"B",3,"T"],[5,"T",2,"T",true],[5,"B",3,"B",true]
];

export function skyFaces([left,right,up,down,back,front],sky) {
  const size=left.width,last=size-1;
  // In PAL3 dn is the zenith. The first set also rotates its nadir.
  const faces=[right,left,down,up,back,front].map((image,i)=>{
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=size;
    const ctx=canvas.getContext("2d");
    if (sky===1 && i===3) {
      ctx.translate(size,size);
      ctx.rotate(Math.PI);
    }
    ctx.drawImage(image,0,0);
    const pixels=ctx.getImageData(0,0,size,size);
    return {ctx,pixels,source:pixels.data.slice(),weight:new Float32Array(size*size)};
  });
  function index(side,i,d) {
    if (side==="L") return i*size+d;
    if (side==="R") return i*size+last-d;
    return (side==="T"?d:last-d)*size+i;
  }
  // Sample immutable inputs on both sides. At a corner all three faces
  // contribute equally. Only the smooth underside of sky 01 needs a wide band.
  function mix(a,p,b,q,w) {
    const total=1+(a.weight[p]+=w);
    for (let k=0;k<3;k++) {
      const pos=4*p+k;
      a.pixels.data[pos]+=(b.source[4*q+k]-a.pixels.data[pos])*w/total;
    }
  }
  for (const [a,edgeA,b,edgeB,reverse] of seams) {
    const width=Math.max(2,Math.round(size*(sky===1 && b===3 ? .14 : .025)));
    for (let d=0;d<width;d++) {
      const f=d/width,w=1-f*f*(3-2*f);
      for (let i=0;i<size;i++) {
        const p=index(edgeA,i,d),q=index(edgeB,reverse?last-i:i,d);
        mix(faces[a],p,faces[b],q,w);
        mix(faces[b],q,faces[a],p,w);
      }
    }
  }
  // At band intersections the two sides can have different third neighbours.
  // Pin the border texels after blending, leaving the three-way corners intact.
  for (const [a,edgeA,b,edgeB,reverse] of seams) {
    const left=faces[a].pixels.data,right=faces[b].pixels.data;
    for (let i=1;i<last;i++) {
      const p=index(edgeA,i,0)*4,q=index(edgeB,reverse?last-i:i,0)*4;
      for (let k=0;k<3;k++) left[p+k]=right[q+k]=(left[p+k]+right[q+k])*.5;
    }
  }
  return faces.map(({ctx,pixels})=>{
    ctx.putImageData(pixels,0,0);
    return ctx.canvas;
  });
}
