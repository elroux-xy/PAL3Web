import {originalURL,casualPreviewURL} from "./resources.js";
import {packages as initial,roleNames,outfitKeys,outfitStyles,outfitLabels,compact,selection,resolvePacks,modelKey,saveProfile} from "./resource-profile.js";

function add(parent,tag,text) {
  const node=document.createElement(tag);
  if(text!=null) node.textContent=text;
  parent.append(node);
  return node;
}
function toggle(parent,label,value,change) {
  const wrap=add(parent,"label"),input=add(wrap,"input");
  input.type="checkbox";
  input.checked=value;
  input.onchange=()=>change(input.checked);
  wrap.append(label);
  return input;
}
// Settings may reflect a new server revision while the running game still
// owns the previous page's geometry. Do not mutate its selection in place.
let latest;
export function manageResources(dialog) {
  let packages=latest?.packages??initial;
  const file=dialog.querySelector("[data-zip]"),install=dialog.querySelector("[data-install]");
  const remove=dialog.querySelector("[data-uninstall]"),result=dialog.querySelector("[data-result]");
  const close=dialog.querySelector("[data-close]");
  let busy=false;
  const master=dialog.querySelector("[data-quality-master]");
  const list=dialog.querySelector("[data-list]");
  const message=dialog.querySelector("[role=status]");
  const save=dialog.querySelector("[data-save]"),reload=dialog.querySelector("[data-refresh]");
  const draft=Object.fromEntries(packages.map(p=>[p.id,selection(p)]));
  const warning="设置只保存在当前浏览器。刷新会结束当前游戏，请先存档。";
  let saved=false;
  try {master.checked=localStorage.getItem(modelKey)==="hd";} catch {master.checked=false;}
  close.onclick=()=>dialog.close();
  dialog.oncancel=event=>{if(busy) event.preventDefault();};
  result.textContent=latest?"服务端已变更，请保存设置并刷新页面。":"";
  function transfer(zip) {
    if(zip?.size>256*1024*1024) {
      result.textContent="ZIP 不能超过 256 MiB。";
      return;
    }
    if(busy) return;
    const updating=packages.some(p=>p.installed);
    if(!zip && !confirm("卸载服务端整合包？所有设备刷新后将恢复手动安装的模型或默认资源。")) return;
    if(zip && updating && !confirm("更新服务端整合包？所有设备刷新后将使用新版本。")) return;
    const xhr=new XMLHttpRequest();
    xhr.open(zip?"POST":"DELETE","/api/hd-install");
    xhr.setRequestHeader("X-PAL3-Import","1");
    if(zip) xhr.setRequestHeader("Content-Type","application/zip");
    xhr.responseType="json";
    xhr.upload.onprogress=e=>{
      if(e.lengthComputable) result.textContent=e.loaded===e.total?"正在校验模型和贴图…":
        "正在上传 "+Math.floor(100*e.loaded/e.total)+"%";
    };
    xhr.onloadend=()=>{
      busy=false;
      dialog.querySelector(".rpBody").inert=false;
      close.disabled=save.disabled=reload.disabled=false;
      if(xhr.status!==200 || !Array.isArray(xhr.response?.packages)) {
        result.textContent=xhr.response?.detail??"操作未完成，请检查网络和服务端状态后刷新。";
        return;
      }
      latest=xhr.response;
      packages=latest.packages;
      for(const pack of packages) {
        draft[pack.id]??=selection(pack);
        if(pack.installed && !updating) {
          draft[pack.id].enabled=true;
          draft[pack.id].excluded=[];
          master.checked=true;
        }
      }
      change();
      result.textContent=(zip?updating?"已更新":"已导入":"已卸载")+"。请保存设置并刷新页面，其他设备刷新后生效。";
    };
    busy=true;
    dialog.querySelector(".rpBody").inert=true;
    close.disabled=save.disabled=reload.disabled=true;
    result.textContent=zip?"正在上传…":"正在卸载…";
    xhr.send(zip);
  }
  install.onclick=()=>file.click();
  file.onchange=()=>{
    const zip=file.files[0];
    file.value="";
    if(zip) transfer(zip);
  };
  remove.onclick=()=>transfer(null);
  function draw() {
    remove.hidden=!packages.some(p=>p.installed);
    install.textContent=remove.hidden?"导入整合包":"更新整合包";
    list.replaceChildren();
    const winners=resolvePacks(packages,draft);
    const hasParty=Object.keys(roleNames).some(r=>winners.has("character/"+r));
    master.disabled=!hasParty;
    if(!hasParty) master.checked=false;
    if(!packages.length) add(list,"p","当前使用原版角色。可导入高精度模型与外观整合包。");
    for(const pack of packages) {
      const card=add(list,"div");
      card.className="rpCard";
      card.dataset.pack=pack.id;
      if(pack.invalid) {
        add(card,"strong",pack.id+" · 暂不可用");
        add(card,"p","请检查目录、清单和本传版本。");
        continue;
      }
      const selected=draft[pack.id];
      const title=add(card,"div");
      title.className="rpName";
      toggle(title,pack.title,selected.enabled,value=>{
        selected.enabled=value;
        if(value && Object.keys(pack.assets).some(k=>k.startsWith("character/"))) master.checked=true;
        change();
      }).disabled=!Object.keys(pack.assets).length;
      add(title,"small",(pack.installed?"网页安装":"本地")+" · v"+pack.version+" · "+(pack.size/1048576).toFixed(1)+" MiB");
      if(pack.description) add(card,"p",pack.description);
      const count=Object.keys(pack.assets).length;
      const active=Object.keys(pack.assets).filter(k=>winners.get(k)===pack.assets[k] &&
        (master.checked || !k.startsWith("character/"))).length;
      add(card,"p",active+" / "+count+" 项生效"+(pack.skipped?" · 已跳过 "+pack.skipped+" 项缺失或无效资源":""));
      const roles=Object.keys(roleNames).filter(id=>Object.hasOwn(pack.assets,"character/"+id));
      if(!roles.length) continue;
      const items=add(card,"div");
      items.className="rpRoles";
      for(const id of roles) {
        const row=add(items,"div");
        const input=toggle(row,roleNames[id],!selected.excluded.includes(id),checked=>{
          selected.excluded=selected.excluded.filter(r=>r!==id);
          if(!checked) selected.excluded.push(id);
          else master.checked=true;
          change();
        });
        input.disabled=!selected.enabled;
        input.dataset.role=id;
        const link=add(row,"a","GLB ↓");
        const route=pack.assets["character/"+id];
        link.href=latest?"/api/"+route:originalURL(route);
        link.download=pack.id+"-"+id+".glb";
        link.setAttribute("aria-label","下载"+roleNames[id]+"待机模型");
      }
      if(!pack.builtin) continue;
      let hasOutfits=false;
      for(const id of roles) {
        if(!outfitKeys[id]) continue;
        // Installation changes the server catalog before this page can reload.
        const choices=outfitStyles[id].filter(style=>latest?.styles ?
          latest.styles[id]?.includes(style) : casualPreviewURL(id,style));
        if(!choices.length) continue;
        hasOutfits=true;
        const row=add(card,"label",roleNames[id]+"外观");
        row.className="rpOutfit";
        const select=add(row,"select");
        select.dataset.outfit=id;
        select.add(new Option("原始高精度模型","default"));
        for(const value of choices) {
          const label=outfitStyles[id].length===1?outfitLabels[value]+"高精度模型":outfitLabels[value];
          select.add(new Option(label,value,false,selected[outfitKeys[id]]===value));
        }
        select.disabled=winners.get("character/"+id)!==pack.assets["character/"+id];
        select.onchange=()=>{
          selected[outfitKeys[id]]=select.value;
          master.checked=true;
          change();
        };
        if(select.disabled) add(card,"p","启用本包的"+roleNames[id]+"并使其生效后可选外观。");
      }
      if(hasOutfits) add(card,"p","外观用于「开始游戏」和「场景漫游」。游戏内战斗中，龙葵使用红龙葵外观。");
    }
  }
  function change() {
    saved=false;
    message.textContent=warning;
    reload.hidden=true;
    draw();
  }
  master.onchange=change;
  for(const button of dialog.querySelectorAll("[data-preset]")) {
    const preset=button.dataset.preset;
    if(preset==="device") button.textContent=compact?"移动推荐":"桌面推荐";
    button.onclick=()=>{
      master.checked=preset!=="original";
      for(const p of packages) {
        draft[p.id].enabled=preset==="all" || preset==="device" && (p.builtin || !compact);
        draft[p.id].excluded=[];
      }
      change();
    };
  }
  save.onclick=()=>{
    try {
      saveProfile(draft,master.checked);
      saved=true;
      message.textContent="已保存。下次刷新生效，当前游戏可继续。";
      reload.hidden=false;
    } catch {message.textContent="浏览器无法保存设置，请检查本地存储权限。";}
  };
  reload.onclick=()=>{if(saved) location.reload();};
  change();
  dialog.showModal();
}
