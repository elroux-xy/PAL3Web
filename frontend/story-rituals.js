// SCE 143 only. Reuse the native origin, time window and per-node cues.
// 368/369 retain their shock renderer. 315 (Revert) belongs to PAL3A.
import {Vector3} from "three";
import {pressure} from "./render-scale.js";

const families=new Map();
for(const [motif,ids] of Object.entries({
  change:[255,468],gate:[254],petals:[256,257,452],dissolve:[467],blade:[262],
  mandala:[259,260,261],dream:[276,277,278],wraith:[251,252,266,270,314,341,515],
  heal:[290,295,297,457],wind:[337],thunder:[25],earth:[376],poison:[339],
  finish:[83,98,175,264,265,389,400,451],
  flare:[6,12,14,15,224,240,263,331,450,453,454,455,456,458]
})) for(const id of ids) families.set(id,motif);

export function storyPlan(group) {
  const motif=families.get(group.id);
  if(!motif || !group.nodes.length) return;
  const cues=group.nodes.map(node=>({
    node,begin:Math.min(...node.tasks.map(t=>t.at)),
    finish:Math.max(...node.tasks.map(t=>t.at+t.duration))
  }));
  // Effect 295 keeps a task alive for 8 s but its last visual cue ends at 2.7 s.
  const start=1000*Math.min(...cues.map(c=>c.begin));
  const end=Math.min(group.taskEnd,1000*Math.max(...cues.map(c=>c.finish)));
  if(!(start>=0 && end>start)) return;
  if(motif==="change" && !cues.some(c=>c.node.kind==="particle")) return;
  return {id:group.id,motif,cues,start,end,peak:(start+end)/2,weight:1,shared:true,draw:ritual};
}

const lilac=[.72,.62,1],cyan=[.45,.9,1],ember=[1,.39,.12],gold=[1,.82,.39];
const colors={change:lilac,gate:ember,dissolve:[.57,.22,1],
  256:gold,257:[.33,1,.66],452:[1,.23,.59],
  blade:gold,dream:[.42,1,.84],heal:[.58,1,.68],thunder:lilac,wind:cyan,
  poison:[.68,.88,.29],earth:gold};

function ritual(plan,root,camera,lights,renderer,sample) {
  const {id,motif,cues,start,end}=plan;
  const center=root.position,p=new Vector3(),q=new Vector3();
  const tint=cues.map(c=>c.node.color).find(c=>(c&0xffffff)!==0xffffff && (c&0xffffff));
  const color=colors[id] || colors[motif] || (tint?[tint>>16&255,tint>>8&255,tint&255].map(v=>v/255):cyan);
  const seal=motif==="mandala",dream=motif==="dream",changing=motif==="change";
  const radius=seal?Math.min(200,cues[0].node.size):40;
  const light=lights.pulse(root,new Vector3(0,seal?10:36,0),color,seal?180:95);
  // Resample the same signed orbits as the source PAR. Short overlapping
  // strips fade between the heads without changing actor alpha or visibility.
  function trail(batch,node,t,begin,finish,level,fade) {
    const strength=fade*Math.min(1,(t-begin)*6,(finish-t)*5);
    const head=sample(node,t,true).position.add(center);
    batch.card(head,5,5,cyan,strength*.44);
    q.copy(head);
    const steps=7-level*2;
    for(let i=1;i<=steps;i++) {
      const age=.19*i/steps;
      if(t-age<begin) break;
      p.copy(sample(node,t-age,true).position).add(center);
      const tail=1-i/(steps+1);
      batch.line(p,q,2.2*tail,lilac,.48*tail*strength);
      q.copy(p);
    }
  }
  function draw(batch,ms) {
    const level=pressure(renderer);
    if(level>=3 || !root.visible || center.distanceToSquared(camera.position)>1800**2) {
      plan.weight=1;
      light.set(0);
      return;
    }
    const t=ms/1000,u=(ms-start)/(end-start);
    const fade=Math.min(1,(ms-start)/220,(end-ms)/330);
    let power=0;
    for(let i=0;i<cues.length;i++) {
      const {node,begin,finish}=cues[i];
      if(t<begin || t>=finish) continue;
      const age=t-begin,f=age/(finish-begin),a=fade*Math.sin(f*Math.PI);
      power=Math.max(power,a);
      if(changing) {
        if(node.kind==="particle") trail(batch,node,t,begin,finish,level,fade);
        continue;
      }
      // Place small secondary highlights at the animated native nodes.
      // Meteor trails already have their own integrator and ribbon.
      if(node.kind==="meteor" || i%(1+level) || i>36) continue;
      const state=sample(node,t);
      p.copy(state.position).add(center);
      if(node.kind==="quad" && p.y<=center.y+1) p.y+=2;
      const size=Math.min(12,Math.max(2,Math.abs(state.scale.x)*.21));
      batch.card(p,size,size,color,.23*a);
      if(motif==="blade" || motif==="thunder" || motif==="finish"){
        const angle=motif==="blade"?.78:i*2.4;
        batch.card(p,1.8,18+f*18,color,.57*a,2,0,angle);
      }
    }
    // The three additive base sheets and eight overlapping heads otherwise
    // obscure the new arcs. Ease back to full native weight before retirement.
    if(changing) plan.weight=1-.64*power;
    light.set(power*(changing?.09:.12));
    if(!power || changing) return;
    const dissolve=motif==="dissolve",wind=motif==="wind",petals=motif==="petals",gate=motif==="gate";
    const open=Math.min(1,t/.42),pull=Math.max(0,Math.min(1,(t-.56)/1.25));
    const bloom=Math.sin(Math.PI*u);
    const count=level===0?24:level===1?14:8;
    for(let i=0;i<count;i++) {
      const h=(i*.293+t*(dream?.29:.43+.18*(i*.618%1)))%1;
      const a=2.4*i+t*(wind?3.8:dream?1.2:gate?-.64:.62)+(petals?u*3:dissolve?h*2.7:0);
      const r=seal?radius*(.68+.15*Math.sin(a*3)):
        petals?(12+25*(i*.364%1))*(id===452?2.6:1)*(1-.51*bloom):
        gate?(28+9*(i*.364%1))*open*(1-.32*pull):
        dissolve?48*h:dream?45+19*Math.sin(h*Math.PI):wind?25+25*h:12+26*((i*.364)%1);
      const y=seal?2:motif==="earth"?26*Math.sin(h*Math.PI):
        petals?(id===452?4+115*h:24+50*h):dissolve?55+h*(36*(i*.364%1)-34):
        gate?2+Math.sin(Math.PI*h)*(14+30*pull):78*h;
      p.set(r*Math.cos(a),y,r*Math.sin(a)).add(center);
      const alpha=power*Math.sin(Math.PI*h)*(gate?open*Math.min(1,(1-u)*3):1);
      if(seal || wind || dream || motif==="wraith") {
        const angle=a-(seal?.13:.34);
        q.set(r*Math.cos(angle),y-(seal?0:5),r*Math.sin(angle)).add(center);
        batch.line(q,p,1.55,color,.37*alpha,seal);
      } else if(gate || motif==="heal") {
        q.copy(p);q.y-=7;
        batch.line(q,p,1,color,.39*alpha);
      }
      batch.card(p,petals?2.4:1.3,petals?4:2.2,color,.55*alpha,motif==="earth"?3:2,.12,petals?a*2:a);
    }
  }
  return {draw,dispose:()=>light.release()};
}
