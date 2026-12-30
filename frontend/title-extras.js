import {jsonAsset} from "./network.js";
import {awaitGesture,gameAudio,pauseEffect} from "./activity.js";
import {assetURL,playMovie} from "./resources.js";
import {node} from "./native-ui.js";
import {movieBackdrop} from "./fullscreen.js";
import {fieldPanel,common,rect} from "./field-panel.js";
import {appraise} from "./appraisal.js";
import {GameState} from "./game-state.js";

const menu="ui/menu/",cards=menu+"bbty/",gallery=menu+"qcym/";
const names=["山洞的初体验","鉴定","滑雪"];
function api(path) {
  return jsonAsset(assetURL(path));
}

export function titleExtras(game,dialog,sound,theme,player,mode,returnHome) {
  const host=node(dialog,"div","nativePanel"),panel=fieldPanel(game,{play:sound},host);
  const audio=gameAudio();
  audio.loop=true;
  let playing,paused,media,closed=false,abort,away=false;
  function volume() {
    for (const el of [audio,media]) if (el) {
      el.volume=player.volume;el.muted=player.muted;
    }
  }
  player.addEventListener("volumechange",volume);
  function interrupt() {
    paused=[theme,player].filter(el=>!el.paused);
    paused.forEach(el=>el.pause());
  }
  function restore() {
    audio.pause();playing=null;
    if (media) {media.onended=media.onerror=null;pauseEffect(media);media.removeAttribute("src");media.load();media=null;}
    if (!closed && !away) paused?.forEach(el=>el.play().catch(()=>{}));
    paused=null;
  }
  function stop() {
    closed=true;abort?.abort();panel.cancel();restore();
    player.removeEventListener("volumechange",volume);
  }
  function music(key) {
    if (key===playing) return;
    playing=key;
    audio.pause();
    const track=tracks.find(s=>s.name.toUpperCase()===key+".MP3");
    if (track) {audio.src=assetURL("audio/"+track.id);volume();if (!away) audio.play().catch(()=>{});}
  }
  function choose({root,clear,finish,picture,label,control},info) {
    const exit=()=>finish(null);
    clear(exit);
    const movies=mode==="gallery";
    picture((movies?gallery:cards)+"background",0,0);
    const hint=movies?label("",417,483,324,54,"replayHint"):label("",200,72,406,84,"replayHint");
    function tile(id,caption,path,x,y,w,h) {
      const el=control(caption,()=>finish(id),null,x,y,path,w,h);
      el.title="";
      el.classList.add(movies?"filmTile":"miniTile");
      el.onpointerenter=el.onfocus=()=>hint.textContent=movies?caption:info.hints[id];
      el.onpointerleave=el.onblur=()=>hint.textContent="";
    }
    if (movies) {
      info.movies.forEach(({key,thumbnail,caption},i)=>
        tile(key,caption,gallery+"qcym_"+thumbnail,45+i%8*89,60+Math.floor(i/8)*68,86,63));
    } else {
      ["mountain","xyx_jd","xyx_hx"].forEach((path,i)=>tile(i,names[i],cards+path,16+258*i,190,251,325));
    }
    control("返回主界面",exit,menu+"sub_exit",744,536);
  }
  function start({clear,finish,picture,control},i) {
    const exit=()=>finish(false),begin=()=>finish(true);
    clear(exit,begin);
    for (const x of [0,784]) picture(common+"smt_line",x,0);
    picture(cards+["sdcty","jd","hx"][i],138,60);
    picture("ui/assistant/deal/flagt",365,218);
    picture("ui/assistant/deal/flagb",365,327);
    for (const [text,y,action] of [["开始游戏",250,begin],["退出游戏",289,exit]]) {
      const el=control(text,action,cards+"btn",320,y);
      el.title="";
      node(el,"span","replayText",text);
    }
  }
  function watch({clear,root,finish,label},key) {
    const done=()=>finish(true);
    clear(done);
    // The panel normally treats right-click as Escape. Films only take the key.
    root.oncontextmenu=e=>e.preventDefault();
    const loading=label("正在读取影片… 按 Esc 跳过",0,280,800,40,"filmStatus");
    const video=media=node(root,"video","replayFilm");
    video.setAttribute("aria-label","过场动画");
    video.setAttribute("aria-keyshortcuts","Escape");
    video.playsInline=true;
    movieBackdrop(video);
    volume();
    video.onplaying=()=>{loading.hidden=true;};
    video.onended=done;
    playMovie(video,key,{
      paused:()=>away,
      blocked:()=>{loading.hidden=true;awaitGesture(video);},
      failed:()=>{loading.hidden=false;loading.textContent="影片读取失败 · 等待网络或按 Esc 返回";}
    });
  }
  let tracks;
  async function run() {
    const [info,songs]=await Promise.all([api("title/menu"),api("tracks")]);
    tracks=songs;
    while (!closed) {
      const choice=await panel.open(ui=>choose(ui,info));
      if (closed || choice==null) break;
      if (mode==="games" && !(await panel.open(ui=>start(ui,choice)))) continue;
      if (closed) break;
      interrupt();
      abort=new AbortController();
      const status=node(dialog,"div","replayLoading","正在载入…");
      try {
        if (mode==="gallery") {
          status.remove();
          if (await panel.open(ui=>watch(ui,choice))===false) throw Error("无法播放影片");
        } else if (choice===1) {
          const data=await api("campaign");
          if (abort.signal.aborted) continue;
          status.remove();
          await appraise(panel,game,data.appraisal,new GameState(),music,true);
        } else {
          const {playRound}=await import("./replay-round.js");
          if (abort.signal.aborted) continue;
          await playRound({api,panel,game,music,signal:abort.signal,status,dialog,paused:()=>away},choice,info.hints[choice]);
        }
      } catch (error) {
        if (!abort.signal.aborted) {
          status.remove();console.error(error);
          await panel.open(({note,finish})=>{note("载入失败，请检查本机游戏资源。点击返回。",finish);});
        }
      } finally {
        status.remove();restore();abort=null;
      }
    }
    if (!closed) {stop();returnHome();}
  }
  run().catch(error=>{console.error(error);if (!closed) {stop();returnHome();}});
  function pause(off) {
    away=off;panel.pause(off);
    const clip=media??audio;
    if (off) pauseEffect(clip);
    else if (media || playing) clip.play().catch(()=>{});
  }
  return {stop,pause,playing:()=>!!paused,back(){
    if (media) return; // Escape is handled by the active film panel.
    if (abort) {abort.abort();panel.cancel();}
    else {stop();returnHome();}
  }};
}
