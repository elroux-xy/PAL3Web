import {openGraphics} from "./graphics-panel.js";
import {menuEffect,warmEffect} from "./ios-effects.js";
import {suspended,gameAudio,pauseEffect,awaitGesture} from "./activity.js";
import {medicineView} from "./craft-view.js";
import {teach} from "./crafting.js";
import {favorPanel} from "./favor-panel.js";
import {fullscreenButton} from "./fullscreen.js";
import {assetURL} from "./resources.js";
import {VitalProgress} from "./vital-progress.js";
import {poisonColors,poisonFilters,stateNames} from "./combat-status.js";
import {memberRank,nextSpell} from "./spell-progress.js";
import {fieldItem,guideItem,instantItem,poisonOf,taughtSpell} from "./field-use.js";
import {previewFlight} from "./flight-progress.js";
import {profileOf,toggleProfile} from "./combat-orders.js";
import {swordFlight} from "./sword-flight.js";
import {encamp} from "./encamp.js";
import {titleExtras} from "./title-extras.js";
import {knowsTechnique} from "./combat-techniques.js";
import {catalogue,races} from "./justice-book.js";
import {art,node,button,place,imageButton,question,decorateFrame} from "./native-ui.js";
import {positions,slots,stats,menuTestState,categories} from "./game-state.js";
import {crystalId,swordId,swordSkill,swordStats,offering,matchesFace,runeProgress,previewPurification,purify} from "./magic-sword.js";
import {previewModel,formationScene} from "./menu-model.js";
import {writeSlot,playTimer,duration,inspectSlot,unchanged,SaveError,RestoreError,recordRestore,
  slotGroups,groupOf,manualSlots,autoSlots,autoHistory,isAuto,temporarySlot,isLoadOnly,slotName,slotIndex} from "./saves.js";
import {saveManager} from "./save-manager.js";
import {effectsVolume,setEffectsVolume} from "./story-sound.js";
import {atEdge,menuScrollFeedback,scrollList,scrollWarning} from "./menu-scroll.js";

const $=id=>document.getElementById(id);
const titleRoot="ui/menu/",ui="ui/gamemainui/",bar=ui+"communal/stpctl/";
const pages=[
  ["state","状态"],["prop","物品"],["equip","装备"],["magic","仙术"],
  ["battle_array","队列"],["sword","魔剑"],["justicebook","降妖谱"],["system","系统"]
];

export function levelLabel(level) {
  const digits="零一二三四五六七八九";
  if (level===100) return "一百级";
  if (level<10) return digits[level]+"级";
  const tens=level<20 ? "" : digits[Math.floor(level/10)];
  const ones=level%10;
  return tens+"十"+(ones ? digits[ones] : "")+"级";
}

export function gameMenu(data,dialog,story) {
  let state,page,role,section,selected,fromTitle,clock;
  let testing=false,demo,pending=null,alertBox=null,field=null,simulateMaze=false;
  let testFolded=false,parked=false;
  const home=dialog.parentElement;
  let atSavePoint=false;
  const canSave=()=>atSavePoint || (testing?(!field || !field.locked && (!field.maze || field.saveAnywhere)):!story.inMaze());
  const previousBars=new Map();
  let barFrame,gearSlot=null,turnDirection=0;
  const feedback=new Map();
  function sound(name) {
    if (player().muted || !effectsVolume || menuEffect(name,()=>player().muted?0:effectsVolume)) return;
    if (!feedback.has(name)) feedback.set(name,gameAudio(assetURL("story/sound/"+name)));
    const voice=feedback.get(name);
    voice.volume=effectsVolume;
    voice.currentTime=0;
    voice.play().catch(()=>{});
  }
  menuScrollFeedback(dialog,sound);
  dialog.addEventListener("pointerover",e=>{
    const el=e.target.closest(".gLandscape .gNative");
    if (el && !el.disabled && !el.contains(e.relatedTarget) && e.pointerType==="mouse") sound("wa002");
  });
  dialog.addEventListener("click",e=>{
    const el=e.target.closest("button");
    if (!extras && el && !el.disabled && el.dataset.sound!=="silent") sound(el.dataset.sound || "wa001");
  },true);
  // Keep the interrupted scene's song and playback position intact.
  const theme=gameAudio(),gamePlayer=$("gameMusic");
  const player=()=>location.hash==="#game"?gamePlayer:$("audio");
  theme.loop=true;
  function volume() {
    theme.volume=gamePlayer.volume;theme.muted=gamePlayer.muted;
  }
  gamePlayer.addEventListener("volumechange",volume);
  volume();
  const sprite=(parent,path,cls)=>art(data,parent,path,cls);
  const nativeButton=(...args)=>imageButton(data,...args);
  function show(mode) {
    parked=false;
    const host=field?$("world"):home;
    if (dialog.parentElement!==host) host.append(dialog);
    // Site navigation can switch directly from a replay to the other menu.
    extras?.stop();extras=null;
    clearInterval(clock);
    cancelAnimationFrame(barFrame);
    alertBox=null;
    dialog.replaceChildren();
    dialog.className=mode;
    // Extend a decorative atlas layer behind fixed-ratio screens without
    // cropping the original buttons or adding another request.
    if (mode==="gTitle" || mode==="gMemories" || mode==="gReplay") {
      const art=mode==="gMemories"?"jdhy/background":"ditu";
      sprite(dialog,titleRoot+art,"gMat");
    }
    if (!dialog.open) {
      // The campaign and the menu test share the current story viewport.
      if (!field && (mode==="gTitle" || testing || location.hash==="#game")) dialog.show();
      else dialog.showModal();
      story.visibility();
    }
    dialog.focus({preventScroll:true});
  }
  function close() {
    dialog.close();
    story.visibility();
    if (field) $("worldCanvas").focus({preventScroll:true});
    else if (story.started()) $("storyCanvas").focus({preventScroll:true});
  }
  let extras;
  dialog.onclose=()=>{
    if (dialog.open || parked) return;
    extras?.stop();extras=null;demoTimer.run(false);clearInterval(clock);
    pauseEffect(theme);story.visibility();
  };
  function back() {
    const crafting=dialog.querySelector(".craftCurtain");
    if (crafting) {crafting.cancel?.();return;}
    if (extras) {extras.back();return;}
    if (alertBox) {if (!alertBox.ariaBusy) dismiss();return;}
    if (pending) {
      if (page==="sword") swordEntry="back";
      pending=null;draw();return;
    }
    if (testing && dialog.className==="gMenu") {
      testing=false;close();if (!field) $("storyTab").click();return;
    }
    if (dialog.className==="gTitle" && location.hash==="#game") leave();
    else if (dialog.className==="gTitle" || !fromTitle) close();
    else title();
  }
  dialog.oncancel=e=>{e.preventDefault();back();};
  dialog.onkeydown=e=>{
    if (alertBox?.classList.contains("gArchive") && e.code!=="Escape") {
      e.stopPropagation();return;
    }
    if (e.code==="Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) back();
    }
    if (!["Enter","NumpadEnter"].includes(e.code)) return;
    const slots=dialog.className==="gMemories" || (dialog.className==="gMenu" && page==="system");
    if (alertBox || (slots && !e.target.matches("input,select,.gControls button"))) {
      e.preventDefault();e.stopPropagation();
      if (e.repeat) return;
      if (alertBox) (alertBox.querySelector("button:focus")||alertBox.querySelector("button"))?.click();
      else if (e.target.matches("button:not(.gSaveRow)")) e.target.click();
      else if (e.target.matches(".gSaveRow")) requestSlot(slotIndex(e.target.dataset.index));
      else if (selected!=null) requestSlot();
    }
  };
  function dismiss() {
    const changed=alertBox?.dataset.changed;
    alertBox?.remove();alertBox=null;
    book.inert=false;
    if (controls) controls.inert=false;
    dialog.focus({preventScroll:true});
    if (changed!=null) {
      selected=slotIndex(changed);
      if (page==="memories") memories(selected);
      else {
        if (isAuto(selected)) section=1;
        offset=0;
        draw();
      }
    }
  }
  function notice(message) {
    book.inert=true;
    if (controls) controls.inert=true;
    alertBox=node(dialog,"div","gAlert");
    alertBox.setAttribute("role","alertdialog");
    alertBox.setAttribute("aria-label",message);
    const panel=button(alertBox,"",dismiss);
    panel.className="gAlertPanel";
    decorateFrame(data,node(panel,"span","nativeFrame"),"note");
    node(panel,"span","",message);
    panel.focus({preventScroll:true});
    alertBox.onclick=e=>{if (e.target===alertBox) dismiss();};
  }
  function message(name,text,action,ok) {
    show("gNotice");
    fromTitle=true;
    if (action) {
      sound("wa003");
      question(data,dialog,text,action,title,ok,"返回");
      return;
    }
    const card=node(dialog,"div","gCard");
    node(card,"h2","",name);
    node(card,"p","",text);
    button(card,"返回",title);
  }
  function begin() {
    const launch=()=>{close();story.begin(false);};
    if (story.started()) message("重新开始","当前进度、物品和阵型将被清空。",launch,"确认重来");
    else launch();
  }
  function leave() {
    close();
    $("musicTab").click();
  }
  function replay(mode) {
    show("gReplay");
    extras=titleExtras(data,dialog,sound,theme,gamePlayer,mode,()=>{extras=null;title();});
  }
  function menuTools(label,action) {
    const tools=node(dialog,"div","gMenuActions");
    const toggle=label && button(tools,label,action);
    if (toggle) toggle.dataset.sound="silent";
    const full=node(tools,"button","gameFull");
    full.dataset.sound="silent";
    full.append($("storyFull").querySelector("svg").cloneNode(true));
    fullscreenButton(full);
    return toggle;
  }
  function playTheme() {
    const id=story.themeId();
    if (id==null || location.hash!=="#game") return;
    if (!theme.src) theme.src=assetURL("audio/"+id);
    theme.play().catch(error=>{
      if (error.name==="NotAllowedError" && dialog.open && location.hash==="#game" && !extras) awaitGesture(theme);
    });
  }
  function suspend() {
    if (!dialog.open || field || testing) return;
    parked=true;
    pauseEffect(theme);
    extras?.pause(true);
    dialog.close();
  }
  function enter() {
    if (parked) {
      parked=false;
      dialog.show();
      extras?.pause(false);
      if (!story.inCampaign() && !extras?.playing()) playTheme();
      story.visibility();
    } else if (!story.inCampaign()) title();
    else if (dialog.open) close();
    else story.visibility();
  }
  function title() {
    field=null;demoTimer.run(false);
    testing=false;
    if (location.hash==="#menu") history.replaceState(null,"","#game");
    show("gTitle");
    const frame=node(dialog,"div","gLandscape");
    const picture=(name,x,y,w,h)=>{
      const el=sprite(frame,titleRoot+name);
      const rect=data.sprites[titleRoot+name];
      place(el,x,y,w||rect[3],h||rect[4]);
      return el;
    };
    function clouds(layer,top) {
      for (let i=0;i<6;i++) {
        const cloud=picture("yun"+(layer*6+i),i*157-185,top+(i*37)%96);
        cloud.classList.add("gCloud");
        cloud.style.animationDuration=50-layer*12+"s";
        cloud.style.animationDelay=-3*i+"s";
      }
    }
    picture("beijing",169,80,442,446);
    clouds(0,95);
    picture("mountaina",78,192,330,232);
    clouds(1,188);
    picture("mountainb",556,204);
    clouds(2,302);
    picture("log0",200,223,381,143);
    picture("ditu",0,0);
    const choices=[
      ["新的故事","xindegushi",152,0,"从片头开始序章",begin],
      ["旧的回忆","jiudehuiyi",416,0,"读取进度",()=>memories()],
      ["前尘忆梦","qianchenyimeng",59,175,"回看过场动画",()=>replay("gallery")],
      ["小游戏","babitongyou",585,179,"山洞的初体验 · 鉴定 · 滑雪",()=>replay("games")],
      ["制作群","zhizuoqun",142,446,"查看项目说明",()=>message("制作群",
        "《仙剑奇侠传三》 · 上海软星\n听剑阁 · PAL3Web\n技术参考 · Pal3.Unity、PAL3patch\n原版资源来自本机安装的游戏。")],
      ["离开游戏","likaiyouxi",410,446,"返回听剑阁",leave]
    ];
    menuTools();
    playTheme();
    for (const [label,key,x,y,hint,action] of choices) {
      const el=nativeButton(frame,label,action,titleRoot+"btn_"+key);
      place(el,x,y,...(x===59||x===585 ? [128,256] : [236,156]));
      el.title=hint;
    }
  }

  let book,controls,background,preview,sort=0,offset=0,details=false;
  const common="communal/";
  const names=["jt","xj","lk","zx","cq"];
  const elements=["shui","huo","lei","feng","tu"];
  const demoTimer=playTimer();
  document.addEventListener("pal3activity",()=>demoTimer.run(testing && dialog.open && !suspended));
  const time=()=>duration((testing?demoTimer:story.timer).read());
  const colorOrder=[7,8,10,9,11];
  function rect(el,x,y,w,h) {
    Object.assign(el.style,{position:"absolute",left:x+"px",top:y+"px",width:w+"px",height:h+"px"});
    return el;
  }
  function pic(key,x,y,w,h,parent=book) {
    const frame=data.sprites[ui+key];
    return rect(sprite(parent,ui+key),x,y,w??frame[3],h??frame[4]);
  }
  function image(key,x,y,w,h) {
    const el=rect(node(book,"img","gArt"),x,y,w,h);
    el.alt="";
    el.src=assetURL("texture/"+data.pack+"/"+data.assets[key]);
    return el;
  }
  function model(kind,id,x,y,w,h,yaw=0,pitch=0,spin=false,override=null) {
    const canvas=rect(node(book,"canvas","gModel"),x,y,w,h);
    canvas.width=w*2;canvas.height=h*2;
    const runes=id===data.assets["sword/data/sword.pol"]?data.assets["sword/data/j131dst.tga"]:null;
    previewModel(canvas,data.pack,kind,id,yaw,pitch,spin,override,runes);
    return canvas;
  }
  function text(value,x,y,w=90,h=20,cls="") {
    return rect(node(book,"span","gText "+cls,value),x,y,w,h);
  }
  function icon(label,key,x,y,action,fixed,parent=book) {
    const path=ui+key;
    const el=nativeButton(parent,label,action,path,fixed && ui+fixed);
    const frame=data.sprites[fixed?ui+fixed:path+"0"]||data.sprites[path+"0"];
    return rect(el,x,y,frame[3],frame[4]);
  }
  function hit(label,x,y,w,h,action,caption="") {
    const el=button(book,caption,action);
    el.className="gHit";
    el.title=label;el.setAttribute("aria-label",label);
    return rect(el,x,y,w,h);
  }
  function fit() {
    const height=controls?.offsetHeight??0;
    const style=getComputedStyle(dialog);
    const [left,right,top,bottom]=[style.paddingLeft,style.paddingRight,style.paddingTop,style.paddingBottom].map(parseFloat);
    const w=dialog.clientWidth-left-right,h=dialog.clientHeight-top-bottom;
    const room=h-height-(height?6:0);
    // Use the side margin for the menu tools when possible. Otherwise keep
    // the controls above the book, clear of the time display and tabs.
    const tools=dialog.querySelector(".gMenuActions");
    const head=tools && (w-h*4/3)/2<tools.offsetWidth+12 ? tools.offsetHeight+12 : 0;
    const scale=Math.min(w/800,(room-head)/600);
    const center=top+Math.max((h-height)/2,head+300*scale+(height?3:0));
    book.style.transform="translate(-50%,-50%) scale("+scale+")";
    // Only the purification preview can outgrow its 2x backing store.
    const sword=book.querySelector("canvas.gBlade");
    if (sword) {
      const density=Math.min(5,Math.max(2,scale*devicePixelRatio));
      const w=Math.ceil(184*density),h=Math.ceil(365*density);
      if (sword.width!==w || sword.height!==h) {
        sword.width=w;sword.height=h;
        sword.dispatchEvent(new Event("resize"));
      }
    }
    book.style.left=left+w/2+"px";
    book.style.top=center+"px";
    if (controls) controls.style.top=center+300*scale+3+"px";
  }
  new ResizeObserver(()=>{if (book?.isConnected && dialog.open) fit();}).observe(dialog);
  function alignLeader() {
    if (field) state.alignExplorer(field.leader());
  }
  function menuDemo() {
    const sample=menuTestState(data);
    // Only the standalone menu has sample recipes. Explorer parties learn via SCE.
    for (const [i,id] of Object.keys(data.medicine).entries()) teach(sample,sample.party[i%sample.party.length],+id);
    return sample;
  }
  function open(viaTitle=false,test=false,scene=null) {
    atSavePoint=false;
    field=scene;
    testing=test;demoTimer.run(test);
    testFolded=false;
    if (test) pauseEffect(theme);
    state=test?(field?.state()??(demo??=menuDemo())):story.session();
    alignLeader();
    fromTitle=viaTitle;
    preview=viaTitle && !story.started();
    role=state.party[0];
    previousBars.clear();
    background=document.createElement("canvas");
    background.width=1200;background.height=900;
    (field??story).snapshot(background);
    switchPage(field?"battle_array":"state");
  }
  function switchPage(name) {
    const cue={equip:"wa024",battle_array:"wa028",sword:"wa027",justicebook:"wa016",system:"wa029"}[name];
    if (cue) warmEffect(cue);
    page=name;
    if (!["state","prop","equip","magic"].includes(page)) previousBars.clear();
    details=false;gearSlot=null;turnDirection=0;
    let first=name==="magic" && role===0?4:0;
    if (name==="justicebook" && !previewMenu()) {
      const {pages}=catalogue(data,state,false);
      first=Math.max(0,pages.slice(0,6).findIndex(group=>group.length));
    }
    if (name==="prop" && !preview && !testing) {
      const entry=Object.values(data.items).find(item=>state.inventory.get(item.id)>0);
      first=Math.max(0,[1,3,2,5,4,6].indexOf(entry?.kind));
    }
    change(name==="system" && !canSave()?1:first);
  }
  function change(index) {
    pending=null;section=index;selected=page==="system"?0:null;offset=sort=0;
    draw();
  }
  // The standalone previews have no campaign. Switching to 图鉴预览 during
  // a journey must not grant any story features.
  const previewMenu=()=>testing || (fromTitle && !story.started());
  function toolbar() {
    const strip=node(book,"div","gToolbar");
    for (const [key,x] of [["l",0],["m",256],["r",768]]) pic(common+"stpctl/stpbar"+key,x,543,null,null,strip);
    pages.forEach(([key,label],i)=>{
      const locked=!previewMenu() && ((key==="sword" && !state.swordPurifying) ||
        (key==="justicebook" && !state.justiceBook));
      const still=locked?bar+"no"+key:page===key?bar+"un"+key:null;
      const el=nativeButton(strip,label,locked?null:()=>switchPage(key),bar+key,still);
      if (key==="justicebook" && !locked && !previewMenu() &&
          (state.unreadMonsters.size || state.unreadCorpses.size || state.unreadThefts.size))
        el.classList.add("gBookNews");
      if (locked) {
        // Keep click delivery for the native disabled-button sound.
        el.setAttribute("aria-disabled","true");
        el.dataset.sound="wa004";
      }
      el.setAttribute("aria-pressed",String(page===key));
      rect(el,38+88*i,546,110,50);
    });
    rect(nativeButton(strip,"退出菜单",back,bar+"exit"),763,552,37,48);
  }
  // The party book uses its own thunder tint, unlike the battle and field HUD.
  const menuTints=poisonColors.map((hex,i)=>i===1?"de75bd":hex);
  function tintHead(el,id) {
    const poison=poisonOf(state.members[id]);
    if (poison!=null) {
      el.dataset.poison=stateNames[poison];
      el.style.filter="url(#menuPoison"+poison+")";
    }
    return poison;
  }
  function draw() {
    show("gMenu");
    book=node(dialog,"div","gBook");
    book.append(background);
    book.insertAdjacentHTML("beforeend",poisonFilters("menuPoison",menuTints));
    const campaign=!testing && (story.inCampaign() || location.hash==="#game");
    controls=campaign?null:node(dialog,"div","gControls");
    if (testing && !field) {
      controls.id="menuTestBar";
      const toggle=menuTools("收起底栏",()=>{
        testFolded=!testFolded;
        update();
        fit();
      });
      toggle.setAttribute("aria-controls",controls.id);
      function update() {
        controls.hidden=testFolded;
        toggle.textContent=testFolded?"展开底栏":"收起底栏";
        toggle.setAttribute("aria-expanded",String(!testFolded));
      }
      update();
    }
    const name=pages.find(([k])=>k===page)[1];
    if (controls) {
      node(controls,"h2","",name);
      if (testing) {
        if (!field) button(controls,"四方四象枢",async()=>{
          try {await encamp(data,state,0);draw();}
          catch(e) {notice(e.message);}
        });
        button(controls,"重置测试",()=>{
          previousBars.clear();demoTimer.reset();demoTimer.run(true);state=field?field.reset():(demo=menuDemo());alignLeader();role=state.party[0];switchPage(page);
        });
      } else if (["state","prop","equip","magic","battle_array"].includes(page)) {
        button(controls,preview?"返回队伍":"图鉴预览",()=>{
          preview=!preview;
          if (!preview) role=state.party[0];
          switchPage(page);
        });
      }
      if (page==="state" && preview) {
        const next=role===4?3:4;
        button(controls,"查看"+data.heroes[next].name,()=>{role=next;draw();});
      }
      if (preview && !["sword","justicebook","system"].includes(page)) node(controls,"span","","图鉴预览");
      if (!testing && previewMenu() && (page==="justicebook" || page==="sword")) node(controls,"span","","仅供预览");
      if (testing) node(controls,"span","","菜单测试");
      else button(controls,"主界面",title);
      button(controls,fromTitle?"返回":"关闭",back);
    }
    const renderers={state:status,prop:goods,equip:goods,magic:magic,battle_array:formation,
      sword:sword,justicebook:journal,system:settings};
    renderers[page]();
    pic(common+"timemoney",596,0);
    text(String(state.money),631,1,104,18,"gCyan");
    const readout=text(time(),674,22,78,18,"gCyan");
    clock=setInterval(()=>readout.textContent=time(),1000);
    if (!["state","prop","equip","magic"].includes(page)) pic(common+"frame_line",784,39,16,504);
    if (campaign) menuTools();
    toolbar();fit();
  }
  function members() {
    return preview?[0,1,2,role===4?4:3]:state.party;
  }
  function sidebar() {
    const bars=[],now=performance.now();
    pic(page+"/frame",592,17,195,526);
    pic(common+"frame_line",784,0,16,543);
    members().forEach((id,i)=>{
      const y=64+121*i,hero=data.heroes[id],values=state.attributes(data,id);
      const current=state.vitals(data,id);
      for (let j=0;j<3;j++) {
        const x=[614,606,616][j],top=y+20+j*28;
        pic(common+"bar",x,top);
        const fill=pic(common+["j","q","s"][j]+"_barprogress",x+3,top+3);
        const key=id+"-"+j,progress=previousBars.get(key)??new VitalProgress(80);
        previousBars.set(key,progress);
        progress.set(current[j],values[j],now,true);
        fill.classList.add("gVital");
        fill.style.transformOrigin="right center";
        const label=text("",x+9,top-17,93,18,"gNumber");
        bars.push({progress,fill,label});
      }
      pic(common+"headbk",686,y);
      const head=icon(hero.name,common+"rolehead"+id,711,y+10,()=>{
        if (pending) {
          if (page!=="magic") return useItem(pending,id);
          let recipients,upgrade;
          if (!state.cast(data,role,pending,id,(ids,rank,learned)=>{
            recipients=ids;
            if (rank) upgrade=pending.name+"升至"+rank+"级"+(learned?"，习得"+learned:"");
          })) return denied();
          sound("wa001");
          if (!state.canCast(data,role,pending)) pending=null;
          draw();
          sparks(recipients);
          if (upgrade) notice(upgrade);
          return;
        }
        role=id;
        if (page==="magic" && section===7) change(7);
        else switchPage(page);
      });
      head.classList.add("gMember");
      if (pending) head.dataset.sound="silent";
      if (pending) {
        const arrow=pic(common+"needarrow",717,y+98);
        arrow.classList.add("gTarget");
      }
      const poison=tintHead(head,id);
      if (poison!=null) {
        const tag=text(stateNames[poison],614,y+90,78,15,"gPoison");
        tag.style.color="#"+menuTints[poison];
        tag.style.fontSize="11px";
      }
      pic(common+names[id]+"_name",768,y+35);
    });
    // A click rebuilds the book. Rebind the new nodes to each member's live progress.
    function paint(at) {
      if (!dialog.open) return;
      for (const {progress,fill,label} of bars) {
        progress.advance(at);
        fill.style.scale=progress.ratio+" 1";
        label.textContent=progress.value+"/"+progress.max;
      }
      const moving=bars.some(bar=>bar.progress.moving);
      book.toggleAttribute("data-animating-vitals",moving);
      if (moving) barFrame=requestAnimationFrame(paint);
    }
    paint(now);
  }
  function status() {
    sidebar();
    if (controls) {
      button(controls,"炼制",()=>{page="magic";change(7);});
      button(controls,"好感度",()=>favorPanel(dialog.parentElement,state,data,sound));
    }
    // The four State0..3 atlas entries fit between the clock and first portrait.
    const active=[6402,6406,6403,6404].map((item,index)=>({item,index}))
      .filter(({item})=>state.effects.has(item));
    active.forEach(({item,index},i)=>{
      const icon=pic("state/state"+index,750-(active.length-i-1)*29,40,21,24);
      icon.dataset.fieldEffect=item;
      icon.setAttribute("aria-label",data.items[item].name+"生效中");
      icon.removeAttribute("aria-hidden");
    });
    members().forEach((id,i)=>{
      const x=i*148,hero=data.heroes[id],values=state.attributes(data,id);
      pic("state/shade",x,0);
      // Poison is shown on the sidebar head and label. Keep the full art unchanged.
      pic("state/portrait"+id,x+10,28).dataset.statusPortrait=id;
      const level=hero.level+state.members[id].levels;
      text(levelLabel(level),x+110,10,22,80,"gVertical");
      [[74,350],[121,382],[102,430],[46,430],[28,382]].forEach(([left,top],n)=>{
        text(values[colorOrder[n]],x+left-14,top-8,28,18,"gCenter gNumber");
      });
      text("经验值",x+17,449);
      text(String(state.members[id].progress??0),x+34,465);
      text("升级所需经验值",x+17,486,126);
      text(String(level>=100?"已满级":data.experience[level+1]-data.experience[level]),x+34,502);
      hit("查看"+hero.name+"属性",x+4,3,139,524,()=>{
        role=id;details=true;draw();
      });
    });
    const joined=state.party.includes(role);
    if (controls) node(controls,"span","",data.heroes[role].name+" · "+(joined?"在队 · "+state.formation.get(role)+"位":"未入队"));
    if (details) {
      const modal=rect(node(book,"div","gStats"),153,132,280,219);
      node(modal,"strong","",data.heroes[role].name+" · 基础属性与装备加成");
      state.attributes(data,role).forEach((v,i)=>node(modal,"span","gNumber",stats[i]+" "+v));
      button(modal,"收起",()=>{details=false;draw();});
    }
  }
  function header() {
    const root=common+"equiptopframe/topframe";
    pic(root+"l",12,0,29,119);pic(root+"lm",41,0);pic(root+"m",281,0);
    pic((page==="equip"?root:common+"proptopframe/topframe")+"rm",295,0);
    pic(root+"r",551,0);
    tintHead(pic(common+"attframehead"+role,54,14),role);
    const values=state.attributes(data,role);
    const member=state.members[role],gear=member.equipment;
    const bonus=state.equipmentBonus(data,gear[gearSlot]),baseStats=state.baseAttributes(data,role);
    function attribute(idx,x,y) {
      const base=baseStats[idx];
      const label=text(stats[idx]+" "+(page==="equip"?base:values[idx]),x,y,115,20,"gNumber");
      if (page!=="equip") return;
      if (bonus?.[idx]) node(label,"span","gBonus",(bonus[idx]>0?"+":"")+bonus[idx]);
      text("("+values[idx]+")",idx<7?207:305,y,idx<7?45:32,20,"gFinal");
    }
    colorOrder.forEach((k,i)=>{
      const y=5+i*22;
      if (i<4) attribute(3+i,125,y);
      else text("经 "+(member.progress??0),125,y,90,22,"gNumber");
      attribute(k,251,y);
    });
    if (page!=="equip") return;
    slots.forEach((slot,i)=>{
      const y=i?2+(i-1)*21:5;
      const key="equip/"+(i?"equip":"weapon")+"_ctrl";
      const el=icon("查看"+slot[1],key,i?428:368,i?y-5:y,()=>{
        gearSlot=gearSlot===i && selected===(gear[i]??-1)?null:i;
        section=i;offset=sort=0;
        selected=gearSlot===null?null:gear[i]??-1;
        draw();
      },gearSlot===i?key+"2":null);
      el.classList.add(i?"gGearSlot":"gWeaponSlot");
      if (i) {
        el.style.width="132px";
        pic("equip/"+slot[2]+"icon",437,y,19,19);
        text(data.items[gear[i]]?.name||slot[1]+" —",460,y+2,100);
      } else {
        pic("equip/weaponicon",337,39);
        text(data.items[gear[0]]?.name||"未装备",372,14,23,90,"gVertical");
      }
    });
  }
  function grid(entries,limit,x,y,w,height,columns,choose,onSelect=null) {
    const last=Math.max(0,entries.length-limit);
    offset=Math.max(0,Math.min(last,offset));
    function move(n,click=true) {
      scrollList(offset,n,last,sound,next=>{offset=next;draw();},click);
    }
    if (page!=="magic") {
      const path=common+"scroll/scrollbar";
      rect(node(book,"div","gTrack"),x+w+5,203,35,277);
      for (const [frame,top,label,n] of [[4,218,"上移",-1],[7,447,"下移",1]]) {
        const el=hit(label,x+w+9,top,23,27,()=>move(n));
        el.dataset.sound="silent";
        pic(path+frame,0,0,22,27,el);
      }
      const thumb=icon("下一页",path,x+w+7,242+(last?offset/last:0)*176,()=>move(limit));
      thumb.dataset.sound="silent";
      thumb.disabled=!last;
    } else if (last && controls) {
      button(controls,"上页",()=>move(-limit)).dataset.sound="silent";
      button(controls,"下页",()=>move(limit)).dataset.sound="silent";
    }
    book.onwheel=e=>{e.preventDefault();if (last || page!=="magic") move(Math.sign(e.deltaY),false);};
    const table=rect(node(book,"div","gTable"),x,y,w,limit*height);
    for (let i=0;i<limit;i++) {
      const entry=entries[offset+i];
      const line=node(table,entry?"button":"div","gRow"+(entry && entry.id===selected?" current":""));
      line.style.height=height+"px";
      line.style.gridTemplateColumns=columns;
      if (entry) {
        line.onclick=()=>{
          selected=entry.id;
          if (!onSelect) {draw();return;}
          table.querySelector(".current")?.classList.remove("current");
          line.classList.add("current");
          onSelect(entry);
        };
        if (onSelect) {
          line.classList.toggle("gUnavailable",!available(entry));
          line.ondblclick=()=>activate(entry);
          line.onkeydown=e=>{
            if (e.code==="Enter" && !e.repeat) {e.preventDefault();activate(entry);}
          };
        }
        line.setAttribute("aria-label",entry.name);
      }
      for (const value of choose(entry)) node(line,"span","",value);
    }
    if (last && page!=="magic") {
      const range=rect(node(book,"input","gScroll"),x+w+6,244,27,201);
      range.type="range";range.min=0;range.max=last;range.value=offset;
      range.setAttribute("aria-label","滚动列表");
      range.onchange=()=>move(Number(range.value)-offset,false);
    }
  }
  function sparks(ids,item) {
    if (!ids.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const tint=!item?"#db24fc":item.bonus[0]?"#a8a81c":item.bonus[1]?"#58a81c":item.bonus[2]?"#1c58a8":"#8a54e0";
    for (const id of ids) {
      const top=74+121*members().indexOf(id);
      for (let pair=0;pair<(item?12:8);pair++) {
        const x=716+Math.random()*54,drift=8+Math.random()*23;
        for (const sign of [-1,1]) {
          const dot=pic("par_effect/spark",x-8,top+34,16,16);
          dot.classList.add("gRecoverySpark");
          dot.dataset.member=id;
          Object.assign(dot.style,{maskImage:dot.style.backgroundImage,maskSize:dot.style.backgroundSize,
            maskPosition:dot.style.backgroundPosition,maskMode:"luminance",maskRepeat:"no-repeat",
            background:tint,mixBlendMode:"plus-lighter",zIndex:4});
          dot.animate([{translate:"0 0",opacity:.95},{translate:drift*sign+"px "+(sign*37)+"px",opacity:0}],
            {duration:(item?280:390)+Math.random()*180,easing:"ease-out"}).onfinish=()=>dot.remove();
        }
      }
    }
  }
  function denied(message="不可使用") {
    sound("wa004");
    notice(message);
  }
  const inMaze=()=>field?.maze??(testing?simulateMaze:story.inMaze());
  function available(item) {
    if (preview) return false;
    if (page==="magic") return state.canCast(data,role,item);
    if (guideItem(item.id))
      return fieldItem(item,inMaze()) && !!state.inventory.get(item.id) && !!(testing?field:story)?.canGuide(item.id);
    return page==="equip"?state.canEquip(data,role,section,item.id):state.canUse(data,item,inMaze());
  }
  function useItem(item,target) {
    let recipients;
    if (!state.use(data,item,target,inMaze(),ids=>recipients=ids)) return denied();
    sound("wa001");
    const taught=taughtSpell(item);
    pending=!taught && target!=null && state.inventory.has(item.id)?item:null;
    if (target!=null && item.target===1) role=target;
    draw();
    sparks(recipients,item);
    if (taught) notice(data.heroes[target].name+"学会了"+data.skills.find(s=>s.id===taught).name);
  }
  function activate(item) {
    pending=null;
    if (page==="magic") {
      if (!available(item)) return denied();
      pending=item;draw();return;
    }
    if (page==="equip") {
      if (!available(item) || !state.equip(data,role,section,item.id)) return notice("不可装备");
      gearSlot=section;sound("wa024");draw();
    } else if (!preview && guideItem(item.id)) {
      const host=testing?field:story;
      if (!available(item)) return denied(item.id===6401 && !inMaze()?"引路蜂只能在迷宫中使用。":"此处无法使用"+item.name+"。");
      if (dialog.ariaBusy==="true") return;
      dialog.ariaBusy="true";
      if (item.id===6427) {
        dialog.ariaBusy=null;close();
        host.returnToEntrance();
        return;
      }
      host.useGuide(item.id).then(ok=>{
        if (dialog.open) ok?close():notice("此处无法使用"+item.name+"。");
      }).catch(()=>notice("道具模型加载失败")).finally(()=>{dialog.ariaBusy=null;});
    } else if (!available(item)) denied(item.id===6405 && !inMaze()?"紫幽粉只能在迷宫中使用。":"不可使用");
    else if (instantItem(item.id)) useItem(item,null);
    else {pending=item;draw();}
  }
  function goods() {
    const equip=page==="equip";
    sidebar();header();
    pic(common+"info",10,125);
    pic("equip/listframe",251,125);
    const groups=equip?["weapon","hat","cloth","shoes","adorn"]:["resume","treasure","attack","smelt","ancient","special"];
    const kinds=equip?[11,8,7,9,10]:[1,3,2,5,4,6];
    const kind=kinds[Math.min(kinds.length-1,section)];
    const words=equip?["wq","tb","fj","jb","adorn"]:groups;
    const owned=id=>state.inventory.get(id)||0;
    const entries=Object.values(data.items).filter(item=>item.kind===kind &&
      (preview || owned(item.id)>0));
    groups.forEach((key,i)=>{
      const active=Math.min(section,groups.length-1)===i;
      icon(categories[kinds[i]],page+"/"+key,266+i*(equip?65:53),124,()=>{
        const next=i===4 && section===4 && equip?5:i;
        gearSlot=null;
        change(next);
      },active?page+"/"+key+"2":null);
    });
    pic(common+words[Math.min(section,groups.length-1)]+"_word",193,139);
    const effect=item=>item.bonus.findIndex(v=>v!==0);
    entries.sort((a,b)=>sort===1?b.price-a.price:sort===2?effect(a)-effect(b):
      Number(available(b))-Number(available(a)) || Number(owned(b.id)>0)-Number(owned(a.id)>0)
        || Number(b.roles.includes(role))-Number(a.roles.includes(role)));
    if (equip && gearSlot!=null && !sort) {
      const worn=entries.findIndex(item=>item.id===state.members[role].equipment[gearSlot]);
      if (worn>0) entries.unshift(...entries.splice(worn,1));
    }
    const item=equip && gearSlot!=null && selected===state.members[role].equipment[gearSlot]?
      data.items[selected]:entries.find(v=>v.id===selected)||(selected===-1?null:entries[0]);
    selected=item?.id??-1;
    text("名称",278,181);text("数量",495,181);
    grid(entries,12,269,203,256,23,"1fr 38px",e=>[e?.name||"",e?owned(e.id):"" ],showItem);
    ["sortuse","sortprice","sortfunc"].forEach((key,i)=>{
      icon(["使用序","价格序","功能序"][i],common+key,271+i*102,491,()=>{
        sort=i;offset=0;selected=pending=null;draw();
      },i===sort?common+key+"1":null);
    });
    if (!item) {
      if (equip && gearSlot!=null) text("未装备",32,379,180,30,"gInfo");
      else text(state.inventory.size?"此类暂无物品":"行囊尚空",280,205,185,20,"gInfo");
      return;
    }
    showItem(item);
    // Keep the row mounted between clicks so the browser delivers dblclick.
    function showItem(entry) {
      if (pending && pending.id!==entry.id) {
        pending=null;
        book.querySelectorAll(".gTarget").forEach(el=>el.remove());
      }
      book.querySelectorAll(".gModel,.gInfo,.gNote").forEach(el=>el.remove());
      controls?.querySelector(".gItemControl")?.remove();
      const size=equip?158:100;
      model("pol",entry.mesh,123-size/2,240-size/2,size,size,-.3,.2,true,entry.texture);
      const [description,...extra]=entry.description.split("\n");
      const info=rect(node(book,"div","gInfo"),30,379,188,108);
      node(info,"span","",description);
      if (entry.id===swordId) {
        const {attack,element,sync}=swordStats(state);
        extra.push("武+"+attack+"  "+element+"+1  同步率 "+sync);
      }
      text(extra.join(" "),30,502,192,30,"gNote");
      if (!controls) return;
      const tip=node(controls,"span","gItemControl");
      if (equip) {
        const worn=state.members[role].equipment[section]===entry.id;
        if (!preview && worn && !state.canUnequip(role,section)) tip.textContent="已装备";
        else if (!preview && (worn || available(entry))) {
          button(tip,worn?"卸下":"装备到"+slots[section][1],()=>{
            state.equip(data,role,section,worn?null:entry.id);gearSlot=section;draw();
          }).dataset.sound="wa024";
        } else tip.textContent=preview?"装备图鉴":owned(entry.id)?"不可装备":"尚未获得";
      } else {
        tip.textContent=pending?"请选择头像 · Esc 取消":entry.name+" · 持有 "+owned(entry.id);
        if (state.effects.has(entry.id)) tip.textContent+=" · 生效中";
      }
      fit();
    }
  }
  function magic() {
    sidebar();header();
    if (section!==7) {
      pic("magic/info",9,125);
      pic("magic/xs",17,128);
      pic("magic/listframe",213,125);
    }
    const keys=["skill","shui","huo","lei","feng","tu","suang","combo"];
    const labels=["特技图鉴","水系仙术","火系仙术","雷系仙术","风系仙术","土系仙术","双系仙术","药品合成"];
    if (controls) button(controls,"合击技",()=>change(8),section===8);
    if (section===7) medicineView(book,state,data,role,sound,draw,controls,preview);
    keys.forEach((key,i)=>icon(labels[i],"magic/"+key,228+i*43,125,()=>change(i),
      i===section?"magic/"+key+"2":null));
    if (section===7) return;
    const member=state.members[role],learned=member.learned;
    const knownSkill=s=>s.kind===0?knowsTechnique(s,data.heroes[role].level+state.members[role].levels,learned):learned.has(s.id);
    const entries=section===8 ? data.combos.filter(e=>e.actors.includes(data.heroes[role].id) &&
      (preview || e.actors.every(id=>state.party.some(r=>data.heroes[r].id===id)))) :
      data.skills.filter(s=>{
        if (!s.roles.includes(role) || !preview && !knownSkill(s)) return false;
        if (section===0) return s.kind===0;
        if (section===6) return s.id>=326 && s.id<=333;
        const start=[0,316,306,311,301,321][section];
        return s.id>=start && s.id<start+5;
      }).sort((a,b)=>a.id-b.id);
    const skill=entries.find(v=>v.id===selected)||entries[0];
    selected=skill?.id;
    const combo=section===8;
    text(section===0?"人物技能":combo?"合击技":labels[section],239,182,120);
    if (combo) text("参与角色",364,182,128);
    else if (!section) text("消耗气",505,182);
    else text("消耗神   级别 使用次数",385,182,190);
    grid(entries,9,231,209,331,29,combo?"120px 1fr":section?"150px 72px 38px 1fr":"1fr 56px",e=>{
      const actors=e?.actors?.map(id=>data.heroes.find(h=>h.id===id)?.name).join(" ");
      if (combo) return [e?.name||"",actors||""];
      if (section===0) return [e?.name||"",e?.qi??""];
      const known=e && learned.has(e.id);
      const uses=member.spellUses?.get(e?.id)??0;
      return [e?.name||"",e?.shen??"",known?memberRank(member,e):"",known?uses:""];
    },showSkill);
    if (skill) showSkill(skill);
    function showSkill(entry) {
      if (pending && pending.id!==entry.id) {
        pending=null;
        book.querySelectorAll(".gTarget").forEach(el=>el.remove());
      }
      book.querySelectorAll(".gSpell").forEach(el=>el.remove());
      const known=combo?!preview:knownSkill(entry);
      text(entry.name,34,146,140,26,"gSpell gCenter");
      text(known?"已习得":"图鉴",32,224,145,24,"gSpell gCenter");
      text(combo?"合击技":entry.qi?"耗气 "+entry.qi:"耗神 "+entry.shen,32,257,145,22,"gSpell gCenter");
      if (known && section && !combo) {
        const rank=memberRank(member,entry),uses=member.spellUses?.get(entry.id)??0;
        const progress=rank===4?"熟练度已满":"升至"+(rank+1)+"级还需"+(entry.thresholds[rank]-uses)+"次";
        text(progress,22,289,164,20,"gSpell gCenter");
        const next=nextSpell(data,role,entry);
        if (next && !learned.has(next.id)) {
          const ready=rank>=entry.nextRank && data.heroes[role].level+member.levels>=entry.level;
          text("下一招 · "+next.name,22,319,164,20,"gSpell gCenter");
          text(ready?"战斗胜利后习得":"人物"+entry.level+"级 · 本术"+entry.nextRank+"级",20,341,168,20,"gSpell gCenter");
        }
      }
      text(entry.description==="Null"?"":entry.description,28,392,155,102,"gSpell gInfo");
      text(pending?"请选择头像 · Esc 取消":known?"已习得":"尚未习得",25,510,179,20,"gSpell");
    }
  }

  const sample=["风","土","水","火","雷"];
  const previewAI=new Map();
  function formation() {
    const ids=members();
    const position=id=>preview?sample[id]:state.formation.get(id);
    let focus=null;
    const actors=new Map(),tiles=[];
    const maze=inMaze();
    const canLead=field?!field.locked:testing?maze:story.canChangeLeader();
    if (testing && !field) button(controls,maze?"模拟城镇":"模拟迷宫",()=>{
      simulateMaze=!simulateMaze;draw();
    });
    async function lead(id) {
      if (id===ids[0]) return;
      if (!canLead) return notice(testing && !field?"非迷宫，不可更换队列":"现在不能切换领队");
      if (field) {
        const source=book;
        if (source.inert) return;
        source.inert=true;
        const changed=await field.change(id);
        source.inert=false;
        if (book!==source || !dialog.open) return;
        if (!changed) return notice("无法更换队长");
      }
      state.setLeader(id);
      if (!testing && !field) story.changeLeader(id);
      role=id;
      if (field) field.snapshot(background);
      draw();
    }
    const hint=controls && node(controls,"span","");
    function update(id) {
      for (const member of ids) {
        actors.get(member).title=data.heroes[member].name+" · "+position(member)+"位";
      }
      if (hint) hint.textContent=data.heroes[id].name+" · "+position(id)+"位";
    }
    function move(element) {
      const id=focus??ids[0],other=ids.find(v=>position(v)===element);
      if (other===id) return;
      if (preview) {
        if (other!=null) sample[other]=sample[id];
        sample[id]=element;
      } else state.move(id,element);
      sound("wa028");
      focus=null;update(id);
    }
    function choose(id) {
      if (focus!=null && focus!==id) return move(position(id));
      focus=focus===id?null:id;
      update(id);
    }
    pic("lineup/frame",631,18);
    pic("lineup/roleframe",0,0);
    pic("lineup/zhenlie",99,91);
    const canvas=rect(node(book,"canvas","gFormation"),10,60,620,487);
    canvas.width=1240;canvas.height=974;
    for (let i=0;i<4;i++) {
      const id=ids[i];
      if (id==null) {pic("lineup/nobody",52+i*80,27);continue;}
      const hero=data.heroes[id];
      const leader=["jingtian","xuejian","longkui","zixuan","changqing"][id];
      const head=icon(hero.name,"lineup/head"+id,52+i*80,27,()=>lead(id),
        canLead && i===0?"lineup/"+leader+"_lead":null);
      head.dataset.sound="wa001";
      head.classList.add("gTeamHead");
      tintHead(head,id);
      head.title="队长 · "+hero.name;
      const top=47+i*124;
      pic("lineup/plankup",678,top);
      pic("lineup/plankdw",678,top+113);
      text(hero.name,680,top+18,60,19,"gCyan gCenter");
      let flags=preview?previewAI.get(id)??0:profileOf(state.members[id]);
      const bits=[0,2,1,3,4,5];
      const options=[];
      function refresh() {
        for (const [n,el] of options.entries()) {
          const active=!!(flags&(1<<bits[n]));
          const label=["攻击","特技","仙术","物品",active?"谨慎":"全力",active?"AI":"手动"][n];
          el.disabled=n!==5 && !(flags&32);
          el.title=hero.name+" · "+label;
          el.setAttribute("aria-label",el.title);
          el.setAttribute("aria-pressed",String(active));
          el.replaceChildren();
          pic("lineup/lineup"+n+Number(active),0,0,72,25,el);
        }
      }
      for (const [j,n] of [0,3,1,2,4,5].entries()) {
        const el=hit("",638+72*(j%2),top+38+Math.floor(j/2)*25,72,25,()=>{
          flags=toggleProfile(flags,bits[n]);
          if (preview) previewAI.set(id,flags);
          else state.members[id].ai=flags;
          refresh();
        });
        el.classList.add("gStrategy");
        options[n]=el;
      }
      refresh();
      const actor=hit("选择"+hero.name,0,0,59,110,()=>choose(id));
      actor.hidden=true;
      actor.classList.add("gActor");
      actor.dataset.sound="silent";
      actors.set(id,actor);
    }
    for (const element of positions) {
      const tile=hit(element,0,0,105,66,()=>move(element));
      tile.hidden=true;
      tile.classList.add("gPoint");
      tile.dataset.sound="silent";
      tiles.push(tile);
    }
    update(ids[0]);
    formationScene(canvas,data,ids,position,()=>focus,actors,tiles).catch(error=>{
      if (canvas.isConnected) notice("队列加载失败");
      console.error(error);
    });
  }

  let swordEntry="enter";
  function offerSword(face) {
    const items=new Map();
    const path="muidialog/normal/";
    pic("equip/listframe",52,108,334,394);
    pic("equip/listframe",394,108,334,394);
    pic("sword/purgetitle",401,110);
    pic("system/topbar",43,93,688,18).classList.add("gPurgeBar");
    pic("sword/equipflag",161,77);
    pic("sword/purgeflag",502,77);
    pic("system/bottombar",43,496,697,35).classList.add("gPurgeBar");
    const meter=text("",560,123,120,21,"gCyan");
    const gear=[11,8,7,9,10],tabs=[];
    let kind=gear[0];
    ["weapon","hat","cloth","shoes","adorn"].forEach((key,i)=>{
      const el=icon(categories[gear[i]],"equip/"+key,66+i*66,108,()=>{
        kind=gear[i];update();left.list.scrollTop=0;
      });
      el.classList.add("gOfferTab");
      tabs.push(el);
    });
    const inventory=[...state.inventory.keys()].map(id=>data.items[id]).filter(item=>
      item && item.id!==swordId && gear.includes(item.kind));
    const owned=id=>state.inventory.get(id)||0;
    const amount=id=>items.get(id)||0;
    const total=()=>[...items].reduce((sum,[id,n])=>sum+data.items[id].ancient*n,0);
    function transfer(item,adding) {
      const n=amount(item.id);
      if (adding) {
        if (!offering(item)) return notice("该装备无“古”值，\n不能用于净化。");
        if (total()+item.ancient>300) return notice("无法容纳");
        if (n>=owned(item.id)) return;
        items.set(item.id,n+1);
      } else if (n>1) items.set(item.id,n-1);
      else items.delete(item.id);
      update();
    }
    function column(x,adding) {
      const title=adding?"装备选择":"净化材料";
      for (const [name,dx] of [["名称",8],["数量",137],["古",178],["价格",210]])
        text(name,x+dx,167,48,19);
      const list=rect(node(book,"div","gOfferList"),x,186,256,276);
      list.setAttribute("aria-label",title);
      const col={list,sort:adding?"price":null,reverse:false};
      for (const [i,key,label] of [[0,"price","价格"],[1,"ancient","古"]]) {
        icon(title+label+"序",i?"sword/sortgu":common+"sortprice",x+54+i*102,474,()=>{
          col.reverse=col.sort===key && !col.reverse;
          col.sort=key;update();list.scrollTop=0;
        });
      }
      const bar=common+"scroll/scrollbar";
      rect(node(book,"div","gTrack"),x+261,186,35,277);
      for (const [frame,y,label,n] of [[4,198,"上移",-1],[7,431,"下移",1]]) {
        const el=hit(title+label,x+267,y,23,27,()=>{
          if (atEdge(list,n)) return scrollWarning(sound);
          sound("wa001");list.scrollTop+=n*23;
        });
        el.dataset.sound="silent";
        pic(bar+frame,0,0,22,27,el);
      }
      const thumb=pic(bar+"0",x+265,227);
      const slider=rect(node(book,"input","gScroll"),x+265,225,27,204);
      slider.setAttribute("aria-label",title+"滚动");
      slider.type="range";slider.min=0;
      slider.oninput=()=>list.scrollTop=slider.value*23;
      slider.onwheel=e=>{
        e.preventDefault();
        if (atEdge(list,e.deltaY)) scrollWarning(sound);
        else list.scrollTop+=Math.sign(e.deltaY)*23;
      };
      list.onscroll=()=>{
        slider.value=Math.round(list.scrollTop/23);
        thumb.style.top=227+176*slider.value/(Number(slider.max)||1)+"px";
      };
      col.render=()=>{
        const entries=adding?inventory.filter(item=>item.kind===kind && owned(item.id)>amount(item.id)):
          [...items.keys()].map(id=>data.items[id]);
        if (col.sort) entries.sort((a,b)=>(a[col.sort]-b[col.sort])*(col.reverse?-1:1));
        const scroll=list.scrollTop;
        list.replaceChildren();
        for (let i=0;i<Math.max(12,entries.length);i++) {
          const item=entries[i];
          const row=node(list,item?"button":"div","gOfferRow");
          pic("sword/list_grid",0,0,256,24,row);
          if (!item) continue;
          const n=adding?owned(item.id)-amount(item.id):amount(item.id);
          row.setAttribute("aria-label",(adding?"添加":"减少")+item.name);
          row.dataset.sound="wa002";
          for (const v of [item.name,n,item.ancient,Math.floor(item.price/2)]) node(row,"span","",v);
          row.onclick=()=>transfer(item,adding);
        }
        slider.max=Math.max(0,entries.length-12);
        slider.disabled=!Number(slider.max);
        thumb.hidden=slider.disabled;
        list.scrollTop=scroll;list.onscroll();
      };
      return col;
    }
    const left=column(70,true),right=column(412,false);
    function update() {
      tabs.forEach((el,i)=>el.setAttribute("aria-pressed",String(kind===gear[i])));
      left.render();right.render();
      meter.textContent=total()+"/300";
      review.disabled=!items.size;
    }
    const review=icon("确定",path+"yes",226,502,()=>{
      const result=previewPurification(data,state,face,items,section);
      if (!result) return notice("无法净化");
      book.inert=true;
      if (controls) controls.inert=true;
      sound("wa003");
      const box=alertBox=node(dialog,"div","gAlert");
      box.setAttribute("role","alertdialog");
      box.setAttribute("aria-label","净化结果");
      const panel=node(box,"div","gSavePanel gOfferingStats");
      sprite(panel,ui+path+"dlgbackground");
      const stats=node(panel,"div","gPurgeStats");
      node(stats,"span","","属性　 "+face[0]);
      node(stats,"span","","同步率　"+result.sync);
      node(stats,"span","","攻　　 "+result.attack);
      node(stats,"span","","武器技 "+result.skill.name);
      const yes=nativeButton(panel,"确认净化",()=>{
        if (!purify(data,state,face,items,section)) {
          dismiss();notice("无法净化");return;
        }
        sound("wa027");dismiss();pending=null;swordEntry="purify";draw();
      },ui+path+"yes");
      yes.style.left="8%";yes.dataset.sound="silent";
      nativeButton(panel,"取消",dismiss,ui+path+"no").style.left="62%";
      yes.focus({preventScroll:true});
    });
    icon("取消",path+"no",472,502,back);
    update();
  }

  function sword() {
    if (pending) return offerSword(pending.face);
    const count=()=>state.inventory.get(crystalId)||0;
    pic("sword/swordremark",58,2);
    pic("sword/swordframe",258,1);
    pic("sword/longjingshi",674,40);
    pic("sword/wulingcontrol",690,131);
    const skillTitle=text("",305,19,135,24,"gCenter gCyan gSkillTitle");
    const total=text("",687,53,100,22,"gCyan gCenter");
    let emblem;
    function refresh() {
      total.textContent="龙精石 "+count();
      const {element}=swordStats(state);
      skillTitle.textContent=swordSkill(data,state.purified).name;
      emblem?.remove();
      emblem=pic("sword/sword_"+elements[positions.indexOf(element)],468,11);
    }
    refresh();
    const intro="不祥之剑得饮万人厉血，终成魔入凶，达纵横六界之力，惜经千年辗转，无人护持，神威更不如初，惟以龙精石、及其余加身器物净化，当于持拿者手中重显其威。";
    const info=text(intro,81,47,181,266,"gCyan gSwordInfo");
    const hint=(el,value)=>{
      el.removeAttribute("title");
      el.onmouseenter=el.onfocus=()=>info.textContent=typeof value==="function"?value():value;
      el.onmouseleave=el.onblur=()=>info.textContent=intro;
    };
    const zone=(name,x,y,w,h,value)=>{
      const el=hit(name,x,y,w,h,()=>{});
      el.classList.add("gHintZone");
      hint(el,value);
    };
    if (testing) {
      const {events,regions}=data.flight;
      if (state.flightPreview==null) previewFlight(state,events,events[0].stage);
      const select=node(controls,"select");
      select.setAttribute("aria-label","御剑进度");
      select.add(new Option("御剑未开启",0));
      for (const event of events) {
        const change=event.commands.find(([op])=>op===125)[1];
        const label=event===events[0]?"蛮州初启":regions[change[0]].name+(change[1]===1?"（仅显示）":"");
        const option=new Option("御剑 · "+label,event.stage);
        option.title=event.title;
        select.add(option);
      }
      // M25/1001 is a story gate without a new SCE 125 map command.
      select.add(new Option("御剑 · 新仙界重逢后",151100));
      select.value=String(state.flightPreview);
      select.onchange=()=>{
        previewFlight(state,events,+select.value);
        flightButton.hidden=!state.swordFlight;
      };
    }
    async function fly() {
      const city=testing?field?.city:story.city();
      if (city==="Q14") return notice("鬼界外围不能御剑飞行");
      if (!state.swordFlight || !Object.values(state.worldRegions).some(Boolean))
        return notice("大地图尚未开启");
      const blocked=(testing?field:story)?.flightBlock();
      if (blocked) return notice(blocked);
      try {
        const target=await swordFlight(data,state,city,story.themeId());
        if (!target) return;
        if (!testing && !story.canLand(target)) return notice("当前剧情尚未开放"+target.label+"。");
        close();
        if (field) field.arrive(target);
        else if (testing) story.exploreDestination({...target,flightPreview:state.flightPreview});
        else story.land(target);
      } catch(e) {notice(e.message);}
    }
    const flightButton=icon("御剑飞行","sword/yjfx",508,27,fly);
    flightButton.hidden=!state.swordFlight;
    hint(flightButton,"所谓“仙剑”，可翔于九天之上，御风而飞。虽关山万里，倏忽即至。");
    // Sword flight remains available after forging the Demon Suppressing Sword.
    if (!previewMenu() && state.members[0].equipment[0]!==swordId) {
      info.textContent="景天未装备魔剑，无法净化。";
      skillTitle.textContent="";
      emblem.remove();
      return;
    }
    zone("剑技",305,11,145,31,()=>{
      const {attack,element,sync}=swordStats(state);
      return swordSkill(data,state.purified).description+"\n\n同步率："+sync+"\n属性：　"+element+"\n攻击力："+attack;
    });
    zone("五灵属性",459,3,46,44,"物之所以生，未必浑然天成，却终依自然造化，故有五灵栖于剑魂，而繁于变幻。此处表征暗合前次净化所选之阴阳五灵，过往行止一览无余。");
    zone("龙精石",682,51,104,83,"龙，乃行云布雨之神兽，春分登天，秋分潜渊，历经万劫而神魂不损，一旦身死形灭，精气聚为珍物龙精石，暗藏龙形，荧迫冷月，足以容纳灵力数百，为净化魔剑不可或缺之物。");
    const blade=model("pol",data.assets["sword/data/sword.pol"],299,78,184,365,section?Math.PI:0);
    blade.classList.add("gBlade");
    blade.dataset.entry=swordEntry;
    swordEntry="enter";
    blade.dataset.yaw=section?Math.PI:0;
    blade.dataset.runes=runeProgress(state.purified).join("");
    zone("魔剑剑身",337,84,108,355,"世间不独魔剑通灵，而岁及千年，凡加身之器物亦多有命凶命吉、寿长寿短，其年月深浅以“古”为度，年代久远者多，颜色如新者寡。净化魔剑之器物当以“古”值裕足者为佳，灵力传龙精石、加魔剑身，便成全净化。待阴阳五灵悉数完满，则威慑宇内，六界罕有匹敌。");
    model("pol",data.assets["sword/data/ljs.pol"],705,76,53,54,0,.18,true);
    function face() {
      const el=icon(section?"切换至阴面":"切换至阳面","sword/"+(section?"positive":"lunar"),287,468,()=>{
        section=1-section;
        blade.dataset.yaw=section?Math.PI:0;
        blade.dispatchEvent(new CustomEvent("turnblade",{detail:+blade.dataset.yaw}));
        el.remove();face();
      });
      hint(el,"万物负阴而抱阳，魔剑亦分阴阳两面，可观之。");
    }
    face();
    elements.forEach((el,i)=>{
      const element=positions[i],y=147+74*i,key="sword/wulingbtn/"+el;
      const trait=["水之润下，无孔不入","火之炎上，无物不焚","雷之肃敛，无坚不摧","风之肆拂，无阻不透","土之承载，无所不容"][i];
      zone(element+"灵",688,198+74*i,90,18,"欲求五灵神通，阴阳缺一不可，两者皆获净化，方可以"+element+"之力驱使魔剑。");
      if (["阴","阳"].every(side=>state.purified.has(element+side))) {
        const full=pic(key+"_perfect",687,y-6);
        full.classList.add("gPerfect");full.dataset.element=element;
        zone(element+"灵已净化",690,y,84,51,trait+"，"+element+"灵已附魔剑周身，只待天时轮转而收发。");
        return;
      }
      for (const n of [0,1]) {
        const part=key+(n?"_positive":"_lunar"),label=element+"阴阳"[n];
        const done=state.purified.has(label);
        const half=icon(label,part,690+n*42,y,()=>{
          if (done) return notice("此面已净化");
          if (!matchesFace(label,section)) return notice("请旋转魔剑");
          if (!count()) return notice("没有龙精石，\n无法进行净化");
          if (!testing && !state.swordPurifying) return notice("尚未开放净化");
          pending={face:label};draw();
        },done?part+"_over":null);
        if (done) half.dataset.purified=label;
        hint(half,done?trait+"，"+element+"灵已附魔剑周身，只待天时轮转而收发。":
          element+"之"+(n?"阳":"阴")+"面，因年深日久，其形不可辨识，施以净化之道，或可引发"+element+"灵神力。");
      }
    });
    if (testing) button(controls,"补充龙精石",()=>{
      state.inventory.set(crystalId,count()+1);refresh();
    });
  }

  function journal() {
    const keys=["gods","immortal","ghost","demon","human","magic"],labels="神仙鬼妖人魔";
    const demo=previewMenu();
    const {groups,pages,progress}=catalogue(data,state,demo);
    const entries=pages[section];
    const index=Math.max(0,entries.findIndex(m=>m.id===selected)),m=entries[index];
    const unread=i=>i<6?state.unreadMonsters:i===6?state.unreadCorpses:state.unreadThefts;
    const fresh=!demo && m && unread(section).delete(m.id);
    const nextNew=i=>!demo && pages[i].find(entry=>unread(i).has(entry.id));
    function turn(i,id) {
      if (i===section && id===m?.id) return;
      turnDirection=i===section?Math.sign(entries.findIndex(entry=>entry.id===id)-index):Math.sign(i-section);
      section=i;selected=id;draw();
    }
    const tabs=rect(node(book,"div","gCatalogue"),43,15,540,42);
    ["妖物","尸块","偷取"].forEach((label,i)=>{
      const first=i?i+5:Math.max(0,pages.slice(0,6).findIndex(group=>group.length));
      const el=button(tabs,label+" "+progress[i].join("/"),()=>turn(first,pages[first][0]?.id),
        i?section===first:section<6);
      if (i?nextNew(first):races.some((_,j)=>nextNew(j))) el.classList.add("gBookNews");
    });
    const next=pages.findIndex((_,i)=>nextNew(i));
    if (next>=0) button(tabs,"查看新收集",()=>turn(next,nextNew(next).id));
    else if (demo) node(tabs,"span","","完整预览");
    const sheet=(key,x,y,w,h)=>image("justicebook/cvd/"+key+".tga",x,y,w,h);
    const direction=turnDirection;
    turnDirection=0;
    const path="justicebook/";
    keys.forEach((key,i)=>{
      const passed=i<section || (i===section && index>0);
      const label=labels[i];
      const x=passed?6:704;
      const el=icon(label,path+key,x,85+i*50,()=>{
        if (section===i && !index) return;
        turnDirection=i>section?1:-1;change(i);
      });
      el.classList.add("gBookmark");
      if (nextNew(i)) el.classList.add("gBookNews");
      const base=path+(passed?"pass":"")+key+"0";
      el.replaceChildren();
      for (const frame of [i===section?path+key+"1":base,path+key+"1",path+key+"1"])
        sprite(el,ui+frame);
      if (passed) el.classList.add("gPassed");
    });
    const leftCover=sheet("b",43,69,347,458);
    sheet("c",390,69,348,458);
    const leftPage=sheet("e",65,86,325,422);
    sheet("d",390,86,324,422);
    if (!direction) {
      leftCover.classList.add("gReveal");
      leftPage.classList.add("gReveal");
    }
    const leaf=rect(node(book,"div","gLeaf"),390,direction?86:69,direction?325:348,direction?422:458);
    leaf.dataset.direction=direction;
    // A reversed turn ends with the opaque front over the right page.
    leaf.onanimationend=()=>leaf.remove();
    const side=(key,back,x,y,w,h)=>{
      const face=sheet(key,x,y,w,h);
      face.classList.add(back?"gBack":"gFront");
      leaf.append(face);
    };
    if (!direction) {
      side("a",false,0,0,348,458);
      side("b",true,0,0,348,458);
      side("e",true,23,17,325,422);
    } else {
      side("d",false,0,0,325,422);
      side("e",true,0,0,325,422);
    }
    const start=book.children.length;
    for (const dir of [-1,1]) {
      const left=dir<0;
      let dest=section,next=entries[index+dir];
      if (!next && section<6) {
        for (dest+=dir;dest>=0 && dest<6;dest+=dir) {
          next=pages[dest].at(left?-1:0);
          if (next) break;
        }
      }
      const el=icon(left?"上一页":"下一页",path+(left?"pgup":"pgdw"),left?69:690,368,
        ()=>turn(dest,next.id),next?null:path+(left?"unup":"undw"));
      el.disabled=!next;el.dataset.sound="wa016";
      el.classList.add("gPageTurn");
    }
    if (fresh) rect(node(book,"span","gNewSeal","新"),section<6?342:642,107,31,31);
    if (section<6 && m) {
      monsterPage(m,labels[section]+(index+1),groups[section].length,entries.length,turn);
    } else {
      const left=rect(node(book,"div","gRegister gRegisterIndex"),78,101,301,392);
      const right=rect(node(book,"div","gRegister"),401,101,282,392);
      if (section<6) {
        node(left,"h3","",labels[section]+"族　0/"+groups[section].length);
        node(left,"p","","尚未击败此类敌人");
        node(right,"h3","","降妖谱");
        node(right,"p","","击败敌人后，可在六类书签中翻阅其图鉴。");
        node(right,"p","","选择上方的尸块或偷取，查看物品来源和收集条件。");
      } else {
        const corpse=section===6;
        const list=node(left,"div","gRegisterList");
        entries.forEach((entry,i)=>{
          const el=button(list,data.items[entry.id].name,()=>turn(section,entry.id),i===index);
          node(el,"span","",demo?"预览":entry.known?"已收集":"未收集");
          if (!demo && unread(section).has(entry.id)) el.classList.add("gBookNews");
        });
        list.scrollTop=list.children[index].offsetTop-list.offsetTop-4*list.children[index].offsetHeight;
        const item=data.items[m.id];
        node(right,"h3","",item.name);
        node(right,"p","",demo?"图鉴预览":(m.known?"已收集":"未收集")+"　持有 "+(state.inventory.get(m.id)??0));
        node(right,"div","gRegisterInfo",item.description.replace(/\n+/g,"\n"));
        node(right,"h4","",corpse?"尸块获得条件":"偷取来源");
        for (const source of m.sources) {
          const rule=source.corpse;
          const status=corpse?data.skills.find(s=>s.id===rule.skill).name+" · "+rule.chance+"%":
            demo?"可偷取":state.stolenFrom.has(source.id)?"已得手":"未得手";
          const link=button(right,source.name+"　"+status,()=>turn(races.indexOf(source.race),source.id));
          link.disabled=!demo && !state.defeatedMonsters.has(source.id);
        }
        node(right,"p","",corpse?"阵心无人时，以指定招式击杀。战斗胜利后需有背包余量。":
          "飞龙探云手或摘星手套偷得物品后登记。同种物品只计一次。");
      }
    }
    for (const el of [...book.children].slice(start)) el.classList.add("gReveal");
  }

  function monsterPage(m,number,total,count,turn) {
    model("idle",m.mesh,139,191,174,188,.18,.08);
    text(m.name,81,94,23,190,"gVertical");
    text(m.stats[0],126,411);
    text(m.stats[2],126,440);
    colorOrder.forEach((k,i)=>text("水火雷风土"[i]+m.stats[k],[100,162,222,283,345][i],470,42,22));
    [m.stats[3],m.stats[4],m.stats[5],m.stats[6],m.experience].forEach((v,i)=>text(v,466,108+28*i,52));
    m.skills.forEach((id,i)=>text(data.skills.find(s=>s.id===id)?.name||"",550,133+i*27,138,20));
    text(m.description,428,262,244,222,"gInfo gLore");
    text(number,677,475,38);
    const links=rect(node(book,"div","gBookLinks"),122,108,216,78);
    node(links,"span","",number[0]+"族　"+count+"/"+total);
    if (m.corpse) button(links,"尸块 · "+data.items[m.corpse.item].name,()=>turn(6,m.corpse.item));
    if (m.steal.item && m.steal.count>0)
      button(links,"偷取 · "+data.items[m.steal.item].name,()=>turn(7,m.steal.item));
  }

  function savePrompt(message,action,refreshIndex) {
    sound("wa003");
    book.inert=true;
    if (controls) controls.inert=true;
    const box=alertBox=node(dialog,"div","gAlert");
    box.setAttribute("role","alertdialog");
    box.setAttribute("aria-label",message);
    const panel=question(data,box,message,async()=>{
      if (box.ariaBusy) return;
      if (!action) return dismiss();
      box.ariaBusy="true";panel.inert=true;
      try {await action();if (box===alertBox) dismiss();}
      catch (e) {
        if (box!==alertBox) return;
        if (refreshIndex!=null) box.dataset.changed=String(refreshIndex);
        dismiss();savePrompt(e instanceof SaveError?e.message:section?"读取失败，请检查存档或场景资源":"保存失败，请检查浏览器存储空间");
      }
    },action?dismiss:null);
    return panel;
  }
  function validateSlot(save) {
    if (!testing) story.validateSave(save);
    else if (save.scene?.explorer) field?.validateExplorer(save.scene.explorer);
  }
  function manageSaves() {
    book.inert=true;
    if (controls) controls.inert=true;
    alertBox=node(dialog,"div","gAlert gArchive");
    saveManager(alertBox,testing,selected===temporarySlot?null:selected,validateSlot,dismiss,story.arcContext);
  }
  const shownSlots=new Map();
  function requestSlot(slot,source,expected) {
    if (alertBox) return;
    const i=slot??selected;
    if (isLoadOnly(i) && !section) return;
    let current;
    try {
      const shown=expected??shownSlots.get(i);
      if (shown) unchanged(shown);
      current=inspectSlot(testing,i,validateSlot);
    } catch (e) {
      if (e instanceof SaveError) {
        if (page==="memories") memories(i);else draw();
        return savePrompt(e.message);
      }
      return savePrompt("请检查浏览器存储权限");
    }
    source??=Number(current.recovered);
    const saved=source?current.backup:current.primary;
    if (current.blocked && !(section && saved)) return savePrompt(current.blocked.message);
    if (section) {
      if (!saved) return savePrompt("空记录，“读取”失败");
      const failed=current.failed[source],other=1-source;
      const label=source?"备份":i===temporarySlot?"临时存档":"原记录";
      const message=failed?"上次进场失败，重试"+label+"？":
        source?(current.recovered?"原记录不可用，读取备份？":"读取备份？"):
        isLoadOnly(i)?"读取"+slotName(i)+" · "+saved.scene.stage+"？":"您确定要“读取”此记录？";
      const panel=savePrompt(message,async()=>{
        unchanged(current);
        if (testing) {
          if (field && saved.scene?.explorer) {
            await field.resume(saved.state,saved.scene.explorer);
            demoTimer.reset(saved.ms);
            close();
            return;
          }
          state=saved.state;
          if (field) field.restore(state);else demo=state;
          if (field?.maze) {
            await field.change(state.party[0]);
            field.snapshot(background);
          }
          alignLeader();role=state.party[0];previousBars.clear();
          demoTimer.reset(saved.ms);demoTimer.run(true);
          switchPage("state");
        } else {
          const route=location.hash;
          try {
            await story.restore(saved,()=>{
              if (location.hash!==route || !dialog.open) throw new SaveError("读档已取消");
              unchanged(current);
            });
          } catch (error) {
            if (error instanceof RestoreError) {
              recordRestore(current,source,true);
              throw new SaveError(error.message+"，可重试"+(current.primary && current.backup?"或选择另一份":""));
            }
            throw error;
          }
          recordRestore(current,source,false);
          if (location.hash!==route) {parked=false;return;}
          close();
        }
      },i);
      if (!testing && current.primary && current.backup && current.raw[0]!==current.raw[1]) {
        const alternate=(current.failed[other]?"重试":"读取")+(other?"备份":"原记录");
        button(panel,alternate,()=>{
          dismiss();
          requestSlot(i,other,current);
        }).className="gOtherSave";
      }
      if (source || failed || !testing && current.backup) {
        node(panel,"span","gSaveSource",label+" · "+(saved.scene?.stage??"菜单测试")+" · "+saved.state.money+" 文");
      }
      return;
    }
    if (!canSave()) return;
    if (!testing && !story.checkpoint()) return savePrompt("请在剧情自由行动时保存");
    savePrompt(saved?"您确定要“覆盖”此记录吗？":"您确定要将游戏“保存”到此记录吗？",()=>{
      const scene=testing?(field?{stage:field.name,explorer:field.checkpoint()}:null):story.checkpoint();
      writeSlot(testing,i,state,scene,(testing?demoTimer:story.timer).read(),background,validateSlot,current);
      sound("wa029");
      draw();
    },i);
  }
  // The title has its own background and no party, toolbar or settings session.
  function memories(index=null) {
    fromTitle=true;testing=false;field=null;
    page="memories";section=1;offset=0;selected=index;pending=null;
    show("gMemories");
    book=node(dialog,"div","gBook");
    controls=null;
    rect(sprite(book,titleRoot+"jdhy/background"),0,0,800,600);
    slotList();
    rect(button(book,"存档管理",manageSaves),536,550,162,42).className="gManageSaves";
    rect(nativeButton(book,"返回",back,titleRoot+"sub_exit"),744,536,56,64);
    fit();
  }
  function settings() {
    pic("system/frame",674,39);
    slotList();
    for (const [i,key] of ["system/save","system/load"].entries()) {
      const tab=icon(i?"读取进度":"储存进度",key,i?398:144,0,()=>{
        if (!i && !canSave()) return;
        if (!i && isLoadOnly(selected)) {selected=0;offset=0;}
        section=i;draw();
      },key+"1");
      tab.setAttribute("aria-pressed",String(section===i));
      if (!i && !canSave()) {
        tab.setAttribute("aria-disabled","true");
        tab.dataset.sound="wa004";
        tab.style.opacity=".45";tab.title="迷宫中须在存档点保存";
      }
      if (section!==i) {
        tab.replaceChildren();
        for (const suffix of ["0","on","1"]) sprite(tab,ui+key+suffix);
      }
    }
    systemControls();
  }
  function slotList() {
    const list=node(book,"div","gSlotList");
    pic("system/topbar",39,22,null,null,list);
    pic("system/bottombar",40,499,null,null,list);
    // In the campaign use the native scroll track for the whole list.
    const grouped=page==="memories" || !!controls;
    let prev,next,steps,picker,order,history;
    if (grouped) {
      const nav=node(controls??book,"div","gSlotNav");
      if (!controls) rect(nav,72,550,452,42);
      steps=node(nav,"div","gSlotSteps");
      prev=button(steps,"上一组",()=>jump(group-1));
      picker=node(steps,"select");
      picker.setAttribute("aria-label","存档分组");
      slotGroups.forEach(({label},i)=>node(picker,"option","",label).value=i);
      picker.onchange=()=>{sound("wa001");jump(+picker.value);};
      next=button(steps,"下一组",()=>jump(group+1));
      order=node(steps,"span","","临时存档＋5 个自动档");
      history=!testing && section && button(nav,"自动存档",()=>jump(group===-1?manualGroup:-1));
    }
    let group,manualGroup=0,indexes,last,autos;
    const rows=node(list,"div","gSaves");
    // A row is a single target, including the portrait, text and thumbnail.
    // Count the gap between taps, not the duration of the second press.
    let down,lastTap,lastTouch=-Infinity;
    const cancelTap=()=>{down=lastTap=null;};
    const moved=e=>Math.hypot(e.clientX-down.x,e.clientY-down.y)>14;
    rows.onpointerdown=e=>{
      const row=e.target.closest(".gSaveRow");
      if (e.pointerType!=="touch" || !e.isPrimary || !row || down) return cancelTap();
      // Keep capture on the list. Scrolling replaces the row under the finger.
      if (e.isTrusted) rows.setPointerCapture(e.pointerId);
      down={row,id:e.pointerId,x:e.clientX,y:e.clientY,time:e.timeStamp,
        stride:Math.max(1,row.getBoundingClientRect().height),origin:offset};
    };
    rows.onpointercancel=cancelTap;
    rows.onlostpointercapture=e=>{if (down?.id===e.pointerId) cancelTap();};
    rows.oncontextmenu=e=>e.preventDefault();
    rows.onpointermove=e=>{
      if (down?.id!==e.pointerId || !down.drag && !moved(e)) return;
      const dy=down.y-e.clientY;
      if (!down.drag && Math.abs(dy)<Math.abs(e.clientX-down.x)) return cancelTap();
      down.drag=true;
      lastTap=null;
      const next=Math.max(0,Math.min(last,down.origin+Math.round(dy/down.stride)));
      if (offset!==next) scroll(next,true);
      if (next===0 && dy<0 || next===last && dy>0) {
        down.y=e.clientY;down.origin=next;
      }
    };
    rows.onpointerup=e=>{
      if (e.pointerType!=="touch") return;
      lastTouch=e.timeStamp;
      if (down?.id!==e.pointerId || down.drag || moved(e) || e.timeStamp-down.time>450)
        return cancelTap();
      const tap=down;
      down=null;
      if (lastTap?.row===tap.row && tap.time-lastTap.time<=550) {
        lastTap=null;
        requestSlot(slotIndex(tap.row.dataset.index));
      } else {
        lastTap={row:tap.row,time:e.timeStamp};
        tap.row.click();
      }
    };
    // We handled the tap above. Never send a compatibility click to the
    // confirmation dialog that just appeared under the finger.
    rows.addEventListener("touchend",e=>e.preventDefault(),{passive:false});
    function highlight() {
      for (const row of rows.children) row.setAttribute("aria-pressed",String(slotIndex(row.dataset.index)===selected));
    }
    // At the end of the list show the entire automatic group in one view.
    const visibleRows=()=>indexes[offset]===temporarySlot?6:5;
    function populate(dragging=false) {
      if (!dragging) cancelTap();
      shownSlots.clear();
      rows.replaceChildren();
      const count=visibleRows(),height=460/count,dy=(height-92)/2;
      rows.classList.toggle("gCompactSaves",count===6);
      for (let n=0;n<count;n++) {
        const i=indexes[offset+n],y=40+n*height;
        const row=rect(button(rows,"",()=>{selected=i;highlight();}),11,y,609,height);
        row.setAttribute("aria-label",slotName(i));
        row.className="gSaveRow";row.dataset.index=i;
        row.ondblclick=e=>{if (e.timeStamp-lastTouch>500) requestSlot(i);};
        for (let j=0;j<3;j++) pic("system/note"+j,0,0,609,height,row);
        if (i===temporarySlot) rect(node(row,"span","gIndex",slotName(i)),25,27+dy,38,38);
        else rect(node(row,"span","gIndex",isAuto(i)?"自"+(autoSlots.indexOf(i)+1):i+1),26,34+dy,36,22);
        pic("system/"+(section?"dq":"cc"),61,14+dy,29,64,row);
        let slot;
        try {
          slot=autos?.find(s=>s.index===i)??inspectSlot(testing,i,validateSlot);
          shownSlots.set(i,slot);
          if (!slot.save && slot.blocked) throw slot.blocked;
        }
        catch {rect(node(row,"span","gCyan","无法读取"),320,30,120,20);continue;}
        const {save,recovered}=slot;
        if (!save) continue;
        save.state.party.forEach((id,j)=>pic("system/"+names[id],94+j*56,14+dy,60,60,row).classList.add("gSaveFace"));
        const info=rect(node(row,"span","gCyan gSave"),320,8,164,height-16);
        const stage=(slot.retry?"[待重试] ":"")+(recovered?"[备份] ":"")+(save.scene?.stage??"菜单测试");
        const stamp=isLoadOnly(i) && save.savedAt?new Date(save.savedAt):null;
        const timeLine=isAuto(i) && stamp?["保存",stamp.toLocaleString("zh-CN",{month:"2-digit",day:"2-digit",
          hour:"2-digit",minute:"2-digit",hour12:false})]:["时间",duration(save.ms)];
        for (const [key,value] of [timeLine,["金钱",save.state.money],["地点",stage]]) {
          const line=node(info,"span");
          node(line,"span","",key+"：");
          line.append(String(value));
        }
        row.title=stamp?[stage,stamp.toLocaleString(),duration(save.ms)].join(" · "):stage;
        if (save.shot) {
          const shot=count===6?rect(node(row,"img"),496,8,80,60):rect(node(row,"img"),490,11,93,69);
          shot.alt="";shot.src=save.shot;
        }
      }
      highlight();
    }
    const track=rect(node(list,"div","gTrack"),640,65,12,438);
    const range=rect(node(list,"input","gScroll"),632,69,26,430);
    range.type="range";range.min=0;
    range.setAttribute("aria-label","存档滚动");
    const thumb=pic(common+"scroll/scrollbar0",633,69,null,null,list);
    const arrows=[];
    function jump(dest,initial=false) {
      const withAutos=!testing && section && (!grouped || dest===-1);
      autos=null;
      indexes=manualSlots;
      if (grouped) {
        group=dest;
        if (group===-1) indexes=[];
        else {
          manualGroup=group;
          indexes=slotGroups[group].indexes;
        }
        order.hidden=group!==-1;
        steps.classList.toggle("gAutoList",group===-1);
        prev.disabled=group===0;
        next.disabled=group===slotGroups.length-1;
        picker.value=manualGroup;
        if (history) history.textContent=group<0?"手动存档":"自动存档";
      }
      if (withAutos) {
        try {autos=autoHistory(validateSlot);} catch {autos=null;}
        indexes=indexes.concat(temporarySlot,autos?.map(s=>s.index)??autoSlots);
      }
      last=indexes.length-(withAutos?6:5);
      range.max=last;
      for (const el of [track,range,thumb,...arrows]) el.hidden=!last;
      if (!initial) {selected=indexes[0];offset=0;}
      const pos=indexes.indexOf(selected);
      scroll(Math.max(0,Math.min(last,Math.max(offset,pos-4))));
    }
    function scroll(next,dragging=false) {
      offset=next;range.value=next;
      thumb.style.top=69+offset/(last||1)*402+"px";
      if (selected!=null) selected=indexes[Math.max(offset,Math.min(offset+visibleRows()-1,indexes.indexOf(selected)))];
      populate(dragging);
    }
    range.oninput=()=>scroll(+range.value);
    book.onwheel=e=>{e.preventDefault();scrollList(offset,Math.sign(e.deltaY),last,sound,scroll);};
    for (const [label,key,y,n] of [["上移","pgup",41,-1],["下移","pgdw",502,1]]) {
      const arrow=icon(label,"system/"+key,633,y,()=>scrollList(offset,n,last,sound,scroll,true),null,list);
      arrow.dataset.sound="silent";
      arrows.push(arrow);
    }
    jump(isLoadOnly(selected)?-1:groupOf(selected??0),true);
  }
  function systemControls() {
    pic("system/musictext",684,366);pic("system/musiceffecttext",728,102);
    function slider(label,x,y,loudEnd,value,apply) {
      const slider=rect(node(book,"input","gSlider"),x,y,30,308);
      slider.type="range";slider.min=0;slider.max=1;slider.step=.01;slider.value=value;
      slider.setAttribute("aria-label",label);
      // Each track widens toward its loud end. Keep pointer input and artwork aligned.
      slider.dir=loudEnd==="top"?"rtl":"ltr";
      const thumbY=()=>y+(loudEnd==="top"?1-slider.valueAsNumber:slider.valueAsNumber)*280;
      const thumb=pic(common+"scroll/scrollbar0",x+2,thumbY());
      slider.oninput=()=>{
        thumb.style.top=thumbY()+"px";
        apply(+slider.value);
      };
    }
    pic("system/musicbar",701,57);pic("system/musiceffect",745,136);
    slider("音乐",695,57,"bottom",player().volume,v=>{
      if (player()===gamePlayer) gamePlayer.volume=v;
      else {$("volume").value=v;$("volume").oninput();}
    });
    slider("音效",739,136,"top",effectsVolume,setEffectsVolume);
    icon("离开游戏","system/exitgame",697,456,()=>savePrompt("真的要退出游戏吗？",()=>{
      if (!testing && location.hash==="#game") {
        close();
        story.returnToStart();
        return;
      }
      if (field) close();
      $("gameTab").click();
    }));
    if (!controls) return;
    node(controls,"span","",(testing?"测试存档":"剧情存档")+" · 双击或回车");
    button(controls,"存档管理",manageSaves);
    if (field || !testing && !fromTitle && story.started()) {
      button(controls,"检查并脱困",()=>{
        const session=field??story;
        const result=session.recover();
        session.snapshot(background);
        notice(result);
      });
    }
    if (!testing && section && latestAuto()) button(controls,"读取自动存档",()=>{
      const slot=latestAuto();
      if (slot) requestSlot(slot.index,undefined,slot);
      else draw();
    });
    button(controls,"画面设置",()=>openGraphics(dialog));
  }
  function latestAuto() {
    try {return autoHistory(story.validateSave).find(s=>s.save && !s.retry);}
    catch {return null;}
  }
  function openSlots(load,viaTitle=false,savePoint=false) {
    open(viaTitle);atSavePoint=savePoint;switchPage("system");
    if (load) change(1);
  }
  return {open,enter,title,suspend,visibility:story.visibility,inCampaign:story.inCampaign,openSlots,click:()=>sound("wa001"),test:scene=>open(false,true,scene)};
}
