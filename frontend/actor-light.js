import {Color,LinearSRGBColorSpace} from "three";

// PAL3 field models already have painted shading. Use the LGT lights as
// linear fill, preserving the HD shader's self-shadow and highlights.
const tints={
  "Q14/Q14":0x9c91f7,"Q13/Q13":0x81b5eb,"Q13/Q13A":0x73a1f8,
  "Q07/Q07A":0xe58972,"M06/4":0xb59cdf
};

export function actorLight(info,lights,enabled) {
  const {primary=[],lamps=[]}=lights??{};
  const [key,fill=[0,0,0]]=primary;
  const base=new Color();
  const dusk=info.city==="Q07" && info.code==="Q07A";
  const night=info.night && !dusk;
  const ceiling=night ? .62 : 1;
  if (key) {
    const channel=i=>Math.min(ceiling,.21+.8*(key[i]+.18*fill[i]));
    base.setRGB(channel(0),channel(1),channel(2));
  } else base.setScalar(night ? .45 : info.indoor ? .8 : 1);
  // LGT also includes bake lights. Temper the fill in tinted scenes where
  // unbounded white lights alone would turn night into daylight.
  const tint=tints[info.city+"/"+info.code];
  if (tint) {
    const color=new Color().setHex(tint,LinearSRGBColorSpace);
    base.multiply(color.lerp(new Color(),.32));
  } else if (night) base.multiply(new Color(.68,.77,1));

  return ({root,shade})=>{
    if (!enabled.value) return shade.setScalar(1);
    shade.copy(base);
    const {x,y,z}=root.position;
    // Sample around the torso. Bound local contributions, including duplicate
    // bake lights and overbright emitters, without switching abruptly at range.
    let r=0,g=0,b=0;
    for (const lamp of lamps) {
      const {pos,rgb,start,end}=lamp;
      const d2=(pos[0]-x)**2+(pos[1]-y-30)**2+(pos[2]-z)**2;
      if (d2>=end*end) continue;
      const f=Math.min(1,(end-Math.sqrt(d2))/(end-start));
      const weight=f*f*(3-2*f)*.32;
      r=Math.max(r,rgb[0]*weight);
      g=Math.max(g,rgb[1]*weight);
      b=Math.max(b,rgb[2]*weight);
    }
    shade.r+=Math.min(r,.55)*(1-base.r);
    shade.g+=Math.min(g,.55)*(1-base.g);
    shade.b+=Math.min(b,.55)*(1-base.b);
  };
}
