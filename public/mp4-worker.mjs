import {Input, Output, Conversion, HLS_FORMATS, UrlSource, Mp4OutputFormat, StreamTarget,
  AppendOnlyStreamTarget} from './vendor/mediabunny/mediabunny-1.66.8.mjs';

let root, handle, access, fileName, outputFile, input, conversion, canceled=false;
const send=(type,values={})=>postMessage({type,...values});
const fail=code=>{throw new Error(code);};
async function cleanup(){
  try{ access?.close(); }catch{}
  access=null;
  if(root && fileName) await root.removeEntry(fileName).catch(()=>{});
}
async function prepare(){
  if(!self.isSecureContext || !self.crypto?.subtle || !self.WritableStream) fail('unsupported');
  try{
    root=await navigator.storage.getDirectory();
    // Stale temporary files from closed/crashed tabs are not kept permanently.
    for await(const [name] of root.entries()){
      const stamp=/^paid-(\d+)-[\w-]+\.mp4$/.exec(name);
      if(stamp && Date.now()-Number(stamp[1])>86400000) await root.removeEntry(name).catch(()=>{});
    }
    fileName='paid-'+Date.now()+'-'+crypto.randomUUID()+'.mp4';
    handle=await root.getFileHandle(fileName,{create:true});
    access=await handle.createSyncAccessHandle();
  }catch{ await cleanup(); }
  send('ready',{disk:!!access});
}
async function merge({url,origins}){
  const parts=[];
  let diskLimit=4*1024**3;
  if(access && navigator.storage.estimate){
    const estimate=await navigator.storage.estimate().catch(()=>null);
    const available=estimate?.quota-estimate?.usage;
    if(Number.isFinite(available)) diskLimit=Math.min(diskLimit,Math.floor(available*0.8));
  }
  let size=0, last=-1;
  function validate(value){
    const u=new URL(value);
    if(!origins.includes(u.origin) || u.username || u.password || u.protocol!=='https:') fail('origin');
    return u;
  }
  const source=new UrlSource(validate(url),{
    maxCacheSize:8*1024*1024,parallelism:2,
    requestInit:{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'},
    getRetryDelay:n=>n<2?1:null,
    fetchFn:async(resource,options)=>{
      validate(resource instanceof Request?resource.url:resource);
      const response=await fetch(resource,{...options,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'});
      if(!response.ok) fail('cdn');
      return response;
    }
  });
  input=new Input({source,formats:HLS_FORMATS});
  const video=await input.getPrimaryVideoTrack();
  if(!video || await video.isLive()) fail('format');
  const audio=await input.getPrimaryAudioTrack();
  const disk=!!access;
  const target=disk?new StreamTarget(new WritableStream({
    write({data,position}){
      if(canceled) fail('cancel');
      if(!Number.isSafeInteger(position) || position<0 || position+data.byteLength>diskLimit) fail('storage');
      if(access.write(data,{at:position})!==data.length) fail('storage');
      size=Math.max(size,position+data.length);
    }
  }),{chunked:true,chunkSize:2*1024*1024}):new AppendOnlyStreamTarget(new WritableStream({
    write(data){
      size+=data.byteLength;
      if(size>128*1024*1024) fail('storage');
      parts.push(new Blob([data]));
    }
  }));
  const output=new Output({format:new Mp4OutputFormat({fastStart:disk?false:'fragmented'}),target});
  conversion=await Conversion.init({input,output,tracks:'primary'});
  if(!conversion.isValid || !conversion.utilizedTracks.includes(video) ||
      (audio && !conversion.utilizedTracks.includes(audio))) fail('format');
  conversion.onProgress=p=>{
    const percent=Math.min(99,Math.floor(p*100));
    if(percent!==last && percent>=0){send('progress',{percent});last=percent;}
  };
  await conversion.execute();
  if(canceled || !size) fail('cancel');
  if(disk){
    access.flush();access.close();access=null;
    outputFile=await handle.getFile();
  }else outputFile=new Blob(parts,{type:'video/mp4'});
  send('done',{file:outputFile});
}
self.onmessage=async({data})=>{
  try{
    if(data.type==='init') await prepare();
    if(data.type==='start') await merge(data);
    if(data.type==='cancel'){
      canceled=true;
      input?.dispose();
      await conversion?.cancel().catch(()=>{});
      await cleanup();
      self.close();
    }
  }catch(err){
    await cleanup();
    const code=err.name==='QuotaExceededError'?'storage':err.message;
    send('error',{code:['unsupported','storage','format','origin','cdn','cancel'].includes(code)?code:'source'});
  }finally{if(data.type==='start') input?.dispose();}
};
