import {button,node,art} from "./native-ui.js";
import {itemLimit} from "./field-rewards.js";
import {categories} from "./game-state.js";
import {magics} from "./combat-rules.js";
import {memberRank} from "./spell-progress.js";
import {duration,inspectSlot,SaveError,slots,storeSaves,unchanged,validateStorySave,
  slotName,slotOptions,slotIndex,isAuto} from "./saves.js";

const grades=["未学","一级","二级","三级","四级"];
const spellGroup=id=>["风","火","雷","水","土","双系"][Math.min(5,Math.floor((id-301)/5))];
const title=save=>save.scene.stage||save.scene.code;

function changeLevel(game,state,role,value) {
  const member=state.members[role];
  member.levels=value-game.heroes[role].level;
  member.progress=0;
  state.learnByLevel(game,role);
  if (member.current) {
    const max=state.attributes(game,role);
    member.current=member.current.map((v,i)=>Math.min(v,max[i]));
  }
}

function changeSpell(member,spell,rank) {
  const id=spell.id;
  if (!rank) {
    member.learned.delete(id);
    member.ranks?.delete(id);
    member.spellUses?.delete(id);
    return;
  }
  member.learned.add(id);
  (member.ranks??=new Map()).set(id,rank);
  // A saved count above the next threshold would immediately undo a demotion.
  (member.spellUses??=new Map()).set(id,spell.thresholds[rank-1]);
}

function select(parent,label,values,selected) {
  const el=node(parent,"select");
  el.setAttribute("aria-label",label);
  for (const [value,text] of values) node(el,"option","",text).value=value;
  el.value=selected;
  return el;
}

export function saveEditor(root,game,resources) {
  const validate=save=>validateStorySave(save,resources);
  const inspect=i=>inspectSlot(false,i,validate);
  const items=Object.values(game.items).sort((a,b)=>a.kind-b.kind || a.id-b.id);
  const changes=new Map();
  let selected,role=0,inventory=false,kind=0,query="",owned=false;
  let slot,notice,apply,reset,content;
  const mayLeave=()=>!changes.size || window.confirm("有尚未保存的修改，确定放弃吗？");
  const error=e=>e instanceof SaveError?e.message:"无法访问本地存档，请检查浏览器存储权限。";

  function refresh(message="") {
    root.replaceChildren();
    changes.clear();
    const bar=node(root,"div","editBar");
    node(bar,"h2","","存档修改");
    const list=[],blocked=[];
    try {
      for (const i of slots(false)) {
        const record=inspect(i);
        if (record.blocked || record.retry) blocked.push(slotName(i));
        else if (record.save) list.push([i,slotName(i)+" · "+title(record.save)]);
      }
      if (list.length) {
        if (!list.some(([i])=>i===selected)) selected=list[0][0];
        const picker=node(bar,"select");
        picker.setAttribute("aria-label","剧情存档");
        slotOptions(picker,list);
        picker.value=selected;
        picker.onchange=()=>{
          if (!mayLeave()) {picker.value=selected;return;}
          selected=slotIndex(picker.value);
          refresh();
        };
        slot=inspect(selected);
        if (!slot.save || slot.blocked || slot.retry) throw new SaveError("存档已变更，请刷新列表。");
        if (slot.save.state.journey) slot.save.state.beginJourney(game);
      }
    } catch (e) {node(root,"p","editEmpty",error(e));return;}
    button(bar,"刷新列表",()=>{if (mayLeave()) refresh();});
    if (blocked.length) node(root,"small","editBlocked","已保护不可读、进场失败或版本过新的记录 · "+blocked.join("、"));
    if (!list.length) {
      node(root,"p","editEmpty","当前浏览器还没有可修改的剧情存档。请先在「开始游戏」保存进度，或通过「旧的回忆 → 存档管理」导入。");
      return;
    }
    const {save}=slot;
    const info=node(root,"div","editInfo");
    const img=node(info,"img");
    img.alt="存档截图";img.src=save.shot;
    const meta=node(info,"div");
    node(meta,"strong","",title(save)+(slot.recovered?" · 来自备份":""));
    node(meta,"small","",[duration(save.ms),save.savedAt?new Date(save.savedAt).toLocaleString():"旧版存档",
      isAuto(selected)?"自动保存会覆盖此栏":""].filter(Boolean).join(" · "));
    number(info,"money","金钱（文）",save.state.money,0,2147483647,(s,n)=>s.money=n);
    const tabs=node(root,"div","editTabs");
    const actors=button(tabs,"角色与仙术",()=>show(false));
    const bag=button(tabs,"物品与装备",()=>show(true));
    content=node(root,"div","editBody");
    const foot=node(root,"div","editFoot");
    notice=node(foot,"span");
    notice.setAttribute("role","status");
    reset=button(foot,"撤销修改",()=>{if (mayLeave()) refresh();});
    apply=button(foot,"保存修改",review);
    function show(isBag) {
      inventory=isBag;
      actors.setAttribute("aria-pressed",String(!inventory));
      bag.setAttribute("aria-pressed",String(inventory));
      content.replaceChildren();
      if (inventory) showBag(save.state);
      else showParty(save.state);
    }
    show(inventory);
    update(message);
  }
  function update(message) {
    const invalid=[...changes.values()].find(c=>!c.valid);
    apply.disabled=!changes.size || !!invalid;
    reset.disabled=!changes.size;
    notice.textContent=message || (invalid?invalid.hint:changes.size?"已修改 "+changes.size+" 项":"仅修改当前浏览器内的剧情存档");
  }
  // Keep drafts separate from the decoded record, even across filters and characters.
  function bind(el,key,label,initial,lo,hi,write,format=String) {
    el.setAttribute("aria-label",label);
    el.value=changes.get(key)?.raw??initial;
    el.closest("label").classList.toggle("edited",changes.has(key));
    el.oninput=()=>{
      const raw=el.value,value=Number(raw);
      const valid=/^\d+$/.test(raw) && value>=lo && value<=hi;
      if (valid && value===initial) changes.delete(key);
      else changes.set(key,{raw,valid,write,value,hint:label+" 须为 "+lo+"～"+hi+" 的整数",
        diff:label+"　"+format(initial)+" → "+format(value)});
      el.closest("label").classList.toggle("edited",changes.has(key));
      update();
    };
    return el;
  }
  function number(parent,key,label,initial,lo,hi,write,description=label) {
    const row=node(parent,"label");
    node(row,"span","",label);
    const input=node(row,"input");
    Object.assign(input,{type:"number",inputMode:"numeric",min:lo,max:hi,required:true});
    bind(input,key,description,initial,lo,hi,write);
    return row;
  }
  function showParty(state) {
    const roles=node(content,"div","editRoles");
    for (const [i,hero] of game.heroes.entries()) {
      const tab=button(roles,"",()=>{role=i;content.replaceChildren();showParty(state);});
      tab.setAttribute("aria-pressed",String(role===i));
      art(game,tab,"ui/gamemainui/communal/rolehead"+i+"0");
      node(tab,"span","",hero.name);
    }
    const member=state.members[role],hero=game.heroes[role],id=role;
    const level=node(content,"div","editLevel");
    number(level,"level"+id,hero.name+"等级",hero.level+member.levels,1,100,(s,n)=>changeLevel(game,s,id,n));
    node(level,"small","","等级 1～100。改级后本级经验归零，精气神不超过新上限。仙术改级后使用次数同步至该级起点。");
    const grid=node(content,"div","editGrid");
    for (const spell of magics(game,id)) {
      const row=node(grid,"label");
      const name=node(row,"span","",spell.name);
      node(name,"small","",spellGroup(spell.id));
      const rank=memberRank(member,spell),input=select(row,spell.name,grades.entries(),rank);
      bind(input,id+"-"+spell.id,hero.name+" · "+spell.name,rank,0,4,
        (s,n)=>changeSpell(s.members[id],spell,n),n=>grades[n]);
    }
  }
  function showBag(state) {
    const filters=node(content,"div","editFilters");
    const category=select(filters,"物品分类",categories.entries(),kind);
    const search=node(filters,"input");
    search.type="search";search.placeholder="搜索名称或编号";search.value=query;
    search.setAttribute("aria-label","搜索物品");
    const toggle=node(filters,"label");
    const only=node(toggle,"input");only.type="checkbox";only.checked=owned;
    toggle.append("仅已持有");
    const total=node(filters,"small");
    node(content,"small","editNote","恢复类物品最多 99 件，数量设为 0 即移除。已穿戴装备不计入数量。修改剧情物品可能影响后续事件。");
    const grid=node(content,"div","editGrid editItems");
    function filter() {
      grid.replaceChildren();
      query=search.value;kind=+category.value;owned=only.checked;
      for (const item of items) {
        const {id,name}=item,count=state.inventory.get(id)??0;
        if (kind && item.kind!==kind || owned && !count || !(name+" "+id).includes(query.trim())) continue;
        const row=number(grid,"item"+id,name,count,0,itemLimit(item),(s,n)=>{
          if (n) s.inventory.set(id,n);
          else s.inventory.delete(id);
        },name+" 数量 "+id);
        row.title=item.description;
        node(row.firstChild,"small","",categories[item.kind]+" · "+id);
      }
      total.textContent=grid.childElementCount+" 种";
      if (!grid.childElementCount) node(grid,"small","","没有匹配的物品");
    }
    search.oninput=category.onchange=only.onchange=filter;
    filter();
  }

  function review() {
    const dialog=node(root,"dialog","editConfirm");
    dialog.setAttribute("aria-label","确认修改");
    node(dialog,"h2","","覆盖"+slotName(selected)+"？");
    node(dialog,"p","",slot.recovered?"修改将写入原记录，保留现有备份。请重新读档使修改生效。":
      "修改前的记录将成为上一份备份。请重新读档使修改生效。");
    const list=node(dialog,"ul");
    for (const change of changes.values()) node(list,"li","",change.diff);
    const foot=node(dialog,"div","editFoot");
    button(foot,"取消",()=>dialog.close());
    button(foot,"确认覆盖",()=>{
      dialog.close();
      try {
        unchanged(slot);
        const next=inspect(selected).save;
        if (next.state.journey) next.state.beginJourney(game);
        for (const {write,value} of changes.values()) write(next.state,value);
        next.savedAt=Date.now();
        storeSaves([{slot,save:next}],validate);
        refresh("修改已保存，重新读档后生效。");
      } catch(e) {update(error(e));}
    });
    dialog.onclose=()=>dialog.remove();
    dialog.showModal();
  }
  refresh();
  return mayLeave;
}
