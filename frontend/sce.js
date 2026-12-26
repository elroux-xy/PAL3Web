import {pawnValue} from "./pawnshop.js";
import {changeFavor,extremeFavor,favor} from "./favor.js";
import {applyFlightCommand} from "./flight-progress.js";
import {grantItem} from "./field-rewards.js";
export {favor};

// PAL3 control flow. Byte offsets remain authoritative, including jumps to EOF.
// Mode 2 issues a group of actions together; mode 1 waits for each command.
function condition(op,[x,y,z],read,state) {
  if (op===78) return (state.inventory.get(x)??0)>0;
  if (op===137) return state.party.includes(x);
  const v=read(x);
  if (op===10 && y?.variable!=null) y=read(y.variable);
  return op===19 ? v>=y && v<=z : [v>y,v<y,v===y,v!==y,v>=y,v<=y][op-6];
}
const combineFlag=(mode,flag,test)=>mode===1?flag && test:mode===2?flag || test:test;

// Probe the original guard of a zone before offering it as a destination.
// Follow the alternative guard after a failed test (e.g. Q01/1808). Stop
// before the first side effect; never consume an item or roll a random number.
export function zoneReady(block,state,firstOnly=false) {
  if (!block) return false;
  let flag=false,mode=0,i=0;
  const read=k=>k>=32768 ? state.globals.get(k)??0 : block.initial[k]??0;
  for (let steps=0;steps<block.ops.length && i>=0 && i<block.ops.length;steps++) {
    const [,op,args]=block.ops[i++];
    if (op===2) continue;
    if (op===5) {mode=args[0];continue;}
    if (op===12 || op===3) {
      if (firstOnly && op===12) return flag;
      if (op===3 || !flag) i=block.ops.findIndex(([pos])=>pos===args[0]);
      continue;
    }
    if (op===18) {flag=!flag;continue;}
    if ((op>=6 && op<=11) || [19,78,137].includes(op)) {
      flag=combineFlag(mode,flag,condition(op,args,read,state));
      continue;
    }
    return true;
  }
  return false;
}

export class ScriptMachine {
  constructor(programs,dispatch,random=Math.random,state=null,game=null) {
    this.game=game;
    this.programs=programs;
    this.state=state;
    this.dispatch=dispatch;
    this.random=random;
    this.globals=state?.globals ?? new Map();
    this.inventory=state?.inventory ?? new Map();
    this.locals=new Map();
    this.cancelled=false;
  }
  async run(id,depth=0,startOffset=0) {
    const block=this.programs[id];
    if (!block || depth>=16) throw Error("无法执行脚本 "+id);
    const key=this.scope && this.scope!=="q01" ? this.scope+":"+id : id;
    if (!this.locals.has(key)) this.locals.set(key,new Map(block.initial.map((v,i)=>[i,v])));
    const local=this.locals.get(key);
    const vars=k=>k>=0x8000 ? this.globals : local;
    const read=k=>vars(k).get(k) ?? 0;
    const write=(k,v)=>vars(k).set(k,v|0);
    const indexes=new Map(block.ops.map(([offset],i)=>[offset,i]));
    indexes.set(block.size,block.ops.length);
    let ip=0,mode=1,combine=0,flag=false,steps=0;
    const group=[],after=[];
    let pendingLine;
    function jump(offset) {
      if (!indexes.has(offset)) throw Error("无效的脚本跳转 "+offset);
      ip=indexes.get(offset);
    }
    if (startOffset) jump(startOffset);
    while (!this.cancelled && ip<block.ops.length) {
      if (++steps>20000) throw Error("脚本执行步数超限");
      const [offset,op,args]=block.ops[ip++];
      const [x,y,z]=args;
      this.script=id;this.offset=offset;
      // Modal minigames interrupt concurrent SCE groups. Let already issued
      // moves finish before the minigame takes the field controls.
      if ([103,104,105,106,107,112,127,129].includes(op) && group.length) {
        await Promise.all(group.splice(0));
        if (this.cancelled) return;
      }
      switch(op) {
        case 2:
          mode=x;
          if (mode===1 && group.length) await Promise.all(group.splice(0));
          break;
        case 3:jump(x);break;
        case 4:flag=false;break;
        case 5:combine=x;break;
        case 78:case 137:case 6:case 7:case 8:case 9:case 10:case 11:case 19: {
          flag=combineFlag(combine,flag,condition(op,args,read,this.state??this));
          break;
        }
        case 12:if (!flag) jump(x);break;
        case 130:write(x,Math.abs(read(x)-read(y)));break;
        case 13:write(x,y);break;
        case 14:write(x,read(x)+y);break;
        case 15:write(x,read(x)-y);break;
        case 16:
          if (group.length) await Promise.all(group.splice(0));
          await this.run(x,depth+1);
          break;
        case 17:write(x,Math.floor(this.random()*y));break;
        case 18:flag=!flag;break;
        case 43:
          if (changeFavor(this.state,x,y,block.title || "剧情")) this.onFavor?.(x,y);
          break;
        case 46: {
          if (this.game?.items && !this.game.items[x]) break;
          const added=grantItem(this.inventory,x,this.game?.items?.[x],y);
          if (added) {
            this.state.scriptCompanions?.(x);
            if (this.game) this.state.scriptEquipment(this.game,op,x);
            this.onObtain?.(x,added);
          }
          break;
        }
        case 47:{
          // A scripted loss may remove a worn weapon with no copy in the bag.
          const bag=this.state.take(x)?1:0;
          const worn=this.game && this.state.scriptEquipment(this.game,op,x) || 0;
          if (bag+worn) this.onLoss?.(x,bag+worn);
          break;
        }
        case 48:this.state.money=Math.max(0,this.state.money+x);if (x>0) this.onObtain?.(null,x);break;
        case 49:write(x,this.state.money);break;
        case 50:write(x,favor(this.state,y));break;
        case 52:case 53:
          write(x,extremeFavor(this.state,op===52));
          break;
        case 66:case 77:write(x,this.answers?.[op]??0);break;
        case 65:case 76:{
          const response=await this.dispatch(op,args);
          (this.answers??={})[op+1]=response;
          break;
        }
        case 104:{
          if (read(0xfffc) || read(0xfffd)) break;
          const response=await this.dispatch(op,args);
          if (!this.cancelled && read(0xfffc)) write(0xfffd,response??0);
          break;
        }
        case 108:write(x,Number(read(0xfffd)===1));break;
        case 103:case 105:case 106:case 127:
          await this.dispatch(op,args);
          break;
        case 107:case 129:{
          // The caller resets the camera and controls before the queued
          // ski callback takes over (M22/1001 -> 1003).
          const callback=await this.dispatch(op,args);
          if (callback>0) after.push(()=>this.run(callback,depth+1));
          break;
        }
        case 112:
          // M18/1001 still has its reveal, caption and rules after 112.
          // Only start the countdown once those instructions have closed.
          after.push(async()=>{
            const callback=await this.dispatch(op,args);
            if (!this.cancelled && callback>0) await this.run(callback,depth+1);
          });
          break;
        // These setup commands belong to the next scripted battle only.
        case 82:case 83:case 131:{
          const battle=this.nextBattle??={};
          if (op===82) battle.roundLimit=x;
          if (op===83) battle.mustFail=true;
          if (op===131) battle.continueOnLoss=true;
          break;
        }
        case 80:{
          const battle=this.nextBattle??{};
          this.nextBattle=null;
          this.battleWon=(await this.dispatch(op,args,battle))==="win";
          break;
        }
        case 132:write(x,Number(!!this.battleWon));break;
        case 149:{
          // Q01/1015 consumes the first matching dress stack and compares its
          // zero-based index. Without a dress the native variable is unchanged.
          const clothes=[6308,6309,6310],index=clothes.findIndex(item=>this.inventory.get(item)>0);
          if (index>=0 && (x>=32768 || local.has(x))) {
            const item=clothes[index],count=this.inventory.get(item);
            this.inventory.delete(item);
            write(x,index);
            this.onLoss?.(item,count);
          }
          break;
        }
        case 101:case 120:case 121:case 122:case 123:write(x,pawnValue(this.state,op));break;
        case 109:this.state.swordPurifying=!!x;break;
        case 110:this.state.justiceBook=!!x;break;
        case 125:case 138:applyFlightCommand(this.state,op,args);break;
        case 126:write(z,Number(this.state.switches.has(this.scope+"_"+x.toLowerCase()+":"+y)));break;
        default: {
          if (op===115 && this.state && /^end[1-5]$/i.test(x)) this.state.ending=x.toLowerCase();
          // Q01/1010 has two lines in one parallel group. Movement can
          // overlap both, but only one dialogue can own the advance button.
          if (op===62 && pendingLine) {
            await pendingLine;
            if (this.cancelled) return;
          }
          // Resolve an action's prop before issuing it, even in mode 2. A
          // network callback must never restart a pose after a later command.
          if (op===22) {
            const ready=this.prepareAction?.(x,y);
            if (ready) {
              await ready;
              if (this.cancelled) return;
            }
          }
          const pending=this.dispatch(op,args);
          if (op===62) pendingLine=mode===2?pending:null;
          if (pending) {
            // A prop transition followed by hiding its actor (Q05/1001)
            // must finish first, even inside a concurrent dialogue group.
            const beforeHide=op===124 && block.ops[ip]?.[1]===28 && !block.ops[ip][2][1];
            // Q05/1602 starts a background ship movement. Its two waits
            // bracket the visible shot, so the fades must run in order.
            const departure=this.scope==="q05" && id===1602 && [1,69,70].includes(op);
            if (mode===2 && op!==63 && !beforeHide && !departure) group.push(pending);
            else await pending;
          }
        }
      }
    }
    if (group.length) await Promise.all(group);
    for (const resume of after) {
      if (this.cancelled) return;
      await resume();
    }
  }
}
