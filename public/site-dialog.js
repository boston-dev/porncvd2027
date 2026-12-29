(function(){
  'use strict';
  var loading,pending=false;
  function loadComponents(){
    if(window.walletUI) return Promise.resolve();
    if(!loading){
      var css=document.createElement('link');
      css.rel='stylesheet';
      css.href='/vendor/element-wallet/wallet.css?v=2';
      var styles=new Promise(function(resolve,reject){css.onload=resolve;css.onerror=reject;});
      document.head.appendChild(css);
      var components=new Promise(function(resolve,reject){
        var script=document.createElement('script');
        script.src='/vendor/element-wallet/wallet.js?v=6';
        script.onload=function(){if(window.walletUI) resolve();else reject(Error('wallet'));};
        script.onerror=reject;
        document.head.appendChild(script);
      });
      loading=Promise.all([styles,components]).catch(function(error){loading=null;throw error;});
    }
    return loading;
  }
  window.adControls=function(container,skip){
    return loadComponents().then(function(){return window.walletUI.adControls(container,skip);});
  };
  window.siteDialog=async function(options){
    if(pending) return false;
    pending=true;
    try{
      await loadComponents();
      return await window.walletUI.confirm(options);
    }finally{pending=false;}
  };
  window.reportDialog=function(){
    return window.siteDialog({report:true,title:'举报删除',message:'',action:'删除 · 30 USDT'});
  };
  window.askRecharge=function(cn,price){
    return window.siteDialog({wallet:true,title:'余额不足',message:'下载此视频需要 ',amount:price,action:'前往充值'});
  };
}());
