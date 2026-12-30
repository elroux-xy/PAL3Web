import {localArchives,readArchive} from "./arc-import.js";
import {node,button} from "./native-ui.js";
import {slots,manualSlots as manual,isAuto,slotName as label,slotIndex,slotOptions,
  duration,inspectSlot,unchanged,storeSaves,exportSaves,importSaves,fileLimit,SaveError} from "./saves.js";

function describe(save) {
  if (!save) return "空记录";
  const time=save.savedAt?new Date(save.savedAt).toLocaleString():"旧版存档";
  return [save.scene?.stage??"菜单测试",duration(save.ms),save.state.money+" 文",time].join(" · ");
}
function download(text,name) {
  const url=URL.createObjectURL(new Blob([text],{type:"application/json"}));
  const a=node(document.body,"a");
  a.href=url;
  a.download="PAL3Web-"+name+"-"+new Date().toISOString().replace(/[:.]/g,"-")+".json";
  a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

export function saveManager(box,demo,initial,validate,close,arcContext) {
  box.setAttribute("role","dialog");
  box.setAttribute("aria-label","存档管理");
  const panel=node(box,"div","gArchivePanel");
  const head=node(panel,"div","gArchiveBar");
  node(head,"strong","",demo?"测试存档":"剧情存档");
  button(head,"关闭",close);
  const content=node(panel,"div");
  const status=node(panel,"div","gArchiveStatus");
  status.setAttribute("role","status");
  const inspect=i=>inspectSlot(demo,i,validate);
  const indexes=slots(demo);
  let index=initial??0;
  function fail(error) {
    status.textContent=error instanceof SaveError?error.message:"操作失败，请检查文件或浏览器存储权限";
    status.scrollIntoView({block:"nearest"});
  }
  function action(parent,text,fn) {
    return button(parent,text,()=>{try {fn();} catch(e) {fail(e);}});
  }
  function select(parent,name,values,selected,onchange) {
    const el=node(parent,"select");
    el.setAttribute("aria-label",name);
    slotOptions(el,values.map(i=>[i,label(i)]));
    el.value=selected;
    el.onchange=()=>{try {onchange(slotIndex(el.value));} catch(e) {fail(e);}};
    return el;
  }
  function preview(parent,name,save) {
    const line=node(parent,"div","gArchivePreview");
    if (save) {
      const img=node(line,"img");
      img.alt="";img.src=save.shot;
    }
    const text=node(line,"div");
    node(text,"strong","",name);
    node(text,"div","",describe(save));
    return line;
  }
  function confirm(changes,summary,cancel) {
    content.replaceChildren();
    status.textContent="";
    node(content,"strong","",summary);
    if (changes.length===1) {
      const {slot,save,name,warning}=changes[0];
      const pair=node(content,"div",slot.save?"gArchivePair":"");
      if (slot.save) preview(pair,"当前 · "+label(slot.index),slot.save);
      preview(pair,(name?name+" → ":"即将写入 · ")+label(slot.index),save);
      if (warning) node(content,"small","",warning);
    } else if (changes[0].name) {
      for (const {slot,save,name,warning} of changes) {
        const row=node(content,"div","gArchivePlan");
        node(row,"strong","",name+" → "+label(slot.index)+(slot.save?"（覆盖）":"（空位）"));
        node(row,"div","",describe(save));
        if (slot.save) node(row,"div","","原记录 · "+describe(slot.save));
        if (warning) node(row,"small","",warning);
      }
    } else node(content,"p","",changes.map(c=>label(c.slot.index)).join("、"));
    const bar=node(content,"div","gArchiveBar");
    button(bar,"取消",cancel).focus();
    action(bar,"确认写入",()=>{
      storeSaves(changes,validate);
      index=changes[0].slot.index;
      box.dataset.changed=String(index);
      home("已写入 "+changes.length+" 个存档。关闭后可选择读取。");
    });
  }
  function choose(entries) {
    content.replaceChildren();
    status.textContent="";
    const pair=node(content,"div","gArchivePair");
    const from=node(pair,"div"),to=node(pair,"div");
    const bar=node(from,"div","gArchiveBar");
    node(bar,"span","","文件中的记录");
    const foot=node(content,"div","gArchiveBar");
    button(foot,"返回",()=>home());
    let sourcePreview,submit;
    function source(i) {
      const {save}=entries.find(e=>e.index===i);
      sourcePreview?.remove();
      sourcePreview=preview(from,"导入预览",save);
      to.replaceChildren();
      const line=node(to,"div","gArchiveBar");
      node(line,"span","","写入位置");
      const info=node(to,"div");
      function target(j) {
        submit?.remove();
        info.replaceChildren();
        const slot=inspect(j);
        if (slot.blocked) return node(info,"p","",slot.blocked.message+"，请另选位置");
        preview(info,slot.recovered?"当前位置 · 使用备份":"当前位置",slot.save);
        submit=action(foot,"导入此记录",()=>confirm([{slot,save}],slot.save?
          overwriteMessage(slot):"将记录写入空位？",()=>choose(entries)));
      }
      select(line,"写入位置",indexes,i,target);
      target(i);
    }
    select(bar,"文件中的记录",entries.map(e=>e.index),entries[0].index,source);
    if (entries.length>1) action(foot,"批量导入空位",()=>{
      const changes=entries.map(({index,save})=>({slot:inspect(index),save}))
        .filter(({slot})=>slot.raw.every(v=>v===null));
      if (!changes.length) throw new SaveError("同号位置均已占用，请逐条选择位置");
      confirm(changes,"按原位置写入 "+changes.length+" 条，跳过已占用的 "+(entries.length-changes.length)+" 条。",
        ()=>choose(entries));
    });
    source(entries[0].index);
    panel.scrollTop=0;
  }
  function overwriteMessage(slot) {
    return slot.failed[0] || slot.recovered?"确定覆盖"+label(slot.index)+"？保留现有备份。":
      "确定覆盖"+label(slot.index)+"？原记录将保留为上一次备份。";
  }
  function archives(list,selected=0,destination) {
    content.replaceChildren();
    panel.scrollTop=0;
    status.textContent="";
    const bar=node(content,"div","gArchiveBar");
    button(bar,"返回",()=>home());
    if (!list.length) {
      node(content,"p","","没有选中 ARC 存档。");
      return;
    }
    const pair=node(content,"div","gArchivePair");
    const left=node(pair,"div"),right=node(pair,"div");
    const title="本机存档";
    node(left,"strong","",title+" · "+list.length+" 份");
    const files=node(left,"select");
    files.setAttribute("aria-label",title);
    list.forEach(({name},i)=>node(files,"option","",name).value=i);
    files.value=selected;
    const source=node(left,"div"),foot=node(content,"div","gArchiveBar");
    const one=button(foot,"导入此记录",()=>{});
    const all=list.length>1?button(foot,"批量全部导入",batch):null;
    const back=()=>archives(list,selected,destination);
    let ticket=0;
    const read=i=>readArchive(list[i],arcContext,validate);
    async function show() {
      const id=++ticket;
      selected=files.selectedIndex;
      source.replaceChildren();right.replaceChildren();
      status.textContent="正在核对场景和角色…";
      one.disabled=true;
      try {
        const entry=await read(selected);
        if (!files.isConnected || id!==ticket) return;
        status.textContent=entry.warning??"";
        preview(source,"导入预览",entry.save);
        node(right,"strong","","写入位置");
        const available=manual.find(i=>inspect(i).raw.every(v=>v===null));
        destination??=available??(isAuto(index)?0:index);
        function target(j) {
          destination=j;
          info.replaceChildren();
          const slot=inspect(j);
          one.disabled=!!slot.blocked;
          if (slot.blocked) return node(info,"p","",slot.blocked.message+"，请选择其他位置");
          preview(info,slot.recovered?"当前位置 · 使用备份":"当前位置",slot.save);
          const summary=slot.save?overwriteMessage(slot):"确认写入空位？";
          one.onclick=()=>confirm([{slot,...entry}],summary,back);
        }
        select(right,"写入位置",manual,destination,target);
        const info=node(right,"div");
        target(destination);
      } catch(e) {if (files.isConnected && id===ticket) fail(e);}
    }
    async function batch() {
      try {
        const usable=manual.map(inspect).filter(s=>!s.blocked);
        if (list.length>usable.length) throw new SaveError("只有 "+usable.length+" 个可写手动槽位，请分批选择文件或逐条导入");
        if (list.reduce((n,f)=>n+f.size,0)>256*1024**2) throw new SaveError("存档合计超过 256 MiB，请分批导入");
        const empty=usable.filter(s=>!s.save),targets=empty.concat(usable.filter(s=>s.save));
        const changes=[],failed=[];
        content.inert=true;
        ticket++;
        for (let i=0;i<list.length;i++) {
          if (!files.isConnected) return;
          status.textContent="核对 "+(i+1)+" / "+list.length+" · "+list[i].name;
          try {changes.push({slot:targets[changes.length],...await read(i)});}
          catch (e) {failed.push(list[i].name+"（"+e.message+"）");}
        }
        if (!files.isConnected) return;
        if (!changes.length) throw new SaveError("没有可导入的记录。"+failed.join("、"));
        const count=changes.filter(c=>c.slot.save).length;
        const note=count?"将覆盖 "+count+" 个已有存档。原记录不可读或进场失败时保留现有备份。":"全部写入空位。";
        content.inert=false;
        confirm(changes,"导入 "+changes.length+" 份。"+note+(failed.length?"跳过 "+failed.join("、"):""),back);
      } catch(e) {fail(e);}
      finally {content.inert=false;}
    }
    files.onchange=show;
    if (all) node(content,"small","","批量优先填空位，空间不足时列出覆盖清单。自动存档不参与。");
    show();
  }
  function home(message="") {
    content.replaceChildren();
    status.textContent=message;
    const bar=node(content,"div","gArchiveBar");
    select(bar,"本地存档",indexes,index,i=>{index=i;home();}).focus();
    const file=node(bar,"input");
    file.type="file";file.hidden=true;file.multiple=!demo;
    file.accept=demo?".json,application/json":".json,.arc,.ARC,.jpg,.jpeg,.png,.bmp,application/json";
    file.onchange=async()=>{
      const files=[...file.files],f=files[0];
      if (!f) return;
      file.value="";
      try {
        if (!demo && (files.length>1 || !/\.json$/i.test(f.name))) return archives(localArchives(files));
        if (f.size>fileLimit) throw new SaveError("文件过大，最多 12 MiB");
        const entries=importSaves(demo,await f.text(),validate);
        if (file.isConnected && box.isConnected) choose(entries);
      } catch(e) {fail(e);}
    };
    button(bar,"导入文件",()=>file.click());
    action(bar,"全部导出",()=>{
      const all=indexes.map(inspect);
      const good=all.filter(s=>s.save && !s.retry);
      download(exportSaves(demo,good),demo?"test":"story");
      status.textContent="已导出 "+good.length+" 条，其中回退备份 "+good.filter(s=>s.recovered).length+
        " 条，跳过不可读记录 "+all.filter(s=>s.retry || !s.save && s.blocked).length+" 条。";
      status.scrollIntoView({block:"nearest"});
    });
    try {
      const slot=inspect(index);
      if (slot.blocked) node(content,"p","",slot.blocked.message+"，此位置已保护。");
      if (!slot.save && slot.blocked) return;
      preview(content,slot.retry?"上次进场失败，需手动重试":slot.recovered?"原记录不可读，已回退到备份":"当前记录",slot.save);
      function exportOne(save,suffix="") {
        unchanged(slot);
        download(exportSaves(demo,[{index,save}]),(demo?"test-":"story-")+label(index)+suffix);
      }
      if (slot.save) action(content,"导出此记录",()=>exportOne(slot.save));
      if (slot.recovered && slot.primary) action(content,"导出原记录",()=>exportOne(slot.primary,"-primary"));
      if (slot.backup && !slot.blocked) {
        if (!slot.recovered) preview(content,"上一次的备份",slot.backup);
        const actions=node(content,"div","gArchiveBar");
        if (!slot.recovered) action(actions,"导出备份",()=>exportOne(slot.backup,"-backup"));
        if (slot.failed[1]) node(actions,"small","","备份上次进场失败，请从读档列表重试。");
        else action(actions,"恢复备份",()=>confirm([{slot,save:slot.backup}],
          "用备份恢复 "+label(index)+"？",()=>home()));
      } else if (slot.errors[1] && !slot.blocked) node(content,"p","","备份不可读，当前记录仍可使用。");
      node(content,"small","",demo?"测试存档仅支持网页 JSON。":"支持网页 JSON、仙三本传 ARC，可同时选择截图。本机文件在浏览器内解析，导入后保存在当前浏览器。");
      if (message) status.scrollIntoView({block:"nearest"});
    } catch(e) {fail(e);}
  }
  home();
}
