"use strict";
// Explicit CDN origins apply to playlists, media segments and authorized HLS keys.
const origins=[...new Set((process.env.DOWNLOAD_ORIGINS ||
  "https://red.hjduas.xyz,https://hani.hjduas.xyz,https://cc.hjduas.xyz").split(",").map(value=>{
  const url=new URL(value.trim());
  if(url.protocol!=="https:" || url.username || url.password) throw Error("Invalid DOWNLOAD_ORIGINS");
  return url.origin;
}))];
function source(video){
  try{
    if(typeof video.url!=="string" || !video.url || /[\x00-\x1f\x7f\\#]/.test(video.url)) return null;
    if(/^[a-z][\w+.-]*:/i.test(video.url) && !/^https:\/\//i.test(video.url)) return null;
    const value=/^(?:https:)?\/\//i.test(video.url)?video.url:(video.source||"")+video.url;
    const url=new URL(value,"https://invalid.invalid/");
    if(!origins.includes(url.origin) || url.username || url.password || url.hash || !/\.(mp4|m3u8)$/i.test(url.pathname)) return null;
    return url.href;
  }catch{return null;}
}
module.exports={source,origins};
