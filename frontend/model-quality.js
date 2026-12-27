import {graphics,graphicsSelector} from "./graphics.js";

const listeners=new Set();
export let hdModels=graphics("models")==="hd";

function synchronize() {
  const next=graphics("models")==="hd";
  if(next===hdModels) return;
  hdModels=next;
  for(const update of listeners) update(hdModels);
}
window.addEventListener("pal3-graphics",synchronize);

export function modelSelector(select,changed) {
  synchronize();
  select.dataset.quality="party";
  graphicsSelector(select,"models");
  if(changed) listeners.add(changed);
}
