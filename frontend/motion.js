// GameBox records: uint32 tick followed by count * (int16 x, y, z, uint16 normal).
// Keep the samples in source vertex order. Several UV seams can share a position.
function unpack({ticks, count, samples}) {
  const binary = atob(samples);
  const bytes = new Uint8Array(binary.length);
  for (let i=0; i<bytes.length; i++) bytes[i]=binary.charCodeAt(i);
  const stride = 2 + count*4;
  if (bytes.length !== ticks.length*stride*2) throw Error("顶点动画数据长度错误");
  return {ticks, stride, values:new Int16Array(bytes.buffer)};
}

// PAL3 BattleMovement fades at 2.5/s and switches position at zero opacity.
// The MV3 contains only the swing. Hold its upright bookend poses in transit.
export function teleportMotion(clip) {
  const fade=Math.round(clip.hz/2.5);
  const start=2*fade, last=clip.timeline.at(-1), end=start+last;
  const timeline=[0,fade/2,fade,1.5*fade,...clip.timeline.map(t=>start+t),
    end+fade/2,end+fade,end+1.5*fade,end+2*fade];
  function phase(t) {
    const distance=Math.max(start-t,t-end,0);
    // The final MV3 pose differs slightly from the initial pose. Restore
    // the initial pose while invisible so the loop joins at home.
    const time=distance>fade ? 0 : Math.min(last,Math.max(0,t-start));
    return {time,home:distance>fade,inTransit:distance>0,opacity:Math.min(1,Math.abs(1-distance/fade)),
      label:t<start ? "闪现" : t>end ? "返回" : "横斩"};
  }
  return {timeline,duration:timeline.at(-1)+1,phase};
}

// Find the last key at or before the requested GameBox time.
export function keyAt(ticks, time) {
  let lo=0, hi=ticks.length;
  while (lo+1<hi) {
    const mid=(lo+hi)>>1;
    if (ticks[mid]<=time) lo=mid;
    else hi=mid;
  }
  return lo;
}

export function createClip(data) {
  const tracks=data.tracks.map(unpack);
  const timeline=[...new Set(tracks.flatMap(t=>t.ticks))].sort((a,b)=>a-b);
  // Some characters have samples past the header duration. Preserve those frames.
  const duration=Math.max(data.durationTicks,timeline.at(-1)+1);
  const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
  for (const {stride,values} of tracks) {
    for (let frame=0;frame<values.length;frame+=stride) {
      for (let i=frame+2;i<frame+stride;i+=4) {
        for (let axis=0;axis<3;axis++) {
          const n=values[i+axis];
          min[axis]=Math.min(min[axis],n);
          max[axis]=Math.max(max[axis],n);
        }
      }
    }
  }
  const bindings=data.groups.map(part=>({
    track:tracks[part.track], offsets:Uint32Array.from(part.source, index=>2+4*index)
  }));

  function sample(groupIndex, time, out) {
    const {track:{ticks,stride,values},offsets}=bindings[groupIndex];
    const k=keyAt(ticks,time), next=Math.min(k+1,ticks.length-1);
    const a=k*stride, b=next*stride;
    const mix=k===next ? 0 : Math.max(0,(time-ticks[k])/(ticks[next]-ticks[k]));
    for (let i=0,j=0;i<offsets.length;i++) {
      const pos=offsets[i];
      for (let axis=0;axis<3;axis++) {
        const p=values[a+pos+axis];
        out[j++]=p+(values[b+pos+axis]-p)*mix;
      }
    }
  }
  // UV seams (and some mirrored vertices) duplicate entire motion paths.
  // A single coincident pose is not enough to weld two moving parts together.
  function weldMap(groupIndex) {
    const {track:{ticks,stride,values},offsets}=bindings[groupIndex];
    const paths=new Map(),sources=new Map();
    return offsets.map(offset=>{
      if (!sources.has(offset)) {
        const path=[];
        for(let i=0;i<ticks.length;i++){
          const p=i*stride+offset;
          path.push(values[p],values[p+1],values[p+2]);
        }
        const key=path.join(",");
        if(!paths.has(key)) paths.set(key,paths.size);
        sources.set(offset,paths.get(key));
      }
      return sources.get(offset);
    });
  }
  return {timeline,duration,hz:data.ticksPerSecond,min,max,sample,weldMap,tracks};
}
