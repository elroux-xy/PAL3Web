import * as T from "three";
import {characterURL} from "./resources.js";

// Keep at most two maps per installed role. The pack supplies both images.
// A missing image leaves the original colour map or neutral surface in use.
const maps=new Map();
function layer(role,part,source) {
  const url=characterURL(role,"/"+part);
  if(maps.has(url)) return maps.get(url);
  const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");
  canvas.dataset.layer=url;
  canvas.width=canvas.height=1;
  if(source) {
    canvas.width=source.width;
    canvas.height=source.height;
    ctx.drawImage(source,0,0);
  } else {
    ctx.fillStyle="#ffde00";
    ctx.fillRect(0,0,1,1);
  }
  const map=new T.CanvasTexture(canvas);
  map.anisotropy=4;
  if(source) map.colorSpace=T.SRGBColorSpace;
  const image=new Image();
  image.onload=()=>{
    canvas.width=image.naturalWidth;
    canvas.height=image.naturalHeight;
    ctx.drawImage(image,0,0);
    // Resizing an uploaded texture needs a fresh GPU allocation.
    map.dispose();
    map.needsUpdate=true;
  };
  image.onerror=()=>maps.delete(url);
  maps.set(url,map);
  image.src=url;
  return map;
}
export function atlasMap(role,file,original) {
  // Preserve expression changes and alternate skins from the action clip.
  return file===role+".tga" ? layer(role,"atlas",original.image) : original;
}
export function surfaceMap(role) { return layer(role,"surface"); }
