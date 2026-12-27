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
    if(detailLevel==0.) return center.rgb;
    vec2 size=vec2(textureSize(base,0));
    // Fade before oblique or minified texels become unstable in motion.
    float fade=(1.-smoothstep(.85,2.6,length(fwidth(uv)*size)))*
               (1.-smoothstep(240.,780.,distance(point,cameraPosition)));
    if(fade<=0.) return center.rgb;
    vec2 stepUV=grain.xy/size;
    vec4 a=texture2D(base,uv+vec2(stepUV.x,0.)), b=texture2D(base,uv-vec2(stepUV.x,0.));
    vec4 c=texture2D(base,uv+vec2(0.,stepUV.y)), d=texture2D(base,uv-vec2(0.,stepUV.y));
    if(cutout) fade*=smoothstep(.48,.95,min(min(a.a,b.a),min(c.a,d.a)));
    vec3 high=center.rgb-.25*(a+b+c+d).rgb;
    float gain=dot(high,vec3(.299,.587,.114));
    return clamp(center.rgb*(1.+clamp(gain*1.8,-.14,.14)*grain.z*detailLevel*fade),0.,1.);
  }`;

// Named samples override inference. Most retail rooms and dungeons instead
// use opaque numeric atlases. Measure the mapped area of the POL batch:
// many tiny triangles on a prop must not outweigh a broad wall or floor.
const masonry=[1.12,1.12,.46],plaster=[1,1,.32],bamboo=[.78,1.38,.49];
const kinds=new Map(Object.entries({rock,paving,earth,timber,leaf,tile,masonry,plaster,bamboo})
  .map(([kind,weights])=>[weights,kind]));
const natural=/^(rock|shi|shitou|yan|yashi|po|shan|shanya|shanpo|yanbi|hean)([-_ ]|\d|$)/;
const building=/(minju|kezhan|fangjian|dadian|chengqiang|chenqiang|jianzhu|yaopu|jiudian|wujige|pailou|dianfang|xiaowu|dianpu|jitan|taizi|syaota)/;
const fragile=/(qiao|tai?jie|louti|tizi|futi|teng|lian|men|chuang|shugan|shuzhi|shenzi|suodao|langan|jiazi|zhuzi|deng|shenxiang|guang|jiguan|longwei)/;
const dynamic=/^(w\d{4}|\^|pobu|shui|water|river|sea|huoyan|rongyan|lava|yanwu|smoke|yun|sky|light|guang|yingzi|mofazhen|fazhen|huo[-_\d]|donghua|texanim|m26-0[156]$)/;

function measured(geometry) {
  const {index,attributes:{position,uv}}=geometry;
  const p=position.array,t=uv.array,ids=index.array;
  let area=0,large=0,floor=0,wall=0,repeat=0;
  for(let i=0;i<ids.length;i+=3) {
    const a=ids[i],b=ids[i+1],c=ids[i+2];
    const x=p[b*3]-p[a*3],y=p[b*3+1]-p[a*3+1],z=p[b*3+2]-p[a*3+2];
    const u=p[c*3]-p[a*3],v=p[c*3+1]-p[a*3+1],w=p[c*3+2]-p[a*3+2];
    const ny=z*u-x*w,s=Math.sqrt((y*w-z*v)**2+ny*ny+(x*v-y*u)**2)/2;
    area+=s;
    if(s<125) continue;
    const du=t[b*2]-t[a*2],dv=t[b*2+1]-t[a*2+1];
    const dx=t[c*2]-t[a*2],dy=t[c*2+1]-t[a*2+1];
    if(Math.abs(du*dy-dv*dx)<.0001) continue;
    large+=s;
    if(Math.max(Math.abs(du),Math.abs(dv),Math.abs(dx),Math.abs(dy))>1.01) repeat+=s;
    if(Math.abs(ny)>1.72*s) floor+=s;
    if(Math.abs(ny)<.48*s) wall+=s;
  }
  if(!(large>=2400 && large>=area*.54)) return;
  return {floor:floor>large*.65,wall:wall>large*.65,tiled:repeat>large*.18,broad:large>=12000};
}

function classify(info,name,mesh,wood) {
  if(!name || dynamic.test(name)) return;
  const known=finish(info,name);
  if(mesh.material.uniforms.cutout.value) {
    if(known===leaf || wood || /^(kuoyeshu|ye(zi)?|shu|yinkesong|tieshu|songshu|zhuzi|zhuye|s[12])([-_]|\d|$)/.test(name)) return leaf;
    return;
  }
  if(known) return known;
  if(/^(qiaoban|muqiao|muban|mutou|shugan|mu|wood)([-_]|\d|$)/.test(name)) return timber;
  if(/^(zhu|zhugan|zhulin|zhuzi)([-_]|\d|$)/.test(name)) return bamboo;
  if(/^(lu|dalu|shilu|diban|dizhuan|taijie|dimian)([-_]|\d|$)/.test(name)) return paving;
  if(/^(cao|caodi|di|ni|tu|tudi|tantu|shidi)([-_]|\d|$)/.test(name)) return earth;
  if(natural.test(name)) return rock;
  if(/^(wa|wading|wuyan|wuding|wuwa)([-_]|\d|$)/.test(name)) return tile;
  if(/(chuang|men|huaping|biane|zhaopai|shuhua|deng|shenxiang|zihua|zhuo|yizi)/.test(name)) return;
  const shape=measured(mesh.geometry);
  if(!shape) return;
  if(shape.floor) return info.indoor || !info.maze?paving:earth;
  if(shape.wall) return info.indoor?plaster:masonry;
  if(!shape.tiled && !shape.broad) return;
  if(info.maze && !fragile.test(name)) return rock;
  if(building.test(name)) return tile;
  return plaster;
}

export function fieldSurfaces(main,info,names,revision,data) {
  const level={value:0},candidates=new Map();
  const stats={groups:0,kinds:{},candidates:0,edges:0,buildings:0,bytes:0,hit:false};
  const {layers,exits,mechanisms}=data;
  main.children.forEach((mesh,i)=>{
    const m=mesh.material,group=data.groups[i],name=names[i].trim();
    if(!m.uniforms?.base?.value || m.transparent || !mesh.visible || m.defines.PAL_WATER ||
       m.defines.PAL_POND || data.water.includes(group.material) || data.materials[group.material]?.whiteDiffuse ||
       !mesh.geometry.index || !mesh.geometry.attributes.uv) return;
    const type=classify(info,name,mesh,group.wood);
    if(!type) return;
    m.defines.PAL_SURFACE=1;
    m.uniforms.detailLevel=level;
    m.uniforms.grain={value:new T.Vector3(...type)};
    // The progressive preview may already have compiled this material.
    m.needsUpdate=true;
    const key=kinds.get(type);
    stats.kinds[key]=(stats.kinds[key]??0)+1;
    stats.groups++;
    if(m.side!==T.DoubleSide || m.uniforms.cutout.value || group.wood || type===leaf ||
       type===timber || type===bamboo || fragile.test(name)) return;
    // Stronger curvature is reserved for natural folds. Only soften
    // broad structural spans in buildings, never props or indoor furniture.
    const land=type===rock || type===earth || info.maze && (type===paving || type===masonry) ||
      info.city==="Q08" && name==="dimian-2";
    if(!info.indoor && land) candidates.set(mesh,"land");
    else if(type===tile || type===masonry || type===plaster || building.test(name)) candidates.set(mesh,"building");
  });
  stats.candidates=candidates.size;
  // Include successful bindings in the key in case a prior texture load failed.
  const signature=main.children.map(m=>candidates.get(m)?.[0]??"-").join("");
  let mode="off",model;
  function dispose() {
    model?.dispose();
    model=null;
    mode="off";
    Object.assign(stats,{edges:0,buildings:0,bytes:0,hit:false});
  }
  function prepare(renderer) {
    const load=pressure(renderer),detail=graphics("surface"),quality=graphics("relief");
    level.value=detail==="off" || load>=3?0:detail==="light" || load>=1?.55:1;
    const next=!candidates.size || quality==="off" || load>=2?"off":
      smallDevice || load>0?"light":quality;
    if(next===mode) return;
    dispose();
    mode=next;
    if(mode==="off") return;
    try {
      model=terrainRelief(main,candidates,revision+"#"+signature,mode,{layers,exits,mechanisms});
      if(model) Object.assign(stats,{edges:model.edges,buildings:model.buildings,bytes:model.bytes,hit:model.hit});
    } catch(error) {
      console.warn("地形细化不可用，沿用原网格",error);
    }
  }
  return {prepare,dispose,stats};
}
