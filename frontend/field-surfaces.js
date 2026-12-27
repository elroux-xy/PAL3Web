import * as T from "three";
import {graphics,smallDevice} from "./graphics.js";
import {pressure} from "./render-scale.js";
import {terrainRelief} from "./terrain-relief.js";

// Channel weights describe a footprint in original texels, not another
// albedo or normal map. Shading, LGT and per-vertex colour remain downstream.
const rock=[1.35,1.35,.78],paving=[1.1,1.1,.68],earth=[1.45,1.45,.54];
const timber=[.65,1.55,.62],leaf=[1,1,.38],tile=[1.3,.85,.6];
function finish({city,code},name) {
  if(city==="M01" && code==="1") {
    if(/^m02_1_(19|4[1-5]|49|55|57)$/.test(name)) return rock;
    if(/^m02_1_(2[235-9]|3\d|40|47|48|5[23468])$/.test(name)) return earth;
    if(name==="m02_1_10") return timber;
    if(["s1","s2","m02_1_07"].includes(name)) return leaf;
  }
  if(city==="Q08" && /^Q08[FP]?$/.test(code)) {
    if(name==="rock-02") return rock;
    if(/^(dimian-[1235678]|lu(-x)?)$/.test(name)) return paving;
    if(["dadian-a","dadian-b","dadian-f","dizifangjian-b"].includes(name)) return tile;
    if(name==="yinkesong") return leaf;
  }
  if(city!=="Q01") return;
  if(/^XN0[12]A?$/.test(code)) {
    if(/^(q01xn01-[12]|q01xn02-3)$/.test(name)) return timber;
    if(name==="q01xn01-4") return leaf;
  }
  if(!/^[BX]A?$/.test(code)) return;
  if(/^(dalu_[12]|d-([1-6]|10|11)|ti|jie|lu-[24](-[1-7])?)$/.test(name)) return paving;
  if(/^(di-[123]|cao(-[234])?)$/.test(name)) return earth;
  if(/^(po-[134]|d-7)$/.test(name)) return rock;
  if(/^(hminju-b2?|xiaoyaokezhan-e)$/.test(name)) return tile;
  if(/^(qiaoban|muqiao|zhu|xiaoyaokezhan-d)$/.test(name)) return timber;
  if(["zhuzi","shu-1"].includes(name)) return leaf;
}

export const surfaceShader=`
  uniform vec3 grain;
  uniform float detailLevel;
  vec3 detail(vec4 center,vec2 uv,vec3 point) {
    vec2 size=vec2(textureSize(base,0));
    // Fade before oblique or minified texels become unstable in motion.
    float fade=(1.-smoothstep(.85,2.6,length(fwidth(uv)*size)))*
               (1.-smoothstep(240.,780.,distance(point,cameraPosition)));
    if(detailLevel==0. || fade<=0.) return center.rgb;
    vec2 stepUV=grain.xy/size;
    vec4 a=texture2D(base,uv+vec2(stepUV.x,0.)), b=texture2D(base,uv-vec2(stepUV.x,0.));
    vec4 c=texture2D(base,uv+vec2(0.,stepUV.y)), d=texture2D(base,uv-vec2(0.,stepUV.y));
    if(cutout) fade*=smoothstep(.48,.95,min(min(a.a,b.a),min(c.a,d.a)));
    vec3 high=center.rgb-.25*(a+b+c+d).rgb;
    float gain=dot(high,vec3(.299,.587,.114));
    return clamp(center.rgb*(1.+clamp(gain*1.8,-.14,.14)*grain.z*detailLevel*fade),0.,1.);
  }`;

export function fieldSurfaces(main,info,names,revision,layers) {
  const level={value:0},candidates=[];
  const stats={groups:0,edges:0,bytes:0,hit:false};
  main.children.forEach((mesh,i)=>{
    const type=finish(info,names[i]),m=mesh.material;
    if(!type || !m.uniforms?.base?.value || m.transparent || m.defines.PAL_WATER ||
       m.defines.PAL_POND || m.uniforms.cutout.value && type!==leaf) return;
    m.defines.PAL_SURFACE=1;
    m.uniforms.detailLevel=level;
    m.uniforms.grain={value:new T.Vector3(...type)};
    const bishan=info.city==="M01" && (type===rock || /^m02_1_(22|47|52)$/.test(names[i]));
    const shushan=info.city==="Q08" && /^(rock-02|dimian-2|dadian-[abf])$/.test(names[i]);
    if((bishan || shushan) && m.side===T.DoubleSide) candidates.push(mesh);
    stats.groups++;
  });
  let mode="off",model;
  function dispose() {
    model?.dispose();
    model=null;
    mode="off";
    Object.assign(stats,{edges:0,bytes:0,hit:false});
  }
  function prepare(renderer) {
    const load=pressure(renderer),detail=graphics("surface"),quality=graphics("relief");
    level.value=detail==="off" || load>=3?0:detail==="light" || load>=1?.55:1;
    const next=!candidates.length || quality==="off" || load>=2?"off":
      smallDevice || load>0?"light":quality;
    if(next===mode) return;
    dispose();
    mode=next;
    if(mode==="off") return;
    try {
      model=terrainRelief(main,candidates,revision,mode,layers);
      if(model) Object.assign(stats,{edges:model.edges,bytes:model.bytes,hit:model.hit});
    } catch(error) {
      console.warn("地形细化不可用，沿用原网格",error);
    }
  }
  return {prepare,dispose,stats};
}
