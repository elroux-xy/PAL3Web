import {afterPlay} from "./activity.js";
import {commitCraft,craftError,learners,lesson,needs,percent,teach} from "./crafting.js";
import {assetURL} from "./resources.js";
import {fieldPanel,menu,common,normal,rect} from "./field-panel.js";
import {node,art,button,question,decorateFrame} from "./native-ui.js";
import {previewModel} from "./menu-model.js";
import {scrollList} from "./menu-scroll.js";

function exhibit(parent,game,item,forge) {
  parent.replaceChildren();
  if (!item) return;
  const [description,...effect]=item.description.split("\n");
  const size=forge?(item.kind===10?42:125):76;
  const canvas=rect(node(parent,"canvas","gModel"),(forge?194:105)-size/2,247-size/2,size,size);
  canvas.width=canvas.height=size*2;
  previewModel(canvas,game.pack,"pol",item.mesh,-.3,.2,true,item.texture);
  if (!forge) rect(node(parent,"div","fieldName",item.name),41,135,128,20);
  rect(node(parent,"div","fieldRemark",description),forge?100:31,forge?385:392,forge?191:150,100);
  rect(node(parent,"div","fieldEffect",effect.join(" ")),forge?100:31,forge?508:517,forge?191:150,27);
}

// The PAL3 recordings have a five-second effect independent of the audio duration.
// Keep visual randomness separate from the single completed inventory transaction.
function sparks(game,parent,forge) {
  const area=rect(node(parent,"div",forge?"craftSparks forge":"craftSparks"),forge?126:38,178,134,142);
  for (let i=0;i<98;i++) {
    const spark=art(game,area,menu+"par_effect/spark");
    spark.style.left=(12+Math.random()*76)+"%";
    spark.style.animationDuration=(.22+Math.random()*.65)+"s";
    spark.style.animationDelay=-Math.random()+"s";
  }
}

function row(root,game,forge,y,columns,action) {
  const el=rect(node(root,action?"button":"div",forge?"craftRow forge":"craftRow"),
    forge?362:232,y,forge?296:333,29);
  if (action) {
    rect(art(game,el,forge?"ui/assistant/smelting/list_grid":menu+"magic/com_grid"),0,0,forge?296:333,30);
    el.onclick=action;
    el.dataset.sound="silent";
  }
  for (const value of columns) node(el,"span","",value);
  return el;
}

export function medicineView(root,state,game,role,play,refresh,controls,preview=false) {
  const text=game.craftText;
  rect(art(game,root,menu+"magic/info"),9,125,192,414);
  rect(node(root,"div","craftJade"),29,132,152,230);
  rect(art(game,root,menu+"magic/listframe"),213,125,372,394);
  row(root,game,false,178,[text[127],text[128],text[129],text[130]]);
  const display=node(root,"div");
  const known=state.members[role].medicine??new Map();
  const recipes=[...known.keys()];
  const name=id=>game.items[id].name;
  function ask(id) {
    if (!id || root.querySelector(".craftCurtain")) return;
    const curtain=rect(node(root,"div","craftCurtain"),0,0,800,600);
    const blocked=[...root.children,controls].filter(el=>el && el!==curtain && !el.inert);
    for (const el of blocked) el.inert=true;
    function close() {
      for (const el of blocked) el.inert=false;
      curtain.remove();
      refresh();
    }
    function result(message) {
      curtain.replaceChildren();
      const note=rect(node(curtain,"button","craftResult"),300,200,256,154);
      decorateFrame(game,node(note,"span","nativeFrame"),"note");
      node(note,"span","noteText",message);
      note.dataset.sound="silent";
      curtain.cancel=note.onclick=()=>{play("wa001");close();};
      note.focus({preventScroll:true});
    }
    const error=preview?"图鉴预览中无法合成":craftError(state,game,role,id);
    if (error) {play("wa004");result(error==="材料不足"?text[87]:error);return;}
    play("wa002");
    const prompt=question(game,curtain,text[90],()=>{
      const {error,success}=commitCraft(state,game,role,id);
      if (error) {play("wa004");result(error);return;}
      curtain.cancel=null;
      curtain.replaceChildren();
      play("wa001");play("wa025");
      sparks(game,curtain,false);
      afterPlay(()=>{
        if (!curtain.isConnected) return;
        exhibit(display,game,null);
        play(success?"wa006":"wa007");
        const lines=success?[text[88],text[157]+name(id)+"【"+text[4]+"1】"]:[text[89]];
        for (const [key,n] of needs(game.medicine[id])) lines.push(text[158]+name(key)+"【"+text[4]+n+"】");
        result(lines.join("\n"));
      },5000);
    },()=>{play("wa001");close();});
    rect(prompt,300,200,309,108);
    for (const b of prompt.querySelectorAll("button")) b.dataset.sound="silent";
    curtain.cancel=close;
  }
  for (let i=0;i<10;i++) {
    const id=recipes[i],materials=game.medicine[id];
    const columns=materials?[...Array.from({length:3},(_,i)=>materials[i]?name(materials[i]):""),percent(known.get(id))+"%"]:["","","",""];
    const el=row(root,game,false,209+i*29,columns,()=>{show();ask(id);});
    el.disabled=!materials;
    if (!materials) continue;
    el.title=Array.from(needs(materials),([key,n])=>name(key)+" "+(state.inventory.get(key)??0)+"/"+n).join("　");
    el.setAttribute("aria-label","合成"+name(id)+" "+columns.join(" "));
    function show() {
      if (display.dataset.id===String(id)) return;
      display.dataset.id=id;
      play("wa005");
      exhibit(display,game,game.items[id],false);
    }
    el.onpointerenter=el.onfocus=show;
  }
  if (!recipes.length) rect(node(root,"div","gCenter","尚未习得药品合成配方"),230,216,333,22);
  // A few early saves predate per-member recipes. Never silently assign them.
  const orphan=[...state.recipes].find(id=>game.medicine[id] && !state.members.some(m=>m.medicine?.has(id)));
  if (orphan && !preview) {
    const panel=rect(node(root,"div","craftLegacy"),233,388,330,108);
    node(panel,"div","","为旧存档选择学习"+name(orphan)+"的队员");
    for (const r of learners(state,orphan)) button(panel,lesson(r,orphan),()=>{teach(state,r,orphan);refresh();});
  }
}

function trialMedicine(ui,state,game) {
  const {root,clear,play,finish,picture,control}=ui;
  let role=state.party.find(r=>state.members[r].medicine?.size)??state.party[0];
  function draw() {
    clear(()=>{
      const lock=root.querySelector(".craftCurtain");
      if (lock) lock.cancel?.();else finish();
    });
    medicineView(root,state,game,role,play,draw);
    picture(menu+"magic/combo2",529,125);
    state.party.forEach((id,i)=>{
      const b=control(game.heroes[id].name,()=>{role=id;draw();},common+"rolehead"+id,622,92+104*i);
      b.setAttribute("aria-pressed",id===role);
    });
    control("返回",()=>finish(),common+"stpctl/exit",763,550);
  }
  draw();
}

function smelting(ui,state,game,talk) {
  const {root,clear,play,finish,picture,label,control}=ui;
  const text=game.craftText;
  const flag="ui/assistant/deal/",bar=common+"stpctl/",scrollArt=common+"scroll/scrollbar";
  // Object keys in JSON sort by product number. PAL3 lists the corpse IDs.
  const recipes=Object.keys(game.smelting).map(Number).sort((a,b)=>game.smelting[a][0]-game.smelting[b][0]);
  const count=id=>state.inventory.get(id)??0;
  const name=id=>game.items[id].name;
  let offset=0,chosen=null,product=null,timer;
  function home() {
    clear(()=>finish());
    picture(flag+"flagt",361,134);
    const actions=[["冶炼",()=>{
      offset=0;chosen=product=null;
      browse(recipes.some(id=>game.smelting[id].every(key=>count(key)>0))?356:362);
    }],[text[348],()=>finish(talk)],[text[350],()=>finish()]];
    actions.forEach(([text,action],i)=>{
      picture(flag+"flagm",352,164+i*25);
      const b=rect(node(root,"button","shopOption",text),352,164+i*25,87,24);
      b.onclick=()=>{play("wa001");action();};
      b.disabled=i===1 && !talk;
    });
    picture(flag+"flagb",361,238);
  }
  function browse(line=356,phase="choose") {
    const busy=phase==="working",receipt=phase==="receipt",leaving=line===361;
    const message=text[line]??line;
    const done=()=>browse(359);
    const cancel=()=>{chosen=null;browse(358);};
    const leave=()=>{chosen=null;browse(361);};
    function start() {
      if (busy) return;
      if (!chosen) return browse(360);
      const id=chosen;
      chosen=null;
      const {error}=commitCraft(state,game,null,id);
      if (error) {play("wa004");browse(error);return;}
      browse("","working");
      play("wa026");
      sparks(game,root,true);
      timer=afterPlay(()=>{
        if (!root.isConnected) return;
        product=id;
        browse(359,"receipt");
      },5100);
    }
    if (busy) clear();
    else if (receipt) clear(done,done);
    else if (leaving) clear(home,home);
    else clear(chosen?cancel:leave,start);
    picture(common+"smt_line",0,0);
    picture(common+"smt_line",784,0);
    picture("ui/assistant/smelting/smt_flag",220,6);
    picture(common+"info",79,134);
    picture(common+"smelt_word",265,151,20,40);
    if (product) exhibit(node(root,"div"),game,game.items[product],true);
    picture(menu+"equip/listframe",343,20,372,394);
    picture("subgame/appraise/exhibit/exhibitremark",366,428,322,117);
    row(root,game,true,37,[text[52],text[4],text[53],text[4]]);
    const pending=game.smelting[chosen]??[];
    const remaining=id=>count(id)-Number(pending.includes(id));
    for (let i=0;i<10;i++) {
      const id=recipes[offset+i],[corpse,ore]=game.smelting[id];
      const el=row(root,game,true,70+i*29,[name(corpse),remaining(corpse),name(ore),remaining(ore)],()=>{
        if (chosen===id) return cancel();
        const error=craftError(state,game,null,id);
        if (error) {chosen=null;play("wa004");browse(error==="材料不足"?text[362]:error);return;}
        play("wa003");
        chosen=id;product=null;
        browse(357);
      });
      el.disabled=busy;
      el.classList.toggle("short",!count(corpse)||!count(ore));
      el.setAttribute("aria-pressed",chosen===id);
    }
    picture(bar+"stpbarl",0,543);
    picture(bar+"stpbarm",256,543);
    picture(bar+"stpbarr",768,543);
    control("退出冶炼",leave,bar+"exit",763,550).disabled=busy;
    control("确定",start,normal+"yes",207,570,null,89,25,chosen?null:"wa001").disabled=busy;
    control("取消",cancel,normal+"no",503,570).disabled=busy;
    const last=recipes.length-10;
    function scroll(n,click=false) {
      scrollList(offset,n,last,play,to=>{
        offset=to;
        if (chosen && !recipes.slice(offset,offset+10).includes(chosen)) cancel();
        else browse(line);
      },click);
    }
    label("",660,70,32,290,"gTrack");
    control("上滚",()=>scroll(-1,true),null,665,74,scrollArt+"4",22,27,null).disabled=busy;
    control("下滚",()=>scroll(1,true),null,665,330,scrollArt+"7",22,27,null).disabled=busy;
    picture(scrollArt+"0",663,102+offset/last*199);
    const range=rect(node(root,"input","gScroll"),663,101,26,227);
    range.type="range";range.min=0;range.max=last;range.value=offset;range.disabled=busy;
    range.setAttribute("aria-label","滚动冶炼材料");
    range.onchange=()=>scroll(Number(range.value)-offset);
    if (leaving) for (const el of root.children) el.inert=true;
    if (!busy && !leaving && !receipt) root.onwheel=e=>{e.preventDefault();scroll(Math.sign(e.deltaY));};
    if (message) {
      const reply=rect(node(root,"button","shopReply craftReply",message),396,435,275,103);
      const arrow=node(reply,"img","advance");
      arrow.src=assetURL("texture/"+game.pack+"/"+game.field["scene/page0"]);
      reply.onclick=()=>{
        if (leaving) home();
        else if (chosen) start();
        else browse("");
      };
      if (leaving) reply.focus({preventScroll:true});
    }
    if (receipt) {
      const result=text[157]+"："+name(product)+"\n"+text[158]+"："+game.smelting[product].map(name).join(" ");
      for (const el of root.children) el.inert=true;
      const panel=question(game,root,result,()=>{play("wa001");done();});
      rect(panel,300,200,309,108);
      panel.setAttribute("role","alertdialog");
    }
  }
  home();
  return ()=>timer?.();
}

export async function craftPanel(host,state,game,smelt,talk,play) {
  const dialog=node(host,"dialog","craftDialog");
  const panel=fieldPanel(game,{play},node(dialog,"div"));
  dialog.oncancel=e=>e.preventDefault();
  dialog.onkeydown=e=>e.stopPropagation();
  dialog.showModal();
  try {
    return await panel.open(ui=>smelt?smelting(ui,state,game,talk):trialMedicine(ui,state,game));
  } finally {dialog.close();dialog.remove();}
}
