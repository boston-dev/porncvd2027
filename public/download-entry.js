(function(){
  var group=document.querySelector('.feedback-group[data-endpoint]');
  if(group && window.fetch){
    fetch(group.dataset.endpoint,{headers:{'X-Browser-Language':navigator.language||''},cache:'no-store',redirect:'error',credentials:'omit'})
      .then(function(response){return response.ok?response.json():null;})
      .then(function(data){
        if(!data || new URL(data.url).protocol!=='https:') return;
        group.href=data.url;
        group.hidden=false;
      }).catch(function(){ /* Keep the invite hidden if access cannot be checked. */ });
  }
  var form=document.querySelector('.buy-form');
  if(!window.fetch) return;
  var report=document.getElementById('delist-entry'),reporting=false;
  var itemId=report?report.hash.slice('#delist-'.length):form && form.elements.video.value;
  if(!itemId) return;
  if(report) report.addEventListener('click',async function(event){
    event.preventDefault();
    if(reporting || !event.isTrusted) return;
    reporting=true;
    var video=itemId;
    try{
      var reason=await window.reportDialog();
      if(!reason) return;
      report.setAttribute('aria-busy','true');
      var response=await fetch('/api/download/delist-intent',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json','X-Download-Guest':'1'},body:JSON.stringify({video:video,reason:reason,price:'30000000'})});
      if(!response.ok) throw Error(String(response.status));
      var state=await response.json();
      if(state.insufficient || state.loginRequired){
        if(!await window.siteDialog({wallet:true,title:state.loginRequired?'尚未登录':'余额不足',message:'下架此视频需要 ',amount:'30 USDT',action:state.loginRequired?'客人中心':'前往充值'})) return;
        location.assign(report.pathname+'#report-recharge-'+video);
      }else if(state.intent){
        sessionStorage.setItem('delist-intent',JSON.stringify({video:video,reason:reason,intent:state.intent}));
        location.assign(report.href);
      }
    }catch(e){
      await window.siteDialog({title:'举报删除',message:e.message==='404'?'视频已下架。':'请重新核对下架状态及消费记录。',notice:true,action:'我知道了'});
    }finally{reporting=false;report.removeAttribute('aria-busy');}
  });
  var entry=document.getElementById('guest-entry');
  var label=form && form.querySelector('[data-download-label]');
  var owned=false;
  function showPrice(isFree){
    owned=isFree;
    if(!label) return;
    var text=isFree?'免费下载':'下载 · 2.99 USDT';
    label.textContent=window.walletLocale?window.walletLocale.t(text):text;
  }
  if(entry){
    var revision=0;
    async function refreshEntry(){
      var current=++revision;
      entry.hidden=true;
      showPrice(false);
      if(document.hidden) return;
      try{
        var response=await fetch('/api/download/entry',{
          method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
          headers:{'Content-Type':'application/json','X-Download-Guest':'1'},body:JSON.stringify({video:itemId})
        });
        if(!response.ok) return;
        var state=await response.json();
        if(current!==revision) return;
        entry.hidden=state.visible!==true;
        showPrice(state.owned===true);
      }catch(e){ /* Keep the entry hidden when eligibility is unknown. */ }
    }
    document.addEventListener('visibilitychange',refreshEntry);
    window.addEventListener('pageshow',function(e){if(e.persisted) refreshEntry();});
    refreshEntry();
  }
  if(!form) return;
  form.addEventListener('submit',async function(event){
    event.preventDefault();
    if(!event.isTrusted || !event.submitter || event.submitter!==form.querySelector('button') || (navigator.userActivation && !navigator.userActivation.isActive)) return;
    var video=form.elements.video.value;
    var button=form.querySelector('button');
    if(button.disabled) return;
    button.disabled=true;
    var cn=form.action.indexOf('/zh-CN/')!==-1;
    var destination='#download-';
    try{
      try{sessionStorage.removeItem('download-intent');}catch(e){}
      var response=await fetch('/api/download/intent',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json','X-Download-Guest':'1'},
        body:JSON.stringify({video:video,price:form.elements.price.value,freeOnly:owned?'1':'0'})});
      if(response.status===409 && entry) await refreshEntry();
      if(!response.ok) throw Error('lookup');
      var result=await response.json();
      if(result.insufficient || result.loginRequired){
        var price=(result.price/1000000).toFixed(2)+' USDT';
        var accepted=result.loginRequired
          ? await window.siteDialog({title:cn?'尚未登录':'尚未登入',message:cn?'请前往客人中心登录或充值。':'請前往客人中心登入或儲值。',action:'客人中心'})
          : await window.askRecharge(cn,price);
        if(!accepted) return;
        destination='#recharge-';
      }else if(result.intent){
        try{sessionStorage.setItem('download-intent',result.intent);}catch(e){}
      }
    }catch(e){
      await window.siteDialog({title:cn?'查询失败':'查詢失敗',message:cn?'暂时无法查询余额，请稍后再试。':'暫時無法查詢餘額，請稍後再試。',action:'我知道了',notice:true});
      return;
    }
    finally{button.disabled=false;button.focus({preventScroll:true});}
    location.assign(form.action+destination+video);
  });
}());
