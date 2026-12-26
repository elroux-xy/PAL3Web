import {iphone} from "./touch-pad.js";

// Keep CSS bounds, camera projection and input coordinates at viewport size.
// Adjust only the drawing buffer. Each renderer tracks its own frame times.
export function renderScale(renderer,desktopLimit) {
  let width=0,height=0,limit=iphone?1.25:desktopLimit;
  let last=0,elapsed=0,frames=0,fastWindows=0,slowWindows=0;
  function apply() {
    const ratio=Math.min(devicePixelRatio,limit);
    const canvas=renderer.domElement;
    if (canvas.width!==Math.floor(width*ratio) || canvas.height!==Math.floor(height*ratio)
        || renderer.getPixelRatio()!==ratio) renderer.setDrawingBufferSize(width,height,ratio);
  }
  function resize(w,h) {
    width=w;height=h;
    last=elapsed=frames=fastWindows=slowWindows=0;
    apply();
  }
  function frame(now) {
    if (!iphone || !width || !height) return;
    const dt=now-last;
    last=now;
    // Ignore loading, suspended tabs and the first frame after a size change.
    if (dt<=0 || dt>250) {
      elapsed=frames=fastWindows=slowWindows=0;
      return;
    }
    frames++;
    elapsed+=dt;
    if (elapsed<1000) return;
    const mean=elapsed/frames;
    elapsed=frames=0;
    // Drop quickly under load, require sustained headroom before sharpening.
    fastWindows=mean<19?fastWindows+1:0;
    slowWindows=mean>37?slowWindows+1:0;
    if (mean>26 && limit>1) limit-=.25;
    // Only trade native resolution for responsiveness after sustained overload.
    else if (slowWindows>=2 && limit>.75) limit-=.125;
    else if (fastWindows>=5 && limit<1.5) limit+=limit<1?.125:.25;
    else return;
    fastWindows=slowWindows=0;
    apply();
  }
  return {resize,frame};
}
