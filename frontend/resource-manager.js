import {originalURL} from "./resources.js";
import {packages,roleNames,compact,selection,resolvePacks,modelKey,saveProfile} from "./resource-profile.js";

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
export function manageResources(dialog) {
  const master=dialog.querySelector("[data-quality-master]");
  const list=dialog.querySelector("[data-list]");
  const message=dialog.querySelector("[role=status]");
  const save=dialog.querySelector("[data-save]"),reload=dialog.querySelector("[data-refresh]");
  const draft=Object.fromEntries(packages.map(p=>[p.id,selection(p)]));
  const warning="设置只保存在当前浏览器。刷新会结束当前游戏，请先存档。";
  let saved=false;
  try {master.checked=localStorage.getItem(modelKey)==="hd";} catch {master.checked=false;}
  dialog.querySelector("[data-close]").onclick=()=>dialog.close();
  function draw() {
    list.replaceChildren();
    const winners=resolvePacks(packages,draft);
    const hasParty=Object.keys(roleNames).some(r=>winners.has("character/"+r));
    master.disabled=!hasParty;
    if(!hasParty) master.checked=false;
    if(!packages.length) add(list,"p","当前使用原版角色。安装可选模型包时，将 resourcepacks 目录解压到服务端 server.py 旁，重启服务后刷新。");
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
      add(title,"small","本地"+" · v"+pack.version+" · "+(pack.size/1048576).toFixed(1)+" MiB");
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
        link.href=originalURL(pack.assets["character/"+id]);
        link.download=pack.id+"-"+id+".glb";
        link.setAttribute("aria-label","下载"+roleNames[id]+"待机模型");
      }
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
      for(const p of packages) draft[p.id]={
        enabled:preset==="all" || preset==="device" && (p.builtin || !compact),
        excluded:[]
      };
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
