import {assetURL} from "./resources.js";
import {afterPlay,gameTime} from "./activity.js";
import {node,decorateFrame} from "./native-ui.js";

export function fieldFeedback(game,box) {
  const loading=node(box,"div","sceneLoading");
  loading.hidden=true;
  const bar=node(loading,"div","loadBar");
  // Original TGAs include right-hand padding. field-panel.css crops them
  // to the painted widths (363, 352 and 71 pixels).
  const sprite=i=>"url("+assetURL("texture/"+game.pack+"/"+game.field["loading/loading_"+i])+")";
  bar.style.backgroundImage=sprite(1);
  node(bar,"div","loadValue").style.backgroundImage=sprite(2);
  const flyer=node(bar,"div","loadFlyer");
  for (const i of [3,5]) node(flyer,"div").style.backgroundImage=sprite(i);
  bar.setAttribute("role","progressbar");
  bar.setAttribute("aria-label","加载场景");
  function progress(fraction) {
    loading.hidden=fraction==null;
    if (loading.hidden) return;
    bar.style.setProperty("--loaded",fraction);
    bar.setAttribute("aria-valuenow",Math.round(fraction*100));
  }
  const messages=node(box,"div","fieldMessages");
  messages.setAttribute("role","status");
  const pending=new Set();
  let paused=false;
  function remove(note) {
    note.cancel?.();
    note.el.remove();
    pending.delete(note);
  }
  function start(note) {
    note.until=gameTime()+note.remaining;
    note.cancel=afterPlay(()=>remove(note),note.remaining);
  }
  // Only time spent in the field counts. The shared clock already
  // excludes background tabs and resource interruptions.
  function pause(on) {
    if (paused===on) return;
    paused=messages.hidden=on;
    const now=gameTime();
    for (const note of pending) {
      if (!on) start(note);
      else {
        note.cancel();
        note.remaining=note.until-now;
        if (note.remaining<=0) remove(note);
      }
    }
  }
  function clear() {
    for (const note of pending) remove(note);
  }
  function notify(text) {
    const el=node(messages,"div","fieldToast");
    decorateFrame(game,node(el,"span","nativeFrame"),"note");
    node(el,"span","noteText",text);
    const note={el,remaining:2300};
    pending.add(note);
    if (!paused) start(note);
  }
  return {progress,notify,pause,clear,get loading(){return !loading.hidden;},loadingHost:host=>host.append(loading)};
}
