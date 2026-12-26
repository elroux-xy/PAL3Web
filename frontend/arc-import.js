import {convertArc} from "./arc-save.js";
import {SaveError} from "./saves.js";

export function localArchives(files) {
  const archives=files.filter(f=>/\.arc$/i.test(f.name));
  const photos=files.filter(f=>/\.(jpe?g|png|bmp)$/i.test(f.name));
  if (!archives.length || archives.length+photos.length!==files.length)
    throw new SaveError("请选择一个 JSON 存档，或选择 ARC 和可选截图");
  return archives.map(file=>{
    const stem=file.name.slice(0,-4).toLowerCase(),slot=/^pal(\d{1,3})$/.exec(stem);
    const image=key=>photos.filter(p=>p.name.replace(/\.[^.]+$/,"").toLowerCase()===key);
    let matches=image(stem);
    if (!matches.length && slot) matches=image("pal3_"+slot[1].padStart(4,"0"));
    if (!matches.length && archives.length===1 && photos.length===1) matches=photos;
    return {name:file.name,size:file.size,modified:file.lastModified,read:()=>file.arrayBuffer(),
      shot:matches.length===1?()=>matches[0]:null};
  });
}

async function thumbnail(item) {
  const canvas=document.createElement("canvas");
  canvas.width=144;canvas.height=108;
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#092f35";ctx.fillRect(0,0,144,108);
  if (item.shot) {
    let url;
    try {
      const blob=await item.shot();
      if (blob.size>5*1024**2) throw Error();
      const img=new Image();
      url=URL.createObjectURL(blob);
      img.src=url;
      await img.decode();
      if (!img.naturalWidth || img.naturalWidth*img.naturalHeight>16000000) throw Error();
      // The retail 64x64 JPEG contains a squeezed 4:3 viewport.
      ctx.drawImage(img,0,0,144,108);
      return {shot:canvas.toDataURL("image/jpeg",.8)};
    } catch { /* The preview is optional. */ }
    finally {if (url) URL.revokeObjectURL(url);}
  }
  ctx.textAlign="center";
  ctx.fillStyle="#e4c488";ctx.font="bold 21px serif";ctx.fillText("PAL3",72,52);
  ctx.fillStyle="#acd6c8";ctx.font="14px sans-serif";ctx.fillText("无截图",72,77);
  return {shot:canvas.toDataURL("image/jpeg",.7),warning:item.shot?"截图不可读，已使用占位图":""};
}

export async function readArchive(item,context,validate) {
  if (item.size>16*1024**2) throw new SaveError("ARC 过大，最多 16 MiB");
  try {
    const save=await convertArc(await item.read(),context);
    const {shot,warning}=await thumbnail(item);
    save.shot=shot;
    save.savedAt=item.modified||Date.now();
    validate(save);
    return {save,warning,name:item.name};
  } catch (e) {
    if (e instanceof SaveError) throw e;
    throw new SaveError(e instanceof RangeError?"ARC 数据被截断":"读取失败，请检查本传版本和网络");
  }
}
