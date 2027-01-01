import {gameTime,gameAudio,awaitGesture,pauseEffect} from "./activity.js";
import {mediaRetry,refreshReads} from "./network.js";
import {fullscreenButton,movieBackdrop} from "./fullscreen.js";
import {menuScrollFeedback} from "./menu-scroll.js";
import {assetURL} from "./resources.js";
import {modelSelector} from "./model-quality.js";
import {battleOrders,attack,aimed,abilityOrder,manualTarget,automaticBit,profileOf,globalProfile,costsTurn,rememberOrder} from "./combat-orders.js";
import {weaponHit,itemDenial,consumeBattleItem,commandDenial,lootHint,payTechnique,skillDenial,techniqueHit} from "./combat-techniques.js";
import {comboCommand,comboHit} from "./combat-combo.js";
import {has,applyStates,physicalState} from "./combat-status.js";
import {swordCommand,swordReady,swordHit,gainSword,fieldMember,roster,attackRange,candidates,groupTargets,advance,charge,receiveHit,spendTurn,fleeChance,
  lockAim,resolveTargets,full,home,allySlot,intercept,reflects,criticalRoll,strike,magicDamage,monsterActor,release,payMagic,recover,attackItem} from "./combat-rules.js";
import {enemyCommand,enemyHit,enemyRound,reinforcements,scatter} from "./combat-enemy.js";
import {createStage} from "./combat-stage.js";
import {battleSounds} from "./combat-physical.js";
import {battleHud} from "./combat-hud.js";
import {configure} from "./combat-setup.js";
import {recordDefeat,settle} from "./combat-rewards.js";
import {recordBattle} from "./justice-book.js";
import {favor,commitBattleFavor} from "./favor.js";
import {results} from "./combat-results.js";

const $=id=>document.getElementById(id);
// Field encounters start after asynchronous loading, often without a live
// user gesture. Never let a deferred retry carry over to the next fight.
function battleMusic(player,url,active) {
  let retries=0;
  const current=()=>active() && player.getAttribute("src")===url;
  const play=()=>player.play().catch(error=>{
    if (!current() || player.error) return; // media errors use the error event
    if (error.name==="AbortError" && !retries++) {
      setTimeout(()=>{if (current() && player.paused) play();},250);
    } else awaitGesture(player);
  });
  player.onerror=()=>{
    if (!current() || !player.error) return;
    const restart=offset=>{
      if (!current()) return;
      player.load();
      if (offset>0) player.currentTime=offset;
      play();
    };
    if (!retries++) setTimeout(()=>{if (player.error) restart(player.currentTime);},350);
    else mediaRetry(player,()=>current() && !!player.error,restart);
  };
  player.src=url;
  play();
}

export async function createSimulator(api) {
  const [game,catalog,models,tracks]=await Promise.all(["game","combat","models","tracks"].map(api));
  const root=$("simulator");
  root.innerHTML=`<form id="simForm"></form><div id="simPlay" hidden></div><p id="simError" role="alert" hidden></p>`;
  const form=$("simForm"),play=$("simPlay"),error=$("simError");
  let background;
  const music=gameAudio(),cues=new Set();
  music.loop=true;
  const practiceOrder=new Map();
  let match,resume=false,fieldReject;
  function leave() {
    if (!match) return;
    match.close();
    match=null;
    for (const cue of cues) cue.pause();
    cues.clear();
    if (resume && (background===$("gameMusic"))===(location.hash==="#game")) background.play().catch(()=>{});
    resume=false;
    play.replaceChildren();
    play.hidden=true;
    form.hidden=false;
  }
  function fail(err) {
    leave();
    if (fieldReject) return fieldReject(err);
    error.hidden=false;
    error.textContent=err.message;
    error.scrollIntoView({block:"nearest"});
  }
  function start(options) {
    error.hidden=true;
    const level=options.events?.find(e=>e.type==="level");
    if (level && options.members.find(m=>m.role===level.role)?.level>=level.value) {
      fail(Error("升级目标须高于当前等级。满级时请更换升级角色或取消角色升级。"));
      return;
    }
    let actors;
    try { actors=roster(game,catalog,options); }
    catch (e) {fail(e);return;}
    const allies=actors.filter(a=>a.ally),foes=actors.filter(a=>!a.ally);
    const alive=a=>a.hp>0 && !a.escaped;
    if (!allies.some(alive)) {fail(Error("至少需要一名存活的参战角色"));return;}
    const pick=list=>list[Math.floor(Math.random()*list.length)];
    const name=a=>a.name+(a.ally?"":" "+(foes.indexOf(a)+1));
    const bag={money:options.money,gu:options.gu,stolen:0,items:new Map(options.inventory),treasureUses:new Map(options.treasureUses),field:!!options.field};
    const orders=battleOrders(game,actors,bag);
    for (const a of allies) {
      a.ai=profileOf(a);
      if (!options.field) a.lastOrder=practiceOrder.get(a.role);
      // A cure followed by the same poison is still a new, battle-only state.
      else for (const [id,state] of a.states) if (id<5) state.fromField=true;
    }
    for (const a of allies) if (a.moneyShield) {
      a.wallet=bag;
      a.onShieldPayment=paid=>stage.cost(a,paid,0);
    }
    let lootUntil=0;
    let stage,active,cleanup,ended=false,cinematic=false,stopMovie;
    function stopTrack() {
      music.onerror=null;
      pauseEffect(music);
      refreshReads();
    }
    const ctx=match={close(){
      ended=true;
      stopTrack();
      stopMovie?.();
      hud.destroy();
      options.preload?.clear();
      sounds.close();
      cleanup?.();
      stage?.dispose();
    }};
    play.innerHTML=`<div class="simToolbar">
      <button id="battleFull"></button>
      <button id="simBack">‹ 返回配置</button>
      <strong>${options.arena.name}</strong><small id="simBag"></small>
      <select id="battleModels" aria-label="战斗角色模型"></select>
      <label><input type="checkbox" id="simMute"> 静音</label>
      <label title="自动行动可能消耗物品、金钱和蛊。取消勾选恢复个人策略"><input type="checkbox" id="simAuto"> 全队自动</label>
      <button id="simWin" class="simPrimary" disabled>一键胜利</button>
    </div>
    <div class="simScreen">
      <canvas aria-label="三维战场"></canvas>
      <div id="battleHud"></div>
      <div id="simAnnouncements">
        <div id="simAmbush" role="status" hidden></div>
        <div id="simEnemyAction" role="status" hidden></div>
      </div>
      <div id="simLootResult" role="status" hidden style="background-image:url(${assetURL('texture/'+catalog.pack+'/'+catalog.result['panel/getitem'])})"></div>
      <div id="simResult" hidden></div>
    </div>
    <div id="simFooter">
      <strong id="simTurn"></strong>
      <span id="simLog" role="status">正在布置战场…</span>
      <small id="simNotice" role="status"></small>
      <div id="simAim" hidden>
        <select id="simTarget" aria-label="选择目标"></select>
        <button id="simConfirm" class="simPrimary">确定</button>
      </div>
    </div>`;
    fullscreenButton($("battleFull"));
    modelSelector($("battleModels"));
    form.hidden=true;
    play.hidden=false;
    const log=$("simLog");
    const winButton=$("simWin"),auto=$("simAuto"),mute=$("simMute");
    // SCE 131 allows either outcome. Only SCE 83 forces a loss.
    const forcedLoss=!!options.script?.mustFail;
    if (options.field) {
      $("simBack").hidden=true;
      winButton.hidden=location.hash!=="#game";
      if (forcedLoss) winButton.textContent="一键失败";
      // Keep the shortcut reachable before the horizontally scrolling controls.
      $("battleModels").before(winButton);
    } else $("simBack").onclick=leave;
    background=$(options.field && location.hash==="#game"?"gameMusic":"audio");
    resume=!background.paused;
    pauseEffect(background);
    music.volume=background.volume;
    music.muted=mute.checked=background.muted;
    const sounds=battleSounds(actors,music.volume,mute.checked,options.preload);
    menuScrollFeedback($("battleHud"),sounds.play);
    menuScrollFeedback($("simResult"),sound);
    mute.onchange=()=>{
      music.muted=mute.checked;
      for (const cue of cues) cue.muted=mute.checked;
      const video=play.querySelector("video");
      if (video) video.muted=mute.checked;
      sounds.mute(mute.checked);
    };
    if (options.music>=0) {
      battleMusic(music,assetURL("audio/"+options.music),()=>match===ctx && !ended);
    }
    function sound(key) {
      // A quick advance to the next award must not cancel a pending cue.
      const cue=gameAudio(assetURL("story/sound/"+key));
      cue.volume=music.volume;
      cue.muted=music.muted;
      cues.add(cue);
      cue.onended=cue.onerror=()=>cues.delete(cue);
      cue.play().catch(()=>cues.delete(cue));
    }
    let draft,mode="idle",intent,anchor,selection=[],rankMenu,formation;
    let lastFrame,carry=0,lastEnemy=-Infinity,noticeUntil=0,queued=null;
    const automated=a=>auto.checked || !!(a.ai&automaticBit);
    const allAuto=()=>allies.filter(alive).every(automated);
    const cancelRepeat=()=>{queued=null;};
    const hud=battleHud($("battleHud"),catalog,game,actors,{command,ability,hover,confirm,cancel,navigate,swap,commitFormation,ground,chooseGuard,commitGuard,
      shortcut,cancelRepeat,stopAuto,commitStrategy,sound:sounds.play,bag,reject});
    function reject(reason) {sounds.play("wa004");notify(reason);}
    function showBag() {
      hud.inventoryChanged();
      const loot=[...(options.field?[]:bag.items)].map(([id,n])=>game.items[id].name+" ×"+n);
      if (bag.stolen) loot.unshift(bag.stolen+" 文");
      $("simBag").textContent=bag.money+" 文 · 蛊 "+bag.gu+(loot.length?"　已偷得 "+loot.join("、"):"");
    }
    showBag();
    const aim=$("simAim"),target=$("simTarget");
    const hint=text=>{log.textContent=text;};
    function notify(text) {
      $("simNotice").textContent=text;
      noticeUntil=gameTime()+2200;
    }
    function finish(win,timeout=false) {
      if (ended) return;
      if (formation) closeFormation(true);
      ended=true;
      stopMovie?.();
      if (win && !timeout) for (const a of foes) if (!a.escaped) a.hp=0;
      $("simLootResult").hidden=true;
      const report=win?settle(game,catalog.experience,actors,bag,options.boost):null;
      stage.finish(report);
      sounds.close();
      hud.destroy();
      $("simFooter").hidden=winButton.hidden=auto.parentElement.hidden=true;
      if (!win && options.field) {
        if (options.script?.continueOnLoss) {
          stopTrack();
          return options.field("loss",allies,bag);
        }
        resume=false;
        // Fade the battle track before playing the retail defeat cue. Restore
        // the volume for WA013 and cancel the fade if we leave this encounter.
        const start=gameTime(),volume=music.volume;
        let frame;
        const fade=now=>{
          now=gameTime(now);
          const progress=Math.min(1,Math.max(0,(now-start)/500));
          music.volume=volume*(1-progress);
          if (progress<1) {frame=requestAnimationFrame(fade);return;}
          stopTrack();
          music.volume=volume;
          cleanup=results($("simResult"),catalog,game,null,allies,null,sound,
            ()=>options.field("loss",allies,bag),true);
        };
        frame=requestAnimationFrame(fade);
        cleanup=()=>{cancelAnimationFrame(frame);music.volume=volume;};
        return;
      }
      stopTrack();
      if (win) {
        $("simBag").textContent=bag.money+" 文 · 蛊 "+bag.gu;
        // Victory requests all three removals. The stage audio bus has closed.
        for (const a of allies) applyStates(a,{removes:[13,16,22]});
        sound("wd020");
        for (const a of report.roles) if (a.penalized) sound("wa048");
      }
      cleanup=results($("simResult"),catalog,game,report,allies,options.events,sound,()=>{
        if (options.field) return options.field("win",report.roles,bag,foes,report);
        options.carry(report.roles);
        leave();
      },!!options.field);
      if (options.field) {
        const button=$("simCarry");
        button.textContent=options.script?"继续剧情":options.sailing?"继续行船":"返回"+options.fieldTitle;
        button.title=button.textContent;
      }
    }
    function clear() {
      if (formation) closeFormation(true);
      cancelRepeat();
      mode="idle";
      active=intent=anchor=null;
      selection=[];
      aim.hidden=true;
      $("simTurn").textContent="";
      stage.mark();
      hud.page(mode,null);
      hint("等待行动…");
    }
    function commands(a) {
      mode="command";
      active=a;
      intent=null;
      aim.hidden=true;
      $("simTurn").textContent=a.name;
      hud.page(mode,a);
      stage.mark();
      hint(swordReady(a)?"魔剑蓄满 · "+a.sword.spell.name+" · 点左下角魔剑发动":"选择指令 · "+rangeLabel[attackRange(a)]+"普攻 · F 快攻 · R 或点头像重复");
    }
    const rangeLabel={single:"单体",row:"横排",column:"纵列",all:"全体"};
    function available() {
      return candidates(actors,active,intent);
    }
    function hover(a) {
      if (mode!=="target") return;
      const valid=available();
      if (!valid.includes(a)) return;
      anchor=a;
      selection=groupTargets(valid,a,intent.range);
      target.value=a.index;
      hud.highlight(valid,selection,intent.range==="all");
      stage.mark(selection);
      if (intent.spell?.id===4101) return hint("飞龙探云手 · "+name(a)+" · "+lootHint(a.steal,game.items));
      hint(intent.label+" · "+rangeLabel[intent.range]+" · "+selection.map(name).join("、"));
    }
    function guardOptions() {
      return allies.filter(t=>t.role>=1 && t.role<=3 && alive(t));
    }
    function showGuard() {
      const choices=guardOptions();
      if (draft && !choices.includes(draft)) draft=null;
      const group=draft?[draft]:[];
      hud.protection(active,choices,draft,anchor);
      hud.highlight(choices,group);
      stage.mark(group);
      hint(draft?"援护"+draft.name+" · 再选取消，确定后消耗行动":"选择援护对象 · 空选确定可解除援护");
    }
    function chooseGuard(a) {
      if (mode!=="protect" || !guardOptions().includes(a)) return;
      anchor=a;
      draft=draft===a?null:a;
      sounds.play("wa001");
      showGuard();
    }
    function commitGuard() {
      if (mode!=="protect" || !ready(active)) return;
      if (commandDenial("protect",active,allies,game)) return cancel();
      if (draft && !guardOptions().includes(draft)) return showGuard();
      const source=active;
      clear();
      sounds.play("wa002");
      launch(source,{kind:"protect",targets:draft?[draft]:[]});
    }
    function ground(x,y) {
      if (mode!=="target" || intent.range==="single") return;
      const choices=available(),point=choices.length && stage.ground(x,y,choices[0].ally);
      if (!point) return;
      const dist=a=>(a.x-point.x)**2+(a.z-point.z)**2;
      confirm(choices.sort((a,b)=>dist(a)-dist(b))[0]);
    }
    function select(cmd,preferred) {
      if (cmd.spell) stage.prepareSpell(cmd.spell.id);
      intent=cmd;
      const valid=available();
      if (!valid.length) {commands(active);notify("当前没有可选目标");return;}
      mode="target";
      hud.page(mode,active);
      aim.hidden=false;
      target.replaceChildren(...valid.map(a=>new Option(name(a),a.index)));
      hover(valid.includes(preferred)?preferred:manualTarget(active,cmd,valid));
    }
    function confirm(a) {
      if (mode!=="target" || !available().includes(a)) return;
      hover(a);
      // A group technique resolves the whole mask in actor order. In
      // particular, the clicked ally must not change 洒金笺's last payment.
      const source=active,cmd=aimed(intent,available(),a);
      clear();
      submit(source,cmd);
    }
    function navigate(key) {
      if (mode==="protect") {
        if (key==="Enter") return chooseGuard(anchor);
        const valid=guardOptions(),step=["ArrowLeft","ArrowUp"].includes(key)?-1:1;
        anchor=valid[(valid.indexOf(anchor)+step+valid.length)%valid.length];
        return showGuard();
      }
      if (key==="Enter") return confirm(anchor);
      const valid=available(),move=["ArrowLeft","ArrowUp"].includes(key)?-1:1;
      if (valid.length) hover(valid[(valid.indexOf(anchor)+move+valid.length)%valid.length]);
    }
    function cancel() {
      cancelRepeat();
      if (!active && allAuto()) return stopAuto();
      if (!active) return;
      sounds.play("wa003");
      if (mode==="protect") stage.mark();
      if (formation) closeFormation(true);
      if (mode==="target" && intent.spell) openList(rankMenu);
      else commands(active);
    }
    function formationChanged() {
      return [...formation].some(([a,original])=>a.element!==original.element);
    }
    function closeFormation(restore) {
      if (restore) {
        for (const [a,original] of formation) Object.assign(a,original);
        stage.relocate(formation.keys(),true);
      }
      formation=null;
      stage.formation(false);
    }
    function commitFormation() {
      if (!formation || stage.moving) return;
      sounds.play("wa003");
      const changed=formationChanged();
      closeFormation(!changed);
      if (!changed) return commands(active);
      spendTurn(active);
      notify(active.name+" 换阵 · 本次行动结束");
      clear();
    }
    async function swap(from,to) {
      if (stage.moving || !formation) return;
      const first=allies.find(a=>a.element===from),second=allies.find(a=>a.element===to);
      if (!first?.hp || (second && !second.hp)) return;
      if ([first,second].some(a=>a && [13,16,17,18].some(id=>has(a,id)))) {
        sounds.play("wa004");notify("定、眠、乱、狂状态不能换位");return;
      }
      const changed=[first,second].filter(Boolean);
      for (const a of changed) {
        // Save each actor's actual home once. Never rewind a hit or a chant.
        const {element,slot,x,z,angle}=a;
        if (!formation.has(a)) formation.set(a,{element,slot,x,z,angle});
        a.element=a===first?to:from;
        a.slot=allySlot(a.element,options.arena.element);
        [a.x,a.z]=home(catalog,a.slot);
      }
      hud.redraw();
      hint(formationChanged()?"收阵消耗本次行动 · 取消恢复原阵位":"已恢复原阵位 · 不消耗行动");
      try {await stage.move(changed);}
      catch(e){if (!ended) fail(e);}
    }
    function openList(kind) {
      if (mode!=="target") sounds.play("wa003");
      mode="list";
      rankMenu=kind;
      aim.hidden=true;
      stage.mark();
      hud.list(active,kind);
      hint(kind==="magic"?"选择仙术 · 四级瞬发":kind==="skill"?"选择特技":bag.field?"选择道具":"选择演练用道具");
    }
    function ability(kind,s,rank) {
      select(abilityOrder(kind,s,rank));
    }
    function shortcut(repeat) {
      if (ended || cinematic || loading || stage.moving || allAuto() || !["idle","command"].includes(mode)) return;
      cancelRepeat();
      if (repeat && (!active || active.reacting)) {
        queued={actor:active};
        return notify((active?.name??"下一位手动队员")+" · 已预输入重复指令");
      }
      if (!active || !ready(active)) return;
      const a=active,cmd=repeat?orders.repeat(a):orders.normal(a);
      if (!cmd) return reject("当前没有可用目标或指令");
      clear();
      sounds.play("wa002");
      submit(a,cmd,repeat);
    }
    function commitStrategy(flags) {
      if (mode!=="strategy" || !active) return;
      const a=active,before=a.ai;
      a.ai=flags;
      syncAuto();
      if (costsTurn(before,flags)) {
        spendTurn(a);
        clear();
        notify(a.name+" · 个人策略已更改，本次行动结束");
      } else commands(a);
    }
    function syncAuto() {
      hud.automation(auto.checked,allies.some(a=>a.ai&automaticBit));
    }
    function stopAuto() {
      if (ended) return;
      auto.checked=false;
      for (const a of allies) a.ai&=~automaticBit;
      syncAuto();
      notify("已停止参战队员的自动战斗");
    }
    function command(key) {
      cancelRepeat();
      if (mode!=="command" || !active) return;
      const a=active;
      const reason=commandDenial(key,a,allies,game);
      if (reason) return reject(reason);
      if (key==="attack") select(attack(a));
      else if (key==="sword") {
        const cmd=swordCommand(a,actors);
        if (!cmd) return;
        clear();
        submit(a,cmd);
      } else if (key==="lineup") {
        sounds.play("wa003");
        mode="formation";
        formation=new Map();
        stage.mark();
        stage.formation(true);
        hud.formation(a);
        hint("拖动或依次点击两个阵位 · 收阵确认 · Esc 取消");
      } else if (key==="ai") {
        mode="strategy";
        hud.strategy(a);
        hint("个人自动 · 谨慎优先救援 · 确认启用消耗本次行动");
      } else if (key==="protect") {
        mode="protect";
        draft=a.protect;
        anchor=draft??guardOptions()[0];
        showGuard();
      } else if (key==="defence" || key==="flee") {
        clear();
        submit(a,{kind:key==="flee"?"flee":"guard",targets:[]});
      } else openList(key);
    }
    function submit(a,cmd,repeating=false) {
      if (cmd.kind==="cast" && a.ally && (a.mp<cmd.spell.shen || has(a,14))) {
        commands(a);return reject(has(a,14)?"封期间无法施放仙术":"神不足");
      }
      if (cmd.kind==="item") {
        const reason=itemDenial(cmd.spell,bag);
        if (reason) {commands(a);return reject(reason);}
      }
      const combo=comboCommand(game,actors,a,cmd);
      if (!combo && cmd.kind==="skill") {
        const reason=skillDenial(a,cmd.spell,allies,bag);
        if (reason) {commands(a);return reject(reason);}
      }
      if (a.ally && !automated(a) && !has(a,17) && !has(a,18)) {
        // A temporarily sealed spell must survive R's fallback attack.
        if (!repeating || cmd.kind===a.lastOrder?.kind) rememberOrder(a,cmd);
        if (!options.field && a.lastOrder) practiceOrder.set(a.role,a.lastOrder);
      }
      if (combo) cmd=combo;
      lockAim(cmd);
      if (charge(a,cmd)) {
        // The stage keeps the hurt clip on top until its actual end.
        stage.waitPose(a).catch(e=>{if (!ended) fail(e);});
        notify(a.name+" · "+(cmd.spell?.name??"逃跑")+"蓄力");
      } else if (a.reacting) {
        spendTurn(a);
        a.deferred={cmd,deaths:a.deaths};
      } else launch(a,cmd);
    }
    async function flee(a,forced=false) {
      if (options.script || (!forced && Math.random()*100>=fleeChance(a,foes))) {
        stage.announce(catalog.opening.escape[0],false,3000);
        await stage.perform(a,[],"failedFlee",()=>[]);
        a.guard=false;
        return;
      }
      ended=true;
      sounds.close();
      for (const a of allies) spendTurn(a);
      hud.page("idle",null);
      hud.update();
      $("simFooter").hidden=winButton.hidden=auto.parentElement.hidden=true;
      try {
        await stage.escape();
        if (match===ctx) options.field?options.field("escape",allies,bag,foes):leave();
      } catch(e) {if (match===ctx) fail(e);}
    }
    // Reserve the slot while the MV3 is loading. A second summon, a
    // pending hit and victory can otherwise all claim the same dead slot.
    const arrivals=new Map();
    function requestEnemy({id,slot}) {
      if (!arrivals.has(slot)) arrivals.set(slot,id);
    }
    let loading=false;
    async function addEnemy(slot,id,old) {
      loading=true;
      try {
        const a=monsterActor(game,catalog,id,slot,old?.index??actors.length);
        await stage.spawn(a,old);
        if (ended) return;
        actors[a.index]=a;
        if (old) foes[foes.indexOf(old)]=a;
        else foes.push(a);
        if (old?.id===738 && id===739) {
          play.querySelector(".simToolbar strong").textContent=catalog.arenas.find(x=>x.code==="z39").name;
        }
        hud.enemy(a);
        if (mode==="target") select(intent,anchor);
        notify(a.name+" 入场");
      } catch(e) {if (!ended) fail(e);}
      finally {loading=false;arrivals.delete(slot);}
    }
    function resolve(source,cmd,repeats=1) {
      const living=foes.filter(alive);
      const before=bag.money;
      const hits=applyAction(source,cmd,repeats);
      if (cmd.kind==="cast") {
        payMagic(source,cmd);
        if (!source.ally && source.id===7312 && cmd.spell.id===210) {
          source.hp=0;
          stage.feedback(source,"自爆");
        }
      }
      if (hits.some(h=>h?.fleeFailed)) notify("逃跑失败 · 蓄力被打断");
      if (mode==="protect") showGuard();
      hud.vitals();
      if (bag.money!==before) showBag();
      for (const foe of living) if (!foe.hp) {
        const killer=cmd.targets.includes(foe)?source:foe===source && cmd.kind==="attack"?cmd.targets.find(t=>has(t,19)):null;
        recordDefeat(foe,killer,cmd,allies,lastFrame);
      }
      return hits;
    }
    function applyAction(source,cmd,repeats) {
      if (cmd.kind==="guard") source.guard=true;
      if (cmd.kind==="item" && cmd.spell.id===6114) {
        if (options.script) stage.announce(catalog.opening.escape[0],false,3000);
        else flee(source,true);
        return [];
      }
      if (cmd.kind==="attack") gainSword(source);
      if (cmd.kind==="sword") source.sword.energy=0;
      const enemyCast=!source.ally && cmd.kind==="cast";
      const special=enemyCast && cmd.spell.special;
      if (special===29) {
        const requests=source.away || has(source,21)?[]:reinforcements(foes);
        requests.forEach(requestEnemy);
        return [{amount:0,status:requests.length?"唤妖":""}];
      }
      if (special===25) {
        const hits=scatter(allies,catalog,options.arena.element,cmd,stage.moving);
        if (hits.some(hit=>hit.status)) {
          if (formation) {closeFormation(false);commands(active);}
          stage.relocate(allies);
          if (mode==="target") select(intent,anchor);
        }
        return hits;
      }
      const criticals=cmd.kind==="attack"?Array.from({length:repeats},()=>criticalRoll(source)):[];
      const hits=resolveTargets(cmd,a=>{
        if (cmd.kind==="sword") {
          const hit=swordHit(source,a,cmd);
          if (hit?.interrupted) notify(a.name+" · 蓄力被打断");
          return hit;
        }
        if (cmd.kind==="combo") return comboHit(cmd,a);
        if (cmd.kind==="skill") {
          const hit=techniqueHit(source,a,cmd,bag,game.items);
          if (hit?.interrupted) notify(a.name+" · 蓄力被打断");
          if (hit?.message) {
            $("simLootResult").textContent=hit.message;
            $("simLootResult").hidden=false;
            lootUntil=gameTime()+3000;
          }
          return hit;
        }
        if (cmd.own) return recover(source,a,cmd);
        if (enemyCast) {
          const hit=enemyHit(source,a,cmd);
          if (hit.interrupted) notify(a.name+" · 蓄力被打断");
          return hit;
        }
        if (!a.hp) return null;
        if (cmd.kind==="item") return attackItem(a,cmd);
        // An original multi-shot bow resolves several hits at one work1.
        // Keep every roll for the number display; play one body reaction.
        const hit={amount:0,guarded:a.guard};
        for (let n=0;n<repeats && a.hp;n++) {
          const damage=cmd.kind==="attack"?strike(source,a,Math.random,criticals[n]):magicDamage(source,cmd.spell);
          if (cmd.kind!=="attack" && a.guard && damage.amount>1) damage.amount=Math.floor(damage.amount/2);
          if (cmd.kind==="attack" && reflects(a,damage)) {
            const reflected=receiveHit(source,damage,{kind:"attack",reflected:true});
            stage.feedback(source,"反弹 −"+reflected.amount);
            hit.status="镜";
            if (!source.hp) break;
            continue;
          }
          const protectedHit=intercept(cmd.guardian,a,damage);
          const receiver=protectedHit?cmd.guardian:a;
          if (protectedHit) {
            hit.receiver=receiver;
            hit.guarded=receiver.guard;
            hit.status="援护";
            sounds.play("wa010");
          }
          const part=receiveHit(receiver,damage,cmd);
          if (source.ally && cmd.kind==="attack" && (part.amount || part.shielded)) {
            const effect=weaponHit(source,a,bag,game.items);
            if (effect?.status) hit.status=effect.status;
            for (const key of effect?.sounds??[]) sounds.play(key);
            if (effect?.message) {showBag();notify(effect.message);}
          }
          if (part.status) hit.status=part.status;
          if (!source.ally && cmd.kind==="attack" && (part.amount || part.shielded)) {
            if (a.ally && a.hp) a.sp=Math.min(a.stats[1],a.sp+source.spImpact);
            const status=receiver.hp && physicalState(source,receiver,Math.random,bag,game.items);
            if (status) {
              for (const key of status.sounds) sounds.play(key);
              if (status.stolen) {
                showBag();
                notify(source.name+" 偷走了"+status.stolen);
              }
              if (status.status) hit.status=status.status;
              if (status.attackEffect) hit.attackEffect=status.attackEffect;
            }
          }
          if (repeats>1) (hit.parts??=[]).push(part);
          if (damage.dodgeBody) hit.dodgeBody=true;
          hit.amount+=part.amount;
          hit.critical||=part.critical;
          hit.interrupted||=part.interrupted;
          hit.fleeFailed||=part.fleeFailed;
        }
        if (a.hp && !a.away && cmd.spell && !cmd.spell.hp) Object.assign(hit,applyStates(a,cmd.spell));
        if (hit.interrupted) notify((hit.receiver??a).name+" · 蓄力被打断");
        return hit;
      });
      if (cmd.kind==="skill") {
        const {money,gu}=bag;
        payTechnique(source,cmd.spell,allies,bag,hits.findLast(hit=>hit!=null));
        stage.cost(source,money-bag.money,gu-bag.gu);
        showBag();
      }
      if (active && (!active.hp || [13,16,17,18].some(id=>has(active,id)))) clear();
      const abilityOpen=mode==="list" || (mode==="target" && intent.spell);
      if (active && abilityOpen && commandDenial(rankMenu,active,allies,game)) commands(active);
      if (mode==="target") select(intent,anchor);
      return hits;
    }
    // The seven treasure groups contain a Bink movie instead of geometry.
    // Its completion gates work, even though the linker's delay is zero.
    function summon(item) {
      return new Promise(resolve=>{
        const overlay=document.createElement("div");
        overlay.className="simSummon";
        overlay.innerHTML='<span>正在读取召唤影片…</span><video playsinline></video><button>跳过影片</button>';
        play.querySelector(".simScreen").append(overlay);
        const video=overlay.querySelector("video");
        movieBackdrop(video);
        video.muted=mute.checked;
        video.volume=music.volume;
        stopMovie=()=>{
          stopMovie=video.onended=video.onerror=null;
          video.pause();
          video.removeAttribute("src");
          video.load();
          overlay.remove();
          resolve();
        };
        video.onended=overlay.querySelector("button").onclick=stopMovie;
        video.onerror=()=>{
          notify("召唤影片无法读取，跳过影片");
          stopMovie();
        };
        video.src=assetURL("combat/summon/"+item.id);
        video.play().catch(()=>{if (overlay.isConnected) video.controls=true;});
      });
    }
    async function launch(a,cmd,spent=false) {
      const exclusive=cmd.kind==="sword" || cmd.kind==="combo" || cmd.summon;
      if (!release(a,cmd,spent)) {
        notify(a.name+" · 神不足，施法中止");
        return;
      }
      if (exclusive) cinematic=true;
      a.busy=true;
      try {
        if (cmd.kind==="enemyEscape") {
          await stage.enemyEscape(a);
          if (a.escaped && !ended) notify(a.name+" 逃跑了");
          return;
        }
        if (cmd.kind==="flee") return await flee(a);
        if (cmd.kind==="protect") {
          a.protect=cmd.targets[0];
          notify(a.protect?"景天援护"+a.protect.name:"景天解除援护");
          return;
        }
        if (cmd.kind==="item" && a.ally) {
          if (!consumeBattleItem(cmd.spell,bag)) return reject(itemDenial(cmd.spell,bag));
          showBag();
        }
        if (cmd.spell && !cinematic && cmd.kind!=="skill") stage.announce(cmd.spell.name,!a.ally);
        hud.vitals();
        if (cmd.summon) {
          await summon(cmd.spell);
          if (ended) return;
        }
        if (cmd.kind==="attack" && !a.ally) {
          cmd.guardian=allies.find(p=>p.role===0 && cmd.targets.includes(p.protect));
        }
        await stage.perform(a,cmd.targets,cmd.kind,repeats=>resolve(a,cmd,repeats),cmd);
      } catch(e){if (!ended) fail(e);}
      finally {a.busy=false;if (exclusive) cinematic=false;}
    }
    function automatic(a) {
      if (!a.ally) {
        if (options.enemyPolicy==="native" && a.escapePercent && Math.random()*100<a.escapePercent)
          return launch(a,{kind:"enemyEscape",targets:[]});
        const split=enemyRound(a,foes,Math.random,sounds.play);
        if (split) requestEnemy(split);
        const cmd=enemyCommand(actors,a,options.enemyPolicy,game.skills);
        if (!cmd) return spendTurn(a);
        return submit(a,cmd);
      }
      if (has(a,17) || has(a,18)) {
        const pool=actors.filter(t=>t!==a && alive(t) && !has(t,22) && (has(a,17) || t.ally!==a.ally || Math.random()<.2));
        if (!pool.length) {spendTurn(a);return;}
        return launch(a,{...attack(a),range:"single",targets:[pick(pool)]});
      }
      const cmd=orders.automatic(a,auto.checked?globalProfile(a.ai):a.ai);
      if (!cmd) return spendTurn(a);
      submit(a,cmd);
    }
    // Accepted input owns this turn, but not the hurt pose. Validate the
    // original target and resources again before committing any payment.
    function flushDeferred(a) {
      const {cmd,deaths}=a.deferred;
      if (!alive(a) || deaths!==a.deaths) {a.deferred=null;return;}
      if (a.reacting || a.busy) return;
      a.deferred=null;
      if (cmd.targets.length && !cmd.targets.some(t=>actors.includes(t) && !t.escaped && (t.hp || cmd.revive))) return;
      if (commandDenial(cmd.kind==="cast"?"magic":cmd.kind,a,allies,game) ||
          cmd.kind==="item" && itemDenial(cmd.spell,bag) ||
          cmd.kind==="skill" && skillDenial(a,cmd.spell,allies,bag)) return;
      launch(a,cmd,true);
    }
    // A lock does not discard a partially filled first gauge. Skip only at full,
    // including ambush starts and actors already waiting when the hit lands.
    const ready=a=>alive(a) && !a.busy && !a.reacting && !a.deferred && !a.pending && a.gauge>=full && !has(a,13) && !has(a,16);
    function tick(now) {
      if (ended) return;
      const delta=lastFrame==null?0:Math.max(0,Math.min(now-lastFrame,200));
      lastFrame=now;
      if (lootUntil && now>=lootUntil) {$("simLootResult").hidden=true;lootUntil=0;}
      if (noticeUntil && now>=noticeUntil) {$("simNotice").textContent="";noticeUntil=0;}
      if (cinematic || loading) {hud.update(now);return;}
      for (const a of foes) if (a.id===738 && !a.hp) arrivals.set(a.slot,739);
      for (const [slot,id] of arrivals) {
        const old=foes.find(a=>a.slot===slot);
        if (old?.busy || old?.reacting) continue;
        if (old?.hp) {arrivals.delete(slot);continue;}
        addEnemy(slot,id,old);
        hud.update(now);
        return;
      }
      const limit=options.script?.roundLimit;
      const timeout=limit>=0 && !options.script.mustFail && foes.some(a=>a.slot===10 && a.turns>=limit);
      if (!timeout && allies.some(alive) && foes.some(alive)) {
        // BattleSession.HasManualGaugePause freezes both bars at the first
        // ready ally. Already launched animations still reach their hit frame.
        for (const a of actors) if (!a.pending && a.gauge>=full && (has(a,13) || has(a,16))) a.gauge=0;
        for (const a of allies) if (a.deferred) {
          flushDeferred(a);
          if (cinematic || ended) return;
        }
        const manual=a=>!automated(a) && !has(a,17) && !has(a,18);
        const waiting=()=>active || allies.some(a=>ready(a) && manual(a));
        if (!waiting()) {
          carry+=delta;
          while (carry>=20) {
            for (const a of actors) {
              // A lethal round tick clears the guard before the stage sees it.
              const before=a.gauge,guarded=a.guard;
              const money=bag.money;
              advance(a,sounds.play);
              if (money!==bag.money) showBag();
              if (before<full && a.gauge>=full) {hud.ready(a);hud.vitals();}
              if (a.poisonHit || a.wormHit) {
                if (!a.ally && !a.hp) recordDefeat(a,null,null,allies,now);
                stage.roundHit(a,guarded);
                a.poisonHit=a.wormHit=0;
                hud.vitals();
              }
            }
            carry-=20;
            for (const a of actors) {
              if (a.hp && a.pending && !a.reacting && a.castGauge>=full) launch(a,a.pending);
              if (ended) return;
            }
            if (waiting()) {carry=0;break;}
          }
          const enemy=foes.find(ready);
          if (enemy && !waiting() && now-lastEnemy>=460) {
            enemy.guard=false;
            lastEnemy=now;
            automatic(enemy);
          }
        }
        if (!active) {
          const a=allies.find(a=>ready(a) && manual(a))??allies.find(ready);
          if (a) {
            if (a.guard) stage.releaseGuard(a);
            a.guard=false;
            if (!manual(a)) automatic(a);
            else {
              sounds.play("wa003");
              commands(a);
            }
          }
        }
        if (queued && active && (!queued.actor || queued.actor===active) && !active.reacting)
          shortcut(true);
      } else {
        // An ice pillar or its sound can be scheduled after the last hit.
        // Forced victory still cancels everything immediately.
        if (active) clear();
        if (!arrivals.size && !actors.some(a=>a.busy || a.reacting) && !stage.hasSpellEffects(now)) return finish(allies.some(alive),timeout);
      }
      hud.update(now);
    }
    target.onchange=()=>hover(actors[+target.value]);
    $("simConfirm").onclick=()=>confirm(anchor);
    auto.onchange=()=>{
      if (mode==="formation") {auto.checked=false;notify("请先收阵或取消");return;}
      cancelRepeat();
      if (active && auto.checked) clear();
      syncAuto();
    };
    syncAuto();
    winButton.onclick=()=>{
      if (winButton.disabled || winButton.hidden || ended) return;
      // Surviving a round-limited encounter does not kill the remaining enemies.
      finish(!forcedLoss,!forcedLoss && options.script?.roundLimit>=0);
    };
    try {
      stage=createStage(api,play.querySelector("canvas"),catalog,models.swords,options,actors,$("simAnnouncements"),sounds);
      Promise.all([stage.init(),sounds.ready]).then(()=>{
        options.preload?.clear();
        if (ended) return;
        for (const a of allies) for (const key of a.entrySounds??[]) sounds.play(key);
        winButton.disabled=winButton.hidden;
        clear();
        stage.frame(tick);
      }).catch(e=>{if (!ended) fail(e);});
    } catch(e) {fail(e);}
  }
  // The simulator's full equipment and spell editor is not used in story fights.
  function open() {
    if (!form.childElementCount) configure(form,game,catalog,tracks,start);
  }
  async function encounter(state,foes,arena,orientation,song,script,sailing=false,preload,fieldTitle="场景") {
    const holder=root.parentNode,before=root.nextSibling;
    const elements="水火风雷土中";
    const members=state.party.map(role=>({...fieldMember(game,state,role),favor:favor(state,role)}));
    $("story").append(root);
    root.hidden=false;
    try {
      return await new Promise((resolve,reject)=>{
        fieldReject=reject;
        start({members,foes,script,sailing,preload,fieldTitle,arena:catalog.arenas.find(a=>a.code===arena),
          music:tracks.find(t=>t.name.toUpperCase()===song+".MP3")?.id??-1,enemyPolicy:"native",encounter:orientation,
          money:state.money,inventory:state.inventory,treasureUses:state.treasureUses,gu:state.inventory.get(6113)||0,
          limitSkills:true,trial:false,boost:state.effects.has(6406),events:null,
          field(outcome,roles,bag,finalFoes,report) {
            // Both defeat paths keep the final lineup without applying fallen vitals or growth.
            for (const a of roles) {
              state.formation.set(a.role,elements[a.element-1]);
              state.members[a.role].ai=a.ai;
              state.members[a.role].lastOrder=a.lastOrder;
            }
            state.treasureUses=bag.treasureUses;
            // SCE holds this same Map even across scene changes.
            state.inventory.clear();
            for (const [id,n] of bag.items) if (n>0) state.inventory.set(id,n);
            recordBattle(game,state,outcome,bag,finalFoes,report);
            if (outcome==="loss") return resolve(outcome);
            state.money=bag.money;
            for (const a of roles) {
              const m=state.members[a.role];
              commitBattleFavor(state,a);
              if (a.sword) state.swordEnergy=a.sword.energy;
              m.current=[a.hp,a.sp,a.mp];
              m.conditions=new Set([...m.conditions].filter(id=>a.states.get(id)?.fromField));
              if (!m.conditions.has(m.poison?.id)) delete m.poison;
              m.levels=a.level-game.heroes[a.role].level;
              m.progress=a.experience-catalog.experience[a.level];
              state.learnByLevel(game,a.role);
              state.acceptBattleSkills(game,a);
            }
            resolve(outcome);
          }});
      });
    } finally {
      fieldReject=null;
      leave();
      root.hidden=true;
      holder.insertBefore(root,before);
    }
  }
  return {leave,encounter,open,catalog,swords:models.swords};
}
