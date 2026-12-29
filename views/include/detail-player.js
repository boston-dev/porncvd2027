    (function () {
        function decUrl(str) {
            var bytes, i, size, encoded = '';
            if (str.slice(0, 3) === 'v2.') {
                bytes = atob(str.slice(3));
                if (bytes.length % 2) return '';
                size = bytes.length / 2;
            } else {
                // 兼容旧版页面数据。
                bytes = atob(str.replace(/./g, function (c) {
                    return String.fromCharCode(c.charCodeAt(0) - 3);
                }));
                size = bytes.length;
            }
            for (i = 0; i < size; i++) {
                var b = bytes.charCodeAt(i);
                if (bytes.length !== size) b ^= bytes.charCodeAt(i + size);
                encoded += '%' + ('0' + b.toString(16)).slice(-2);
            }
            return decodeURIComponent(encoded);
        }

        function dplay(ad) {
            var input = document.getElementById('video-in');
            if (!input || !input.value) return;
            var url;
            try {
                url = decUrl(input.value);
            } catch (err) {
                return;
            } finally {
                input.value = '';
                input.removeAttribute('value');
            }
            if (!url || /[\x00-\x1f]/.test(url)) return;
            var source = input.getAttribute('data-source') || '';
            if (!/^(?:https?:)?\/\//i.test(url)) url = source + url;
            var link = document.createElement('a');
            link.href = url;
            if (!/^https?:$/.test(link.protocol)) return;
            var initialVideo = document.getElementById('video-player');
            var img = initialVideo && initialVideo.poster || '';
            var isHls = input.getAttribute('data-type') === 'm3u8' || /\.m3u8(?:[?#]|$)/i.test(url);
            var advertising = !!ad;
            var original = {url:url,pic:img,type:isHls?'customHls':'auto'};
            var options = {
                url:ad?ad.url:url, pic:img,
                type:ad?(ad.hls?'customHls':'auto'):original.type,
                customType:{customHls:function(video){
                    if(window.Hls && Hls.isSupported()){
                        if(video._hls) video._hls.destroy();
                        var hls=video._hls=new Hls();
                        hls.on(Hls.Events.ERROR,function(event,data){
                            if(advertising && data.fatal) finish('error');
                        });
                        hls.loadSource(video.src);
                        hls.attachMedia(video);
                    }else if(video.canPlayType('application/vnd.apple.mpegurl')){
                        video.src=video.src;
                    }else if(advertising) setTimeout(function(){finish('error');},0);
                }}
            };
            var dp=new DPlayer({
                container:document.getElementById('dplayer'),autoplay:false,
                theme:'#FDAF3A',loop:!advertising,lang:'zh-cn',screenshot:true,
                hotkey:true,preload:'auto',volume:0.7,mutex:true,video:options
            });
            var timer, started=false, playing=false, mounting=false, controls, landing, fired={};
            // DPlayer handles the native play event, but swallows play() rejections.
            // Policy denial must leave playback paused until the viewer presses play.
            var generation=0;
            function autoplay(){
                var video=dp.video, current=++generation;
                if(!video || !video.play) return;
                if(current===1){
                    video.muted=false;
                    if(video.volume===0) video.volume=0.7;
                    if(dp.switchVolumeIcon) dp.switchVolumeIcon();
                }
                video.playsInline=true;
                video.setAttribute('playsinline','');
                video.setAttribute('webkit-playsinline','');
                var attemptedReady=false, stopped=false;
                function cleanup(){
                    stopped=true;
                    video.removeEventListener('playing',cleanup);
                    video.removeEventListener('pause',cleanup);
                    video.removeEventListener('canplay',retryReady);
                }
                function retryReady(){
                    if(current!==generation || stopped || attemptedReady || !video.paused) return;
                    attemptedReady=true;
                    attempt();
                }
                function denied(error){
                    if(current!==generation || stopped) return cleanup();
                    if(error && error.name==='NotAllowedError'){
                        clearTimeout(timer);
                        cleanup();
                        return;
                    }
                    if(error && error.name==='AbortError' && !attemptedReady){
                        if(video.readyState>=3) retryReady();
                        else video.addEventListener('canplay',retryReady);
                        return;
                    }
                    cleanup();
                }
                function attempt(){
                    try{
                        var promise=video.play();
                        if(promise && promise.catch) promise.catch(denied);
                    }catch(err){denied(err);}
                }
                video.addEventListener('playing',cleanup);
                video.addEventListener('pause',cleanup);
                attempt();
            }
            function showLanding(){
                if(landing || !ad.click) return;
                var wrap=dp.container.querySelector('.dplayer-video-wrap');
                if(!wrap) return;
                var anchor=document.createElement('a');
                anchor.href=expand(ad.click);
                if(anchor.protocol!=='https:' || !anchor.hostname || anchor.username || anchor.password) return;
                anchor.target='_blank';
                anchor.rel='noopener noreferrer sponsored';
                anchor.className='ad-landing';
                anchor.setAttribute('aria-label',window.walletLocale?window.walletLocale.t('了解详情'):'Ad');
                // Keep DPlayer's lower control bar and its touch area independent.
                anchor.style.cssText='position:absolute;left:0;right:0;top:0;bottom:54px;cursor:pointer;outline-offset:-3px';
                anchor.addEventListener('click',function(event){
                    event.stopPropagation();
                    if(!event.isTrusted || !advertising || !playing || dp.video.paused || dp.video.ended){
                        event.preventDefault();
                        return;
                    }
                    track('click');
                });
                wrap.appendChild(anchor);
                landing=anchor;
            }
            function hideControls(){
                if(landing && landing.parentNode) landing.parentNode.removeChild(landing);
                landing=null;
                playing=false;
                if(controls) controls.close();
                controls=null;
            }
            function toolbar(){
                if(!advertising || !playing || dp.video.paused || dp.video.ended ||
                   controls || mounting || !window.adControls) return;
                mounting=true;
                window.adControls(dp.container,function(){finish('skip');})
                    .then(function(ui){
                        mounting=false;
                        if(!advertising || !playing || dp.video.paused || dp.video.ended){
                            ui.close();
                            return;
                        }
                        controls=ui;
                        var duration=dp.video.duration,pos=dp.video.currentTime;
                        if(isFinite(duration) && duration>0){
                            controls.update(Math.ceil(duration-pos),pos>=(ad.percent?duration*ad.offset/100:ad.offset));
                        }
                    }).catch(function(){mounting=false;});
            }
            function track(name){
                if(fired[name]) return;
                fired[name]=true;
                (ad.events[name]||[]).forEach(function(link){
                    var pixel=new Image();
                    pixel.referrerPolicy='no-referrer';
                    pixel.src=expand(link.replace(/\[ERRORCODE\]/gi,'405'));
                });
            }
            function finish(event){
                if(!advertising) return;
                advertising=false;
                clearTimeout(timer);
                if(event!=='complete' || started) track(event);
                hideControls();
                if(dp.video._hls){dp.video._hls.destroy();dp.video._hls=null;}
                if(dp.setting){
                    dp.setting.loop=true;
                    if(dp.template.loopToggle) dp.template.loopToggle.checked=true;
                }
                dp.switchVideo(original);
                autoplay();
            }
            function watchdog(){
                clearTimeout(timer);
                timer=setTimeout(function(){finish('error');},8000);
            }
            if(advertising){
                watchdog();
                dp.on('canplay',function(){if(advertising) clearTimeout(timer);});
                dp.on('waiting',function(){if(advertising){hideControls();watchdog();}});
                dp.on('pause',function(){if(advertising){clearTimeout(timer);hideControls();}});
                dp.on('playing',function(){
                    if(!advertising || dp.video.paused || dp.video.ended) return;
                    playing=true;
                    showLanding();
                    clearTimeout(timer);
                    if(!started){
                        started=true;
                        track('impression');track('start');
                    }
                    toolbar();
                });
                dp.on('ended',function(){finish('complete');});
                dp.on('error',function(){if(advertising){hideControls();setTimeout(function(){finish('error');},0);}});
                if(document.readyState!=='complete') document.addEventListener('DOMContentLoaded',toolbar);
            }
            var playStart = 0;
            var reported = false;
            autoplay();
            dp.on('timeupdate', function () {
                if(advertising){
                    var pos=dp.video.currentTime, duration=dp.video.duration;
                    if(!started || !isFinite(duration) || duration<=0) return;
                    var skip=ad.percent?duration*ad.offset/100:ad.offset;
                    if(controls) controls.update(Math.ceil(duration-pos),pos>=skip);
                    if(pos>=duration/4) track('firstQuartile');
                    if(pos>=duration/2) track('midpoint');
                    if(pos>=duration*0.75) track('thirdQuartile');
                    return;
                }
                if (reported) return;
                var now = Date.now();
                if (!playStart) playStart = now;
                if (now - playStart < 15000) return;

                // 保持原有计时规则。先标记再发送，网络异常时不在每次播放事件中重试。
                reported = true;
                try {
                    var match = location.pathname.match(/\/javs\/([a-f0-9]{24})\.html$/i);
                    if (!match) return;
                    var cover = document.querySelector('meta[property="og:image"]');
                    var title = document.querySelector('meta[property="og:title"]');
                    var image = document.createElement('a');
                    if (cover && cover.content) image.href = cover.content;
                    var request = new XMLHttpRequest();
                    request.open('POST', '/view/online.html', true);
                    request.setRequestHeader('Content-Type', 'application/json');
                    request.timeout = 8000;
                    request.send(JSON.stringify({
                        id: match[1],
                        source: image.host ? image.protocol + '//' + image.host : '',
                        img: image.pathname || '',
                        title: title ? title.content : ''
                    }));
                } catch (err) {
                    // 上报不可用时继续播放。
                }
            });
        }


        // VAST Linear only. Never execute scripts or HTML supplied by the ad exchange.
        function expand(url){
            return url.replace(/\[(CACHEBUSTING|CACHEBUSTER|RANDOM)\]|%%CACHEBUSTER%%/gi,function(){
                return String(Math.floor(10000000+Math.random()*90000000));
            }).replace(/\[TIMESTAMP\]/gi,encodeURIComponent(new Date().toISOString()));
        }
        function link(node){
            var url=(node && node.textContent || '').trim().replace(/^\/\//,'https://');
            return /^https:\/\/[^\s]+$/i.test(url)?url:'';
        }
        function offset(value){
            if(/^\d+(\.\d+)?%$/.test(value)) return parseFloat(value);
            if(!/^\d+:\d\d:\d\d(\.\d+)?$/.test(value)) return Infinity;
            var p=value.split(':');
            return Number(p[0])*3600+Number(p[1])*60+Number(p[2]);
        }
        function preroll(tag,backup,end){
            if(!/^https:\/\//i.test(tag) || !window.DOMParser || !window.XMLHttpRequest) return dplay();
            var now=Date.now();
            end=end || now+4000;
            if(now>=end) return dplay();
            var events=Object.create(null),done=false,active,deadline=backup?now+2000:end;
            function resolve(ad){
                if(done) return;
                done=true;
                clearTimeout(timer);
                if(active && active.readyState!==4) active.abort();
                if(!ad && backup) return preroll(backup,'',end);
                dplay(ad);
            }
            var timer=setTimeout(function(){resolve();},deadline-now);
            function collect(root,selector,name){
                var list=root.querySelectorAll(selector);
                for(var i=0;i<list.length && i<64;i++){
                    var key=name||list[i].getAttribute('event'),url=link(list[i]);
                    if(!url || !key) continue;
                    var urls=events[key]||(events[key]=[]);
                    if(urls.indexOf(url)<0) urls.push(url);
                }
            }
            function parse(text,depth){
                if(!text || text.length>524288 || /<!DOCTYPE/i.test(text)) return resolve();
                var xml=new DOMParser().parseFromString(text,'application/xml');
                if(xml.getElementsByTagName('parsererror').length) return resolve();
                var root=xml.querySelector('Ad > InLine, Ad > Wrapper');
                if(!root) return resolve();
                collect(root,'Impression','impression');
                collect(root,'Error','error');
                collect(root,'Linear Tracking','');
                collect(root,'Linear ClickTracking','click');
                if(root.localName==='Wrapper'){
                    var next=link(root.querySelector('VASTAdTagURI'));
                    if(next && depth<3) return load(next,depth+1);
                    return resolve();
                }
                var linear=root.querySelector('Linear');
                if(!linear) return resolve();
                var files=linear.querySelectorAll('MediaFile'),chosen,rank=-1;
                for(var i=0;i<files.length;i++){
                    var file=files[i],url=link(file),type=(file.getAttribute('type')||'').toLowerCase();
                    if(!url || file.getAttribute('apiFramework')) continue;
                    var hls=/^(application\/(x-mpegurl|vnd.apple.mpegurl)|audio\/mpegurl)$/.test(type);
                    if(type!=='video/mp4' && !hls) continue;
                    var priority=(hls?0:10000)-Math.abs((Number(file.getAttribute('width'))||640)-720);
                    if(priority>rank || !chosen){chosen={url:expand(url),hls:hls};rank=priority;}
                }
                if(!chosen) return resolve();
                var skip=linear.getAttribute('skipoffset')||'';
                chosen.offset=offset(skip);
                chosen.percent=/%$/.test(skip);
                chosen.events=events;
                chosen.click=link(linear.querySelector('ClickThrough'));
                resolve(chosen);
            }
            function load(url,depth){
                if(done || Date.now()>=deadline) return resolve();
                try{
                    var xhr=active=new XMLHttpRequest();
                    xhr.open('GET',expand(url),true);
                    xhr.timeout=Math.max(1,deadline-Date.now());
                    xhr.onerror=xhr.ontimeout=function(){resolve();};
                    xhr.onload=function(){
                        if(done || xhr!==active) return;
                        if(xhr.status!==200) return resolve();
                        try{parse(xhr.responseText,depth);}catch(e){if(!done) resolve();else throw e;}
                    };
                    xhr.send();
                }catch(e){resolve();}
            }
            load(tag,0);
        }
        var data=document.getElementById('video-in');
        if(data) preroll(data.getAttribute('data-vast')||'',data.getAttribute('data-vast-backup')||'');
    }());
