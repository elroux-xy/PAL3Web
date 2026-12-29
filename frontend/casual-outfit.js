import * as T from "three";
import {idleAsset} from "/party-assets.js";
import {casualPreviewURL,expressionURL} from "/resources.js";
import {activeOutfit,outfitLabels,roleNames} from "/resource-profile.js";
import * as xuejianMotion from "./casual-xuejian.js";
import * as blueMotion from "./casual-motion.js";
import * as swimMotion from "./swim-motion.js";
import * as redMotion from "./casual-red.js";
import * as zixuanMotion from "./casual-zixuan.js";
import {studio} from "./hd-light.js";
const motions={"104":xuejianMotion,"105":blueMotion,"106":redMotion,"107":zixuanMotion};
const swims={"105":swimMotion,"106":swimMotion};
// Companions, props and untextured helpers keep their own motion tracks.
export function casualBodyIndex(role,clip,code,groups) {
  if(!motions[role]?.supportsCasual(clip,code)) return -1;
  if(!motions[role].bodyTrack) return groups.length===1?0:-1;
  const track=motions[role].bodyTrack(clip,code);
  return groups.findIndex(g=>clip.tracks[g.track]===track);
}

// The viewer owns a cancellable library. Field actors share one per form
// for this page, including the two embedded maps and immutable idle keys.
export async function loadCasual(role,url,signal,style="casual") {
  const motion=style==="swim"?swims[role]:motions[role];
  const asset=await idleAsset(role,signal,url);
  motion.checkCasualMesh(asset.geometry);
  const [atlas,surface]=await Promise.all([asset.embeddedMap(0),asset.embeddedMap(1)]);
  const expressions={};
  await Promise.all((role==="105"?["closed","hurt"]:["closed"]).map(async face=>{
    const image=new Image();
    image.src=expressionURL(role,face);
    await image.decode();
    expressions[face]=image;
  }));
  const fabric=new T.CanvasTexture(surface),faces=new Map();
  function faceMap(code) {
    const closed=code==="z18" || (role==="104" && code==="j30");
    const face=role==="105" && code==="z17"?"hurt":closed?"closed":"neutral";
    if(!faces.has(face)) {
      // L.TGA and B.TGA change only the face. Never repaint a texture
      // another actor (e.g. the companion waiting at Tianmen) is using.
      const canvas=face==="neutral"?atlas:atlas.cloneNode();
      if(canvas!==atlas) {
        const ctx=canvas.getContext("2d");
        ctx.drawImage(atlas,0,0);
        ctx.drawImage(expressions[face],atlas.width/2,atlas.height*5/8,atlas.width/2,atlas.height*3/8);
      }
      const texture=new T.CanvasTexture(canvas);
      texture.colorSpace=T.SRGBColorSpace;
      texture.anisotropy=4;
      faces.set(face,texture);
    }
    return faces.get(face);
  }
  function create(shade,field=false) {
    const geometry=asset.geometry.clone(),{material}=studio(role);
    geometry.userData.outfit=style;
    material.userData.party=role;
    if(motion.sheer) {
      // The wrap is last in the GLB so the opaque body writes depth first.
      material.defines.OUTFIT_ALPHA=1;
      material.transparent=true;
      material.forceSinglePass=true;
    }
    if(shade) material.color=material.uniforms.shade.value=shade;
    material.uniforms.surface.value=fabric;
    const {position,normal}=geometry.attributes;
    // Reuse the two frequent field samplers, including their head subdivision
    // stencils. Each writes into this actor's own geometry.
    const gaits=field && style==="swim" ? new WeakMap() : null;
    let current,sample,from,lastTick;
    function pose(clip,code,tick,sourceGroup,sourceIndex=0,blend=1) {
      // Respect the scene's distance budget and the script's held poses.
      if(current===clip && tick===lastTick && !from && blend===1) return;
      lastTick=tick;
      if(current!==clip) {
        if(current && blend<1) from=[position.array.slice(),normal.array.slice()];
        else from=null;
        sample=gaits?.get(clip);
        if(code==="c01") {
          sample=t=>{
            asset.sample(t/clip.hz,geometry);
            motion.breathe?.(geometry,t/clip.timeline.at(-1));
          };
        } else if(!sample) {
          if(!motion.casualMotion) throw Error("该外观只支持待机预览");
          // Bind from C01 even after a held or fallen pose. The swim head
          // needs the same group for welding, sampling and UVs. Red's
          // Z5023 and Z5024 put prop groups before the character.
          asset.sample(0,geometry);
          const input=style==="swim" && sourceGroup ? {...clip,sourceGroup,sourceIndex} : clip;
          sample=motion.casualMotion(geometry,input,code,field);
          if(code==="c02" || code==="c03") gaits?.set(clip,sample);
        }
        material.uniforms.atlas.value=faceMap(code);
        current=clip;
      }
      sample(tick);
      // Follow the explorer's short idle/walk/run crossfade only.
      if(blend>=1) from=null;
      if(from) for(const [i,attr] of [position,normal].entries()) {
        const out=attr.array,old=from[i];
        for(let j=0;j<out.length;j++) out[j]=old[j]+(out[j]-old[j])*blend;
      }
    }
    const grip=(position,time,i)=>sample?.grip?.(position,time,i);
    return {geometry,material,pose,grip,dispose(){geometry.dispose();material.dispose();}};
  }
  return {create,dispose(){
    for(const texture of faces.values()) texture.dispose();
    fabric.dispose();
    asset.geometry.dispose();
  }};
}

// Only request the optional GLB on the first eligible HD draw. Completion
// never touches a mesh: it may have changed action, form or scene by then.
const libraries=new Map();
export function fieldCasual(role,shade) {
  const style=activeOutfit(role);
  if(!style) return null;
  const url=casualPreviewURL(role,style);
  if(!url) return null;
  if(!libraries.has(url)) libraries.set(url,{});
  const entry=libraries.get(url);
  let actor,activeClip;
  function apply(mesh,clip,code,tick,sourceGroup,sourceIndex,blend) {
    if(!motions[role].supportsCasual(clip,code)) return false;
    if(style==="swim" && code!=="c01" && !sourceGroup?.uv) return false;
    if(!entry.library) {
      entry.loading??=loadCasual(role,url,AbortSignal.timeout?.(45000),style).then(result=>{entry.library=result;})
        .catch(error=>console.warn(roleNames[role]+outfitLabels[style]+"读取失败，本页沿用原高清模型",error));
      return false;
    }
    actor??=entry.library.create(shade,true);
    // A scripted fade temporarily owns a copy of the previous material.
    if(mesh.geometry!==actor.geometry && mesh.material.uniforms?.actorOpacity) return true;
    actor.pose(clip,code,tick,sourceGroup,sourceIndex,blend);
    activeClip=clip;
    if(mesh.geometry!==actor.geometry) {
      mesh.geometry=actor.geometry;
      mesh.material=actor.material;
    }
    return true;
  }
  // Cached actions share one outfit. Never adjust a socket using the
  // previous action's hands, or while the original body is on screen.
  function grip(mesh,clip,position,tick,hand) {
    if(activeClip===clip && mesh.geometry===actor.geometry) actor.grip(position,tick,hand);
  }
  return {style,apply,grip,dispose(){actor?.dispose();}};
}
