import * as THREE from "three";

export function unpack(encoded, Type) {
  const raw=atob(encoded);
  const bytes=new Uint8Array(raw.length);
  for (let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
  return new Type(bytes.buffer);
}

export function staticModel(data, maps) {
  const group=new THREE.Group();
  for (const part of data.groups) {
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute("position",new THREE.BufferAttribute(unpack(part.xyz,Float32Array),3));
    geometry.setAttribute("uv",new THREE.BufferAttribute(unpack(part.uv,Float32Array),2));
    geometry.setIndex(new THREE.BufferAttribute(unpack(part.indices,Uint32Array),1));
    if(part.color) {
      const color=new THREE.BufferAttribute(unpack(part.color,Uint8Array),4,true);
      const rgb=new THREE.Color();
      for(let i=0;i<color.count;i++){
        rgb.fromBufferAttribute(color,i).convertSRGBToLinear();
        color.setXYZ(i,rgb.r,rgb.g,rgb.b);
      }
      geometry.setAttribute("color",color);
    }
    const map=maps[part.material];
    const white=data.materials[part.material]?.whiteDiffuse;
    if (map) map.flipY=false;
    else if (!white) geometry.computeVertexNormals();
    const material=map || white ? new THREE.MeshBasicMaterial({
      map,side:THREE.DoubleSide,alphaTest:part.blend && !part.vertexAlpha ? .45 : 0,
      vertexColors:!!part.color,transparent:!!part.vertexAlpha,depthWrite:!part.vertexAlpha
    }) : new THREE.MeshNormalMaterial({side:THREE.DoubleSide});
    group.add(new THREE.Mesh(geometry,material));
  }
  const bounds=new THREE.Box3().setFromObject(group);
  const size=bounds.getSize(new THREE.Vector3());
  const scale=2/Math.max(size.x,size.y,size.z,.0001);
  group.scale.setScalar(scale);
  group.position.copy(bounds.getCenter(new THREE.Vector3())).multiplyScalar(-scale);
  return {group,size:size.multiplyScalar(scale)};
}

export function polBrowser(items, load) {
  const $=id=>document.getElementById(id);
  const list=$("polList"), search=$("polSearch");
  let current, matches;
  function update() {
    const index=matches.indexOf(current);
    list.selectedIndex=index;
    list.disabled=!matches.length;
    $("polCount").textContent=index<0 ? matches.length+" 个匹配" : (index+1)+" / "+matches.length;
    $("polPrev").disabled=$("polNext").disabled=!matches.length || (index===0 && matches.length===1);
  }
  function filter() {
    const term=search.value.trim().toLowerCase();
    matches=items.filter(i=>(i.archive+"/"+i.path).toLowerCase().includes(term));
    list.replaceChildren(...matches.map(i=>new Option(i.archive+" / "+i.path,i.pack+"-"+i.id)));
    update();
  }
  function choose(item) {
    if (!item) return;
    current=item;
    update();
    load(item);
  }
  list.onchange=()=>choose(matches[list.selectedIndex]);
  search.oninput=filter;
  search.onkeydown=e=>{if (e.key==="Enter") choose(matches[0]);};
  $("polPrev").onclick=()=>choose(matches.at(Math.max(list.selectedIndex,0)-1));
  $("polNext").onclick=()=>choose(matches[(list.selectedIndex+1)%matches.length]);
  return item=>{
    search.value="";
    filter();
    const match=item && items.find(i=>i.id===item.id && i.pack===item.pack);
    choose(match || current || items.find(i=>i.path.toLowerCase()==="weapon/jt13/jt13.pol") || items[0]);
  };
}
