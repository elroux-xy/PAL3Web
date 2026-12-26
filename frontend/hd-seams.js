// The forehead underneath the bangs is an open patch just behind the
// hair. Recess its hidden upper rim so the curved fringe clears it.
export function forehead(geo,weld){
  const uv=geo.attributes.uv,rim=[];
  let center;
  for(let i=0;i<uv.count;i++){
    const x=uv.getX(i)*256,y=(1-uv.getY(i))*256;
    if(x>173 && x<231 && y>=178 && y<183) rim.push(3*weld[i]);
    if(Math.abs(x-200)<4 && Math.abs(y-255)<2) center=3*weld[i];
  }
  return base=>{
    if(center==null) return;
    for(const p of rim) for(let j=0;j<3;j++)
      base[p+j]+=.078*(base[center+j]-base[p+j]);
  };
}

// The collar and hanging sleeves share the same UVs across both outfits.
// Select tips by their seams, since the soles reuse part of the sleeve atlas.
// Apply one weight per welded point to keep both sides of a seam together.
export function prepareLongkui({inputs,points,uv,triangles}){
  const weights=new Array(inputs.length).fill(1),tips=new Set();
  points.forEach((p,i)=>{
    const u=256*uv[2*i],v=256*(1-uv[2*i+1]);
    if((u>127 && u<142 && v>183 && v<226) ||
       (u>236 && u<239 && v>121 && v<123))
      weights[p]=.16;
    if(Math.hypot(u-188.91,v-116.4)<.2 || Math.hypot(u-188.75,v-118.57)<.2)
      tips.add(p);
  });
  if(!tips.size) return;
  for(let i=0;i<triangles.length;i+=3){
    const face=[points[triangles[i]],points[triangles[i+1]],points[triangles[i+2]]];
    if(face.some(p=>tips.has(p))) for(const p of face) weights[p]=tips.has(p) ? .045 : .34;
  }
  return weights;
}
