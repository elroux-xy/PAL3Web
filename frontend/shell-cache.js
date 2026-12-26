// The HTML and import map stay in memory. Only the exact local static paths
// referenced by this document are eligible for persistent storage.
export function files(doc) {
  const imports=JSON.parse(doc.querySelector('script[type=importmap]').textContent).imports;
  const icons=doc.querySelector('meta[name="pal3-icons"]')?.content.split(" ")??[];
  return new Set([...Object.values(imports),...icons,
    ...Array.from(doc.querySelectorAll('link[rel=stylesheet],link[rel=icon],script[src]'),
      el=>el.getAttribute("src")??el.getAttribute("href"))]);
}

export async function cacheShell(doc) {
  let worker;
  try {
    worker=navigator.serviceWorker?.controller;
    if (!worker || !window.caches) return false;
  } catch {return false;}
  const version=doc.querySelector('meta[name="pal3-app"]')?.content;
  const request={type:"pal3-shell",version,files:[...files(doc)],current:doc===document};
  return new Promise((resolve,reject)=>{
    const pipe=new MessageChannel();
    const close=()=>{pipe.port1.close();clearTimeout(timer);};
    const timer=setTimeout(()=>{close();reject(Error("检查静态文件超时"));},45000);
    pipe.port1.onmessage=({data})=>{
      close();
      if (data==="incomplete") reject(Error("静态文件不完整"));
      else resolve(data==="ready");
    };
    worker.postMessage(request,[pipe.port2]);
  });
}
