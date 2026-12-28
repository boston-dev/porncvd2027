(function(){
  'use strict';
  var loading,pending=false;
  function loadComponents(){
    if(window.walletUI) return Promise.resolve();
    if(!loading){
      var css=document.createElement('link');
      css.rel='stylesheet';
      css.href='/vendor/element-wallet/wallet.css?v=1';
      var styles=new Promise(function(resolve,reject){css.onload=resolve;css.onerror=reject;});
      document.head.appendChild(css);
      loading=Promise.all([styles,import('/vendor/element-wallet/wallet.js?v=1')]);
    }
    return loading;
  }
  window.siteDialog=async function(options){
    if(pending) return false;
    pending=true;
    try{
      await loadComponents();
      return await window.walletUI.confirm(options);
    }finally{pending=false;}
  };
  window.askRecharge=function(cn,price){
    return window.siteDialog({wallet:true,title:'余额不足',message:'下载此视频需要 ',amount:price,action:'前往充值'});
  };
}());
