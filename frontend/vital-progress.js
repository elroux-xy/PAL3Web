import {round} from "./combat-status.js";

const reduced=matchMedia("(prefers-reduced-motion: reduce)");

// NativeVitalProgress moves 108 source pixels per second on a 76px battle bar.
// Keep presentation separate from the values used by combat, inventory and saves.
export class VitalProgress {
  constructor(width=76) {
    this.width=width;
    this.moving=false;
  }
  set(value,max,now,fromEmpty=false) {
    max=Math.max(0,max);
    value=Math.max(0,Math.min(value,max));
    if (this.target===value && this.limit===max) return;
    this.advance(now);
    this.from=this.current??(fromEmpty?0:value);
    this.fromMax=this.maximum??max;
    this.target=value;
    this.limit=max;
    this.start=now;
    // Equipment and level changes can alter both numbers at the same time.
    const distance=Math.max(Math.abs(value-this.from),Math.abs(max-this.fromMax));
    this.duration=distance/Math.max(1,max,this.fromMax)*this.width/.108;
    this.moving=true;
    this.advance(now);
  }
  advance(now) {
    if (!this.moving) return;
    const t=reduced.matches || !this.duration?1:Math.min(1,Math.max(0,now-this.start)/this.duration);
    this.moving=t<1;
    this.current=this.moving?this.from+(this.target-this.from)*t:this.target;
    this.maximum=this.moving?this.fromMax+(this.limit-this.fromMax)*t:this.limit;
    this.ratio=this.maximum?this.current/this.maximum:0;
    this.value=round(this.current);
    this.max=round(this.maximum);
  }
}
