import * as T from "three";
import {graphics,smallDevice} from "./graphics.js";
import {pressure} from "./render-scale.js";
import {suspended} from "./activity.js";
import {habitat,survey,flights,visits,shoals} from "./wildlife-sites.js";
import {wildlifeBatch,frequency} from "./wildlife-models.js";

const tau=2*Math.PI;
const types=["birds","butterflies","fish"];
const ranges={birds:1390,butterflies:550,fish:740};
const smooth=T.MathUtils.smoothstep;
const fract=t=>t-Math.floor(t);

function route(type,site,index,kinds) {
  const seed=fract(.31+index*.618);
  const names=[kinds[index%kinds.length]];
  if(type==="fish") {
    const count=site.radius<26?2:site.radius<48?3:5;
    while(names.length<count) names.push(kinds[(index+names.length)%kinds.length]);
  } else if(type==="birds" && names[0]!=="kite" && index%3!==2) names.push(names[0]);
  const area=type==="fish"?new T.Sphere(site.center,site.radius+25):
    new T.Sphere().setFromPoints(site.points);
  if(type!=="fish") area.radius+=48;
  return {...site,names,area,seed,time:seed*site.period,rest:0,seen:false,outside:0,
    poses:names.map(name=>({name,p:new T.Vector3(),dir:new T.Vector3()}))};
}

// A flock shares one arc-length clock. A second bird banks into the
// same turns slightly later. Large wings alternate flapping and gliding.
function fly(r,o,i) {
  const {p,dir,name}=o,t=r.time;
  const u=fract((t-i*.29)/r.period);
  r.curve.getPointAt(u,p);
  r.curve.getTangentAt(u,dir);
  const ahead=r.curve.getTangentAt(fract(u+.022),r.ahead??=new T.Vector3());
  p.x+=dir.z*14*i;p.z-=dir.x*14*i;
  p.y+=i*6+4*Math.sin(t*1.75+r.seed*9-i);
  o.bank=T.MathUtils.clamp((dir.x*ahead.z-dir.z*ahead.x)*1.27,-.6,.6);
  const coast=smooth(Math.sin(t*1.5+r.seed*11),name==="swallow"?.33:-.6,.93);
  const beat=t*frequency(name)+i*2.73;
  o.phase=.11+Math.sin(beat)*(.82-.76*coast);
  o.other=.37*Math.cos(beat)*(1-coast);
}

function visit(r,o) {
  const t=r.time,leg=t/r.period,k=Math.floor(leg);
  const a=r.points[k%2],b=r.points[1-k%2];
  const fraction=leg-k,f=smooth(fraction,0,.72),lift=Math.sin(Math.PI*f);
  const side=Math.sin(f*8.2+k)*lift*3;
  o.dir.subVectors(b,a).setY(0).normalize();
  o.p.lerpVectors(a,b,f);
  o.p.x+=side*o.dir.z;o.p.z-=side*o.dir.x;
  o.p.y+=.68+lift*(21+2*Math.sin(f*16+k));
  const yaw=Math.atan2(o.dir.x,o.dir.z)+Math.PI*smooth(fraction,.81,1);
  o.dir.set(Math.sin(yaw),.38*lift*Math.cos(Math.PI*f),Math.cos(yaw));
  o.bank=lift*.4*Math.sin(9*f+r.seed);
  o.phase=T.MathUtils.lerp(1.12+.16*Math.sin(3*t),.62+.84*Math.sin(frequency(o.name)*t),smooth(lift,0,.3));
  o.other=0;
}

function swim(r,o,i) {
  const t=r.time;
  // Integrate a non-negative velocity so small schools slow almost to a
  // stop together. The remaining lateral movement stays inside the pool.
  const beat=t*.83+r.seed*8;
  o.cruising=Math.cos(beat)>-.28;
  const u=tau*((t+1.18*Math.sin(beat))/r.period+i/r.poses.length*.68);
  const a=Math.cos(r.angle),b=Math.sin(r.angle),s=Math.sin(u),c=Math.cos(u);
  const scale=1-.075*(i%3)+.027*Math.sin(t+i);
  const x=r.radius*scale*c,z=r.radius*scale*s*.62;
  o.p.set(r.center.x+a*x-b*z,r.center.y-5.3+.85*Math.sin(t*1.28+i),r.center.z+b*x+a*z);
  o.dir.set(-a*s-.62*b*c,0,-b*s+.62*a*c);
  o.bank=0;
  o.phase=t*frequency(o.name)+i*1.7;
  o.other=r.center.y;
}

const motion={birds:fly,butterflies:visit,fish:swim};
const cameraMatrix=new T.Matrix4(),frustum=new T.Frustum(),sphere=new T.Sphere();

function draw(group,eye,dt,budget,light,fade,people,stats) {
  const {type,batch,routes}=group;
  const range=ranges[type]*(1-budget*.12);
  const limit=[16,12,8,5][budget];
  let visible=0,lead;
  batch.begin();
  for(const r of routes) {
    const distance=r.area.distanceToPoint(eye);
    const outside=distance>=range || !frustum.intersectsSphere(r.area);
    if(outside || fade<=0 || type==="fish" && eye.y<=r.center.y+2) {
      if(type==="birds" && r.seen && (r.outside+=dt)>.65) {
        r.rest=5+9*r.seed;r.seen=false;
      }
      if(outside) r.rest=Math.max(0,r.rest-dt);
      continue;
    }
    r.outside=0;
    if(r.rest>0) {r.rest=Math.max(0,r.rest-dt);continue;}
    r.time+=dt;
    // Small or distant silhouettes need fewer pose evaluations; camera
    // culling and fade are still continuous, also after a paused pan.
    const far=distance>range*.53;
    const interval=far?.09:budget>=2?.045:0;
    if(r.updated==null || r.time-r.updated>=interval) {
      r.poses.forEach((o,i)=>motion[type](r,o,i));
      stats.sampled+=r.poses.length;r.updated=r.time;
    }
    for(const o of r.poses) {
      const d=eye.distanceTo(o.p);
      const radius=type==="birds"?28:type==="fish"?13:6;
      if(d>=range || !frustum.intersectsSphere(sphere.set(o.p,radius))) continue;
      if(type==="butterflies" && people.visible && people.children.some(n=>n.visible && n.position.distanceToSquared(o.p)<32**2)) continue;
      let size=fade*(1-smooth(d,range*.76,range));
      if(type==="birds") size*=Math.min(1,d/(radius*15));
      if(type==="fish") size*=smooth(eye.y-r.center.y,2,22)*Math.min(1,r.radius/26);
      if(size<.015) continue;
      batch.add(o.name,o.p,o.dir,size,o.bank,o.phase,o.other,light);
      if(type==="fish" && !lead && o===r.poses[0]) lead=r;
      r.seen=true;
      if(++visible>=limit) break;
    }
    if(visible>=limit) break;
  }
  if(type==="fish") batch.ripple(lead,light*fade);
  batch.finish();
  stats.visible+=visible;
}

export function sceneWildlife(info,scene,main,names,layers,people,water,waterFX,plants) {
  const h=habitat(info);
  if(!h || !layers.length) return;
  const groups=new Map(),stats={sampled:0,visible:0};
  let grid,previous,playing=true,badWeather=false,fade=1,air=1;

  function drop(type) {
    groups.get(type)?.batch.dispose();
    groups.delete(type);
  }
  function dispose() {
    types.forEach(drop);
    grid=null;previous=undefined;stats.sampled=stats.visible=0;
  }

  return {groups,stats,
    conditions(active,weather) {playing=active;badWeather=weather;},
    prepare(renderer,camera,now) {
      const dt=previous===undefined?0:T.MathUtils.clamp(now-previous,0,.1);
      previous=now;
      stats.sampled=stats.visible=0;
      fade=T.MathUtils.clamp(fade+dt*(playing?3:-4),0,1);
      air=T.MathUtils.clamp(air+dt*(badWeather?-2:2),0,1);
      let budget;
      for(const type of types) {
        const aquatic=type==="fish",kinds=h[type];
        if(!kinds.length || (!aquatic && h.night) || graphics(type)!=="on" || suspended) {
          if(groups.has(type)) drop(type);
          continue;
        }
        let group=groups.get(type);
        if(!group && (!playing || !aquatic && badWeather)) continue;
        if(budget===undefined) {
          budget=Math.max(smallDevice?1:0,pressure(renderer));
          camera.updateMatrixWorld();
          frustum.setFromProjectionMatrix(cameraMatrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
        }
        const source=aquatic?waterFX.geometry():type==="butterflies"?!!plants?.cover.visible:null;
        if(!group || source!==group.source) {
          grid??=survey(main,names,layers,water,h,scene);
          if(!grid) continue;
          const sites=aquatic?shoals(grid,source.pools):type==="birds"?flights(grid,kinds[0]):visits(grid,plants?.cover);
          const routes=sites.map((site,i)=>route(type,site,i,kinds));
          group={type,source,routes,batch:group?.batch??wildlifeBatch(scene,type)};
          groups.set(type,group);
        }
        draw(group,camera.position,dt,budget,h.night?.58:1,fade*(aquatic?1:air),people,stats);
      }
      if(!groups.size) grid=null;
    },
    dispose
  };
}
