// Single-manifest PAL3Pack ZIPs. Refuse arbitrary attachments, multi-volume
// archives, encryption and unsupported operations before activating a pack.
const limit=256*1024;
const utf8=new TextDecoder("utf-8",{fatal:true});
function check(ok) {
  if(!ok) throw Error("请选择不超过 256 KiB 的 JSON 或仅含 manifest.json 的 PAL3Pack");
}
async function unzip(bytes) {
  const view=new DataView(bytes.buffer);
  const short=i=>view.getUint16(i,true),long=i=>view.getUint32(i,true);
  const end=bytes.length-22;
  check(end>=100 && long(end)===0x06054b50 && !short(end+20) && !long(end+4) &&
    short(end+8)===1 && short(end+10)===1);
  const dir=long(end+16);
  check(dir+long(end+12)===end && dir+59<=end && long(dir)===0x02014b50 &&
    !long(dir+42) && !short(dir+34) && short(dir+28)===13 && long(0)===0x04034b50 &&
    short(26)===13 && !(short(6)&1) && short(6)===short(dir+8) && short(8)===short(dir+10));
  for(const offset of [30,dir+46]) check(utf8.decode(bytes.subarray(offset,offset+13))==="manifest.json");
  const start=43+short(28),size=long(dir+20),raw=long(dir+24);
  check(start+size<=dir && raw<=limit && [0,8].includes(short(8)));
  let decoded=bytes.subarray(start,start+size);
  if(short(8)===8) {
    const stream=new Blob([decoded]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    decoded=new Uint8Array(raw);
    let count=0;
    const reader=stream.getReader();
    for(;;) {
      const {done,value}=await reader.read();
      if(done) break;
      if(count+value.length>raw) {await reader.cancel();check(false);}
      decoded.set(value,count);count+=value.length;
    }
    check(count===raw);
  }
  check(decoded.length===raw);
  let crc=-1;
  for(const byte of decoded) {
    crc^=byte;
    for(let n=0;n<8;n++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  check((~crc>>>0)===long(dir+16));
  return decoded;
}
export async function readManifest(file) {
  check(file.size<=limit && /\.(json|pal3pack)$/i.test(file.name));
  const bytes=new Uint8Array(await file.arrayBuffer());
  const decoded=/\.json$/i.test(file.name)?bytes:await unzip(bytes);
  return JSON.parse(utf8.decode(decoded));
}
