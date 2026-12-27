import {graphicsProfile,graphicsSelector,hasModels,saved,setGraphics} from "./graphics.js";
import {recentFrames} from "./render-scale.js";

export function openGraphics(parent) {
  const dialog=document.createElement("dialog");
  dialog.className="graphicsPanel";
  dialog.setAttribute("aria-label","画面设置");
  dialog.innerHTML=`<header><strong>画面设置</strong><button type="button">完成</button></header>
    <label>整体画质<select name="preset"><option value="original">原版</option><option value="light">轻量</option>
      <option value="enhanced">增强</option><option value="ultra">极致</option><option value="custom" disabled>自定义</option></select></label>
    <label>角色模型<select name="models"></select></label>
    <label title="按原版贴图与网格识别全地图的地表、建筑和植被">地表与建筑材质<select name="surface"></select></label>
    <label title="只细化安全的内部折边，保留通行面、门洞和材质接缝">地形与建筑轮廓<select name="relief"></select></label>
    <label>动态景深<select name="depth"></select></label>
    <label>水面效果<select name="water"></select></label>
    <label>战斗与剧情特效<select name="spells"></select></label>
    <label>动态光照<select name="lights"></select></label>
    <label>花草植被<select name="plants"></select></label>
    <label>树木与地表<select name="woods"></select></label>
    <label>飞鸟<select name="birds"></select></label>
    <label>蝴蝶<select name="butterflies"></select></label>
    <label>游鱼<select name="fish"></select></label>
    <label>环境特效<select name="environment"></select></label>
    <label><span>暂用原版，保留上面各项选择</span><input name="pause" type="checkbox"></label>
    <p role="status"></p>`;
  const select=name=>dialog.querySelector(`[name="${name}"]`);
  const preset=select("preset"),pause=select("pause");
  const options=["models","water","lights","environment","spells","plants","woods","birds","butterflies","fish","surface","relief","depth"];
  for(const key of options) graphicsSelector(select(key),key);
  function refresh() {
    const state=graphicsProfile(),frames=recentFrames();
    pause.checked=!state.enabled;
    preset.value=state.preset;
    preset.disabled=pause.checked;
    for(const name of options) {
      const missing=name==="models" && !hasModels();
      select(name).value=missing?"original":state[name];
      select(name).disabled=missing || pause.checked;
    }
    const notes=[];
    if(!saved) notes.push("无法保存偏好，当前页面仍可调整。");
    if(!hasModels()) notes.push("未启用高清角色包，使用原版模型。");
    if(frames) notes.push(`最近一秒　平均 ${frames.ms.toFixed(1)} ms · P95 ${frames.p95.toFixed(1)} ms · 慢帧 ${frames.slow}`);
    notes.push(frames?.level?"负载较高，已临时降低画面开销。":"持续卡顿时自动调低画质，不改保存的选择。");
    dialog.querySelector("p").innerText=notes.join("\n");
  }
  preset.onchange=()=>setGraphics("preset",preset.value);
  pause.onchange=()=>setGraphics("enabled",!pause.checked);
  dialog.onchange=refresh;
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(e.key==="Escape" || e.code==="KeyM") {e.preventDefault();dialog.close();}
  };
  dialog.oncancel=e=>e.stopPropagation();
  dialog.querySelector("button").onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  parent.append(dialog);
  refresh();
  dialog.showModal();
}
