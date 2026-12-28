(function () {
  window.walletUI.enhance();
  function el(id) { return document.getElementById(id); }
  var panel=el('guest-center'), t=window.walletLocale.t;
  var data, busy = false;
  function money(value) {
    var fraction = ('000000' + Math.abs(value % 1000000)).slice(-6).replace(/0+$/, '');
    return (value < 0 ? '-' : '') + Math.floor(Math.abs(value)/1000000) + '.' + (fraction+'00').slice(0, Math.max(2, fraction.length));
  }
  function history(kind) {
    var box = el('gc-history');
    box.textContent = '';
    window.walletUI.tab.value=kind;
    if (!data[kind].length) box.textContent = t('暂无记录');
    data[kind].forEach(function (entry) {
      var row=document.createElement('div'), amount=document.createElement('b');
      row.textContent = new Date(entry.postedAt).toLocaleString(window.walletLocale.language);
      amount.textContent = (kind==='credit'?'+':'−') + money(entry.micros) + ' USDT';
      row.appendChild(amount);
      if(entry.product==='delist'){
        var item=document.createElement('small');
        item.textContent=t('视频下架')+' · '+(entry.title || entry.item);
        row.appendChild(item);
      }
      if(kind==='debit' && entry.video){
        var again=document.createElement('a');
        again.href=location.pathname+'#download-'+entry.video;
        again.textContent=(entry.title || entry.video)+' · '+t('免费重新下载');
        again.onclick=function(event){
          event.preventDefault();
          if(!buying) selectVideo(entry.video,true);
        };
        row.appendChild(again);
      }
      box.appendChild(row);
    });
  }
  var msg=el('gc-msg');
  function page(id) {
    ['save','signin','gc-data'].forEach(function(x){el(x).hidden=x!==id;});
    msg.textContent='';
  }
  async function request(action,body) {
    var res=await fetch('/api/download/'+action,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json','X-Download-Guest':'1'},body:JSON.stringify(body||{})});
    if(action==='account' && res.status===401) return res.json();
    if(!res.ok) throw Error(String(res.status));
    return res.json();
  }
  function render(account) {
    page('gc-data');
    var firstLoad=!data || data.guest!==account.guest;
    data=account;
    enabled=account.rechargeEnabled;
    if(firstLoad) deposit(false);
    if(videoId && !buying){
      if(delisting) reviewDelist(videoId);
      else selectVideo(videoId,false);
    }
    el('gc-id').textContent=data.guest;
    el('gc-balance').textContent=money(data.balance);
    el('gc-credit').textContent=money(data.totals.credit);
    el('gc-debit').textContent=money(data.totals.debit);
    history('credit');
    el('bind').hidden=data.bound;
    el('email-state').textContent=data.bound?t('已绑定邮箱。请妥善保管编号和邮箱，凭这两项即可重置密码。'):
      t('尚未绑定邮箱。请保存编号和密码，遗失后无法找回。');
  }
  async function run(action,body) {
    if(busy) return;
    busy=true;
    msg.textContent=t('处理中…');
    try {
      var result=await request(action,body);
      if(action==='account' && !result.guest && (result.legacy || videoId)) {
        intent='';
        result=await request('create');
      }
      if(result.password) {
        page('save');
        el('number').textContent=result.guest;
        el('initial').textContent=result.password;
      } else if(action==='logout') {
        location.replace(location.pathname);
      } else {
        if(typeof result.bound==='undefined' && action!=='account') result=await request('account');
        if(!result.guest) page('signin');
        else {
          render(result);

          if(action==='bind') msg.textContent=t('邮箱绑定成功。');
          if(action==='change'||action==='recover') msg.textContent=t('密码已更新，其他设备已退出。');
        }
      }
    } catch(err) {
      if(el('gc-data').hidden && el('save').hidden) page('signin');
      msg.textContent=({'400':t('请检查邮箱格式，新密码至少 12 位且不能与原密码相同。'),'401':t('编号、邮箱或密码不匹配，或登录已过期。'),'409':t('无法完成操作，请检查绑定状态或重新登录。'),'429':t('操作频繁，请稍后再试。'),'503':t('服务暂不可用，请稍后重试。')})[err.message] || t('请求失败，请检查网络和浏览器 Cookie 设置。');
    } finally {
      busy=false;
      msg.scrollIntoView({block:'nearest'});
    }
  }
  Array.prototype.forEach.call(document.forms,function(form){
    form.onsubmit=function(event){
      event.preventDefault();
      var values={};
      new FormData(form).forEach(function(value,key){values[key]=key==='guest'?value.trim().toUpperCase():value;});
      run(form.dataset.action,values);
      form.querySelectorAll('input[type=password],input[name=code]').forEach(function(input){input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));});
    };
  });
  el('create').onclick=function(){run('create',{confirm:'yes'});};
  el('logout').onclick=function(){run('logout');};
  async function saveCredentials(number,password){
    const canvas=document.createElement('canvas');
    canvas.width=1200;
    canvas.height=680;
    const ctx=canvas.getContext('2d');
    function line(text,y,color,font){
      ctx.font=font;
      ctx.fillStyle=color;
      ctx.fillText(text,68,y,1064);
    }
    ctx.fillStyle='#141414';
    ctx.fillRect(0,0,1200,680);
    ctx.fillStyle='#409eff';
    ctx.fillRect(0,0,1200,10);
    line(t('客人中心'),100,'#e5eaf3','bold 46px sans-serif');
    line(location.origin,155,'#79bbff','30px sans-serif');
    ctx.fillStyle='#1d1e1f';
    ctx.fillRect(44,200,1112,318);
    line(t('客户编号'),260,'#a3a6ad','30px sans-serif');
    line(number,326,'#e5eaf3','bold 44px monospace');
    line(t('登录密码'),403,'#a3a6ad','30px sans-serif');
    line(password,468,'#ffffff','bold 44px monospace');
    line(t('图片含明文密码，请妥善保管，不要分享。'),608,'#e6a23c','27px sans-serif');
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    canvas.width=0;
    if(!blob) throw Error('png');
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download='account-'+number.slice(-4)+'.png';
    document.body.appendChild(link);
    try{link.click();}
    finally{
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    }
  }
  el('saved').onclick=async function(){
    const password=el('initial').textContent;
    if(this.disabled || !password || busy) return;
    this.disabled=true;
    try{
      await saveCredentials(el('number').textContent,password);
      el('initial').textContent='';
      el('number').textContent='';
      page('gc-data');
      await run('account');
    }catch(e){
      msg.textContent=t('无法保存图片，请重试或复制账户信息。');
    }finally{this.disabled=false;}
  };
  function copy(value,btn) {
    if(!navigator.clipboard){msg.textContent=t('请手动复制并保存');return;}
    navigator.clipboard.writeText(value).then(function(){btn.querySelector('span').textContent=t('已复制');},function(){msg.textContent=t('请手动复制并保存');});
  }
  el('copy').onclick=function(){copy(t('客户编号 ')+el('number').textContent+ '\n'+t('密码')+' '+el('initial').textContent,this);};
  el('gc-copy').onclick=function(){copy(data.guest,this);};
  panel.addEventListener('wallet-tab',function(e){history(e.detail);});
  window.addEventListener('beforeunload',function(e){if(el('initial').textContent){e.preventDefault();e.returnValue='';}});
  window.addEventListener('pageshow',function(e){if(e.persisted) location.reload();});
  window.addEventListener('wallet-language',function(){
    if(data) history(window.walletUI.tab.value);
    if(currentOrder) el('dep-ref').textContent=t('订单号')+' '+currentOrder.id+(currentOrder.txId?' · TXID '+currentOrder.txId:'');
  });
  var currentOrder;
  var orderId='', pollTimer, countdown, depBusy=false, enabled=false;
  function stopPolling(){
    clearTimeout(pollTimer);
    clearInterval(countdown);
  }
  function showOrder(order){
    currentOrder=order;
    stopPolling();
    var note=el('dep-note');
    el('dep-pay').hidden=true;
    el('dep-new').hidden=true;
    el('dep-refresh').hidden=true;
    if(!order){
      orderId='';
      el('dep-ref').textContent='';
      el('dep-new').hidden=!enabled;
      note.textContent=enabled?'':t('充值服务暂不可用。');
      return;
    }
    orderId=order.id;
    el('dep-ref').textContent=t('订单号 ')+order.id;
    if(order.status==='credit'){
      note.textContent=t('已到账')+' +'+order.amount+' USDT';
      el('dep-ref').textContent+=' · TXID '+order.txId;
      orderId='';
      el('dep-new').hidden=!enabled;
      request('account').then(function(a){if(a.guest===data.guest) render(a);}).catch(function(){note.textContent+=' · '+t('请刷新余额');});
      return;
    }
    var deadline=Date.now()+new Date(order.expiresAt).getTime()-order.serverTime;
    if(!Number.isFinite(deadline)) throw Error("invalid expiry");
    function tick(){
      var left=Math.ceil((deadline-Date.now())/1000);
      if(left<=0 || order.status==='expired'){
        clearInterval(countdown);
        el('dep-pay').hidden=true;
        note.textContent=t('订单已过期，请勿再转账。已付款请等待确认并保留交易哈希。');
        el('dep-new').hidden=!enabled;
        return;
      }
      note.textContent=t('等待链上确认 · 剩余 ')+Math.floor(left/60)+':'+String(left%60).padStart(2,'0');
    }
    el('dep-refresh').hidden=false;
    if(deadline>Date.now() && order.status==='pending' && enabled){
      el('dep-pay').hidden=false;
      el('dep-wallet').textContent=order.address;
      el('dep-amount').textContent=order.amount;
      el('dep-copy').querySelector('span').textContent=t('复制地址');
      el('dep-copy-amount').querySelector('span').textContent=t('复制金额');
      var canvas=el('dep-qr');
      canvas.hidden=!order.qr;
      if(order.qr){
        var ctx=canvas.getContext('2d');
        ctx.fillStyle='white';ctx.fillRect(0,0,185,185);ctx.fillStyle='black';
        order.qr.forEach(function(row,y){
          row.split('').forEach(function(bit,x){if(bit==='1') ctx.fillRect(20+5*x,20+5*y,5,5);});
        });
      }
      countdown=setInterval(tick,1000);
    }
    tick();
    if(order.status==='pending') pollTimer=setTimeout(function(){deposit(false);},15000);
  }
  function depositFeedback(text,state){
    var box=el('dep-feedback');
    box.hidden=!text;
    box.dataset.state=state;
    box.querySelector('span').textContent=text;
    box.querySelector('time').textContent=text && state!=='busy'
      ? new Date().toLocaleTimeString(window.walletLocale.language,{hour12:false}) : '';
  }
  async function deposit(create,manual){
    if(depBusy || !data) return;
    depBusy=true;
    clearTimeout(pollTimer);
    if(create) depositFeedback('','');
    if(manual){
      el('dep-refresh').querySelector('span').textContent=t('正在查询…');
      depositFeedback(t('正在查询…'),'busy');
    }
    el('dep-create').disabled=true;
    el('dep-refresh').disabled=true;
    try {
      var firstCheck=!orderId;
      var payload=create?{amount:el('dep-value').value}:{id:orderId};
      payload.guest=data.guest;
      var result=await request(create?'deposit':manual?'deposit-check':'deposit-status',payload);
      showOrder(result.order);
      var order=result.order;
      if(order && order.status==='credit') depositFeedback(t('已确认到账'),'credit');
      else if(order && (order.status==='expired' || new Date(order.expiresAt).getTime()<=order.serverTime))
        depositFeedback(t('订单已过期，请勿再转账。已付款请等待确认并保留交易哈希。'),'expired');
      else if(manual) depositFeedback(order?t('暂未查到已确认的转账。若已付款，请勿重复转账。'):t('未找到订单，请刷新页面。'),'pending');
      else if(el('dep-feedback').dataset.state==='error') depositFeedback('','');
      if(result.order && (firstCheck || create)) el('deposit').open=true;
    } catch(e){
      clearInterval(countdown);
      el('dep-pay').hidden=true;
      el('dep-refresh').hidden=false;
      el('dep-note').textContent=({'401':t('登录失效，请刷新并重新登录。'),'400':t('请输入 10–500，最多两位小数。'),'429':t('操作频繁，请稍后查询。')})[e.message]||t('暂时无法查询，请勿转账或重复付款，稍后重新查询。');
      depositFeedback(el('dep-note').textContent,'error');
      if(orderId && e.message!=='401') pollTimer=setTimeout(function(){deposit(false);},15000);
    } finally {
      if(manual) el('dep-refresh').querySelector('span').textContent=t('查询到账状态');
      depBusy=false;
      el('dep-create').disabled=false;
      el('dep-refresh').disabled=false;
    }
  }
  el('dep-create').onclick=function(){
    var input=el('dep-value');
    if(!/^[1-9]\d{1,2}(\.\d{1,2})?$/.test(input.value) || !input.validity.valid){
      depositFeedback(t('请输入 10–500，最多两位小数。'),'error');
      input.focus();
      return;
    }
    deposit(true);
  };
  el('dep-refresh').onclick=function(){deposit(false,true);};
  el('dep-copy').onclick=function(){copy(el('dep-wallet').textContent,this);};
  el('dep-copy-amount').onclick=function(){copy(el('dep-amount').textContent,this);};

  var intent='', localMedia;
  try { intent=sessionStorage.getItem('download-intent')||'';sessionStorage.removeItem('download-intent'); }catch(e){}
  var target=location.hash.match(/^#(download|recharge|delist|report-recharge)-([a-f0-9]{24})$/);
  var reportRecharge=target && target[1]==='report-recharge';
  var delisting=target && (target[1]==='delist' || reportRecharge),reportIntent=null;
  try{
    var savedReport=sessionStorage.getItem('delist-intent');
    sessionStorage.removeItem('delist-intent');
    if(savedReport && delisting && !reportRecharge) reportIntent=JSON.parse(savedReport);
  }catch(e){}
  if(delisting) intent='';
  var videoId=target && target[2], confirmedRecharge=target && target[1]==='recharge';
  var buying=false, selection=0;
  if(videoId && !delisting) window.history.replaceState(null,'',location.pathname+'#download-'+videoId);
  async function reviewDelist(id){
    var current=++selection,guest=data.guest;
    var button=el('delist-start'),status=el('delist-status');
    el('delist').hidden=false;
    button.hidden=true;
    status.textContent=t('正在查询…');
    function action(text,fn){
      button.querySelector('span').textContent=t(text);
      button.onclick=fn;
      button.hidden=false;
    }
    function failure(e){
      status.textContent=e.message==='404'?t('视频已下架。'):t('请重新核对下架状态及消费记录。');
      button.hidden=true;
      if(e.message!=='404') action('重新核对',function(){reviewDelist(id);});
    }
    function result(r){
      button.hidden=true;
      status.textContent=r.pending?t('已扣款，正在下架，请稍后查询。'):t('视频已下架。');
      if(r.pending) action('重新核对',function(){reviewDelist(id);});
    }
    try{
      var proof=reportIntent && reportIntent.video===id?reportIntent:null;
      reportIntent=null;
      var quote=await request('delist-quote',{guest:guest,video:id,intent:proof?proof.intent:'',reason:proof?proof.reason:''});
      if(current!==selection) return;
      el('delist-title').textContent=quote.title||id;
      if(quote.done || quote.pending) return result(quote);
      if(quote.price!==30000000) throw Error('price');
      el('gc-balance').textContent=money(quote.balance);
      if(quote.balance<quote.price){
        status.textContent=t('余额不足，下架此视频需要 30 USDT。');
        if(reportRecharge){
          reportRecharge=false;
          window.history.replaceState(null,'',location.pathname+'#delist-'+id);
          el('deposit').open=true;
          el('deposit').scrollIntoView({block:'start'});
        }
        action('前往充值',async function(){
          if(await window.siteDialog({wallet:true,title:'余额不足',message:'下架此视频需要 ',amount:'30 USDT',action:'前往充值'})){
            el('deposit').open=true;
            el('deposit').scrollIntoView({block:'start'});
          }
        });
        return;
      }
      status.textContent=t('全站下架后，所有人将无法在本站播放或下载此视频。已保存的副本不会删除。');
      async function submit(reason){
        if(buying || current!==selection) return;
        buying=true;
        button.disabled=true;
        try{
          if(!reason) reason=await window.reportDialog();
          if(!reason) return;
          if(current!==selection || guest!==data.guest) return;
          status.textContent=t('处理中…');
          var approved=proof && quote.direct?proof:await request('delist-intent',{video:id,reason:reason,price:String(quote.price)});
          if(!approved.intent || current!==selection || guest!==data.guest) throw Error('409');
          var reply=await request('delist',{guest:guest,video:id,reason:reason,intent:approved.intent,price:String(quote.price),authorization:quote.authorization});
          result(reply);
          var fresh=await request('account').catch(function(){return null;});
          if(fresh && fresh.guest===guest){render(fresh);history('debit');}
        }catch(e){failure(e);}
        finally{button.disabled=false;buying=false;}
      }
      action('举报删除',function(event){if(event.isTrusted) submit('');});
      if(proof && quote.direct) await submit(proof.reason);
    }catch(e){if(current===selection) failure(e);}
  }
  async function insufficient(ask){
    el('purchase-status').textContent=t('余额不足，单片需要 2.99 USDT。请充值后再次点击下载。');
    el('purchase-start').querySelector('span').textContent=t('前往充值');
    function openDeposit(){
      el('deposit').open=true;
      el('deposit').scrollIntoView({behavior:'smooth',block:'start'});
    }
    el('purchase-start').onclick=openDeposit;
    if(confirmedRecharge || (ask && await window.askRecharge(true,'2.99 USDT'))) openDeposit();
    confirmedRecharge=false;
  }
  async function selectVideo(id,direct){
    if(buying) return;
    delisting=false;
    el('delist').hidden=true;
    var current=++selection;
    videoId=id;
    window.history.replaceState(null,'',location.pathname+'#download-'+id);
    el('purchase').hidden=false;
    var button=el('purchase-start'), status=el('purchase-status');
    button.hidden=true;
    el('purchase-file').hidden=true;
    el('purchase-share').hidden=true;
    if(localMedia) localMedia.release();
    status.textContent=t('正在核对购买记录…');
    try {
      var ticket=intent;intent='';
      var result=await request('quote',{guest:data.guest,video:id,intent:ticket});
      if(current!==selection) return;
      el('purchase-title').textContent=result.title;
      el('gc-balance').textContent=money(result.balance);
      button.hidden=false;
      button.disabled=false;
      if(!result.owned && result.balance<result.price){await insufficient(result.direct);return;}
      confirmedRecharge=false;
      button.querySelector('span').textContent=result.owned?t('免费下载'):t('下载')+' · '+money(result.price)+' USDT';
      status.textContent=result.owned?t('已购买，再次下载不扣费。'):t('购买后浏览器直接读取视频并合成 MP4，失败可免费重试。');
      button.onclick=function(){purchase(id,result.authorization);};
      if(result.direct || (direct && result.owned)) await purchase(id,result.authorization);
    } catch(e){
      status.textContent=e.message==='404'?t('视频已下架或无法下载。'):t('无法读取购买信息，请刷新重试。');
    }
  }
  async function purchase(id,authorization){
    if(buying) return;
    buying=true;
    var button=el('purchase-start'),status=el('purchase-status'),file=el('purchase-file');
    var stop=el('purchase-stop'),progress=el('purchase-progress'),share=el('purchase-share');
    var granted=false, job, wake;
    button.disabled=true;
    status.textContent=t('检查本机合成能力…');
    try {
      localMedia=await import('/local-mp4.mjs?v=2');
      job=await localMedia.prepare();
      if(!job.disk && !(await window.siteDialog({title:t('本机存储受限'),message:t('当前浏览器仅支持内存合成，文件超过 128 MB 将无法保存。'),action:t('继续下载')}))){
        localMedia.release();
        status.textContent=t('已取消，本次未扣费。');
        return;
      }
      var result=await request('buy',{guest:data.guest,video:id,price:'2990000',authorization:authorization});
      granted=true;
      var fresh=await request('account').catch(function(){return null;});
      if(fresh && fresh.guest===data.guest){render(fresh);history('debit');}
      if(navigator.wakeLock) wake=await navigator.wakeLock.request('screen').catch(function(){return null;});
      stop.hidden=false;
      progress.hidden=false;
      progress.value=0;
      stop.onclick=function(){job.cancel();};
      var label=result.charged?t('已扣 2.99 USDT'):t('已购买，本次免费');
      status.textContent=label+' · '+t('正在从源站读取视频，请保持前台。');
      var out=await job.run(result.url,result.origins,id,function(percent){
        progress.value=percent;
        status.textContent=label+' · '+t('本机合成 ')+percent+'%';
      });
      file.href=out.href;
      file.download=out.file.name;
      file.hidden=false;
      button.hidden=true;
      status.textContent=t('MP4 已合成（')+(out.file.size/1048576).toFixed(1)+t(' MB）。请保存文件后再关闭页面。');
      if(navigator.canShare && navigator.canShare({files:[out.file]})){
        share.hidden=false;
        share.onclick=function(){
          navigator.share({files:[out.file]}).catch(function(e){
            if(e.name!=='AbortError') status.textContent=t('请使用「保存 MP4 文件」下载。');
          });
        };
      }
      if(!matchMedia('(pointer: coarse)').matches) file.click();
    } catch(e){
      if(localMedia) localMedia.release();
      if(e.message==='402') await insufficient(true);
      else if(e.message==='409'){
        status.textContent=t('购买信息已过期，请重新核对。');
        button.querySelector('span').textContent=t('重新核对');
        button.onclick=function(){selectVideo(id,false);};
      }
      else {
        status.textContent=({'401':t('请重新登录。'),'404':t('视频不可用。'),'422':t('当前片源不支持下载。'),'429':t('操作频繁，请稍后重试。'),
          'unsupported':t('浏览器不支持本地合成，请使用新版浏览器并通过 HTTPS 访问。'),
          'storage':t('本机存储空间不足或文件超过浏览器限制。'),'format':t('视频格式不兼容或不支持直播。'),
          'origin':t('源站域名未获授权。'),'cancel':t('已取消本地合成。'),'timeout':t('源站响应超时。'),
          'source':t('无法读取媒体，请检查分片、密钥权限和跨域配置。'),'cdn':t('源站拒绝访问或文件不可用。')})[e.message] || t('下载失败，请核对消费记录。');
        if(granted){button.querySelector('span').textContent=t('免费重试');status.textContent+=t(' 购买已保留，重试不扣费。');}
      }
    } finally {
      if(wake) wake.release().catch(function(){});
      stop.hidden=true;
      progress.hidden=true;
      button.disabled=false;
      buying=false;
    }
  }
  run('account');
}());
