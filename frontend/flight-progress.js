import {previewDividend} from "./pawnshop.js";

// Both the live script VM and the isolated menu preview apply native commands.
// Only the VM runs story conditions. A preview represents a completed event.
export function applyFlightCommand(state,op,[id,mode]) {
  if (op===138) {
    state.swordFlight=!!id;
    return;
  }
  if (op!==125 || id<0 || id>=38 || mode<0 || mode>2) return;
  state.worldRegions??={};
  state.newRegions??=[];
  state.worldRegions[id]=mode;
  if (!mode) state.newRegions=state.newRegions.filter(n=>n!==id);
  else if (!state.newRegions.includes(id)) state.newRegions.push(id);
}

export function flightAt(events,stage) {
  const result={swordFlight:false,worldRegions:{},newRegions:[]};
  for (const event of events) {
    if (stage<event.stage) break;
    result.newRegions=[];
    for (const [op,args] of event.commands) applyFlightCommand(result,op,args);
  }
  return result;
}

export function previewFlight(state,events,stage) {
  if (state.globals) previewDividend(state,stage);
  Object.assign(state,flightAt(events,stage),{flightPreview:stage});
}

// Older saves without map data can be reconstructed from their last completed
// story milestone. Never replace a recorded unlock, lock or disabled region.
export function restoreFlight(state,events) {
  if (state.swordFlight!=null || Object.keys(state.worldRegions).length) return;
  const stage=state.globals.get(0x8000)??0;
  if (stage>=events[0].stage) Object.assign(state,flightAt(events,stage),{newRegions:[]});
}
