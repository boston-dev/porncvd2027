let active;
export function release(){
  if(!active) return;
  const {worker,href}=active;
  active=null;
  if(href) URL.revokeObjectURL(href);
  worker.postMessage({type:'cancel'});
  setTimeout(()=>worker.terminate(),1500);
}
export async function prepare(){
  release();
  const worker=new Worker('/mp4-worker.mjs?v=2',{type:'module'});
  const current=active={worker};
  function wait(message,finish,progress){
    return new Promise((resolve,reject)=>{
      let timer;
      function error(code){clearTimeout(timer);reject(new Error(code));}
      function reset(){clearTimeout(timer);timer=setTimeout(()=>error('timeout'),finish==='ready'?30000:300000);}
      reset();
      current.cancel=()=>error('cancel');
      worker.onerror=()=>error('unsupported');
      worker.onmessage=({data})=>{
        if(data.type==='error') return error(data.code);
        if(data.type==='progress'){reset();progress(data.percent);}
        if(data.type===finish){clearTimeout(timer);resolve(data);}
      };
      worker.postMessage(message);
    });
  }
  try{
    const {disk}=await wait({type:'init'},'ready');
    return {
      disk,
      cancel(){current.cancel();release();},
      async run(url,origins,id,progress){
        const result=await wait({type:'start',url,origins},'done',progress);
        const file=new File([result.file],id+'.mp4',{type:'video/mp4'});
        current.href=URL.createObjectURL(file);
        return {file,href:current.href};
      }
    };
  }catch(e){release();throw e;}
}
window.addEventListener('pagehide',release);
