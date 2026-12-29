import {h,ref,render,defineComponent,onMounted,onUnmounted,nextTick} from 'vue';
import {ElDialog} from 'element-plus/es/components/dialog/index.mjs';
import {ElIcon} from 'element-plus/es/components/icon/index.mjs';
import {ElSelect,ElOption} from 'element-plus/es/components/select/index.mjs';
import {ElButton} from 'element-plus/es/components/button/index.mjs';
import {ElAlert} from 'element-plus/es/components/alert/index.mjs';
import {ElInput} from 'element-plus/es/components/input/index.mjs';
import {ElTabs,ElTabPane} from 'element-plus/es/components/tabs/index.mjs';
import {ElCollapse,ElCollapseItem} from 'element-plus/es/components/collapse/index.mjs';
import {ElCard} from 'element-plus/es/components/card/index.mjs';
import {ElProgress} from 'element-plus/es/components/progress/index.mjs';
import {WarningFilled,Wallet,Lock,Download,CopyDocument,CreditCard,User,DArrowRight} from '@element-plus/icons-vue';

const i18n=window.walletLocale;
const t=i18n.t;
const icon=component=>h(ElIcon,null,()=>h(component));
function language(){
  const code=ref(i18n.language);
  const change=()=>{code.value=i18n.language;};
  onMounted(()=>window.addEventListener('wallet-language',change));
  onUnmounted(()=>window.removeEventListener('wallet-language',change));
  return code;
}
const Language=defineComponent({
  setup(){
    const locale=language();
    return ()=>h(ElSelect,{class:'wallet-language',modelValue:locale.value,
      'aria-label':i18n.labels[i18n.locales.indexOf(locale.value)],teleported:false,
      'onUpdate:modelValue':i18n.choose},()=>i18n.locales.map((value,i)=>h(ElOption,{key:value,value,label:i18n.names[i]})));
  }
});
function confirm(options){
  const host=document.createElement('div');
  host.className='wallet-theme dark wallet-overlay';
  const prior=document.activeElement;
  document.body.append(host);
  return new Promise(resolve=>{
    let accepted=false;
    const reason=ref('');
    const open=ref(true);
    const finish=()=>{
      render(null,host);
      host.remove();
      if(prior?.isConnected) prior.focus({preventScroll:true});
      resolve(accepted);
    };
    const Prompt=defineComponent({
      setup(){
        const locale=language();
        return ()=>h(ElDialog,{
          alignCenter:true,modelValue:open.value,lang:locale.value,
          class:'site-prompt sp-panel',width:'min(460px, calc(100vw - 32px))',
          'onUpdate:modelValue':value=>open.value=value,onClosed:finish,
          closeOnClickModal:true,closeOnPressEscape:true,destroyOnClose:true
        },{
          header:({titleId,titleClass})=>h('div',{id:titleId,class:[titleClass,'sp-title-row']},[
            icon(options.wallet?Wallet:WarningFilled),h('span',{id:'sp-title'},t(options.title))
          ]),
          default:()=>h('div',{id:'sp-text'},[
            options.report?h('label',{for:'report-reason',class:'sp-reason'},t('删除理由')):null,
            options.report?h(ElInput,{id:'report-reason',type:'textarea',rows:3,maxlength:120,showWordLimit:true,
              modelValue:reason.value,'onUpdate:modelValue':value=>reason.value=value,
              placeholder:t('请填写理由，请勿包含个人信息。')}):null,
            t(options.message),options.amount?h('strong',options.amount):null]),
          footer:()=>h('div',{class:'sp-actions'},[h(Language),h('div',{class:'sp-buttons'},[
            options.notice?null:h(ElButton,{class:'sp-cancel',onClick:()=>open.value=false},()=>t('取消')),
            h(ElButton,{type:options.report?'danger':'primary',class:'sp-ok',
              disabled:!!options.report && !reason.value.trim(),
              onClick:()=>{accepted=options.report?reason.value.trim():true;open.value=false;}},()=>t(options.action))
          ])])
        });
      }
    });
    render(h(Prompt),host);
  });
}
// Embed component roots without moving forms or changing the API controller's stable IDs.
function mount(node,component){
  const host=document.createElement('div');
  host.className='ep-mount';
  node.replaceWith(host);
  render(component,host);
  return host;
}
function wrap(node,component,props){

  const host=mount(node,h(component,props,()=>h('div',{class:'ep-content',ref:target=>{
    if(target && !target.contains(node)) target.append(node);
  }})));
  return host;
}
function field(input){
  const attrs=Object.fromEntries([...input.attributes].map(a=>[a.name,a.value]));
  delete attrs.value;
  if(input.required) attrs.required=true;
  const value=ref(input.value);
  mount(input,h(defineComponent({
    setup(){return ()=>h(ElInput,{...attrs,size:'large',modelValue:value.value,
      'onUpdate:modelValue':v=>value.value=v});}
  })));
}
function collapse(node){
  const title=node.querySelector('summary').textContent;
  const visible=ref([]);
  const content=document.createElement('div');
  content.className='wallet-section';
  content.append(...[...node.childNodes].filter(n=>n.nodeName!=='SUMMARY'));
  const host=mount(node,h(defineComponent({
    setup(){
      const locale=language();
      return ()=>h(ElCollapse,{modelValue:visible.value,'onUpdate:modelValue':v=>visible.value=v},()=>[
        h(ElCollapseItem,{name:'body'},{
          title:()=>h('span',{class:'wallet-section-title',lang:locale.value},[
            icon(node.id==='deposit'?CreditCard:Lock),t(title)
          ]),
          default:()=>h('div',{ref:target=>{if(target && !target.contains(content)) target.append(content);}})
        })
      ]);
    }
  })));
  host.id=node.id;
  host.className='wallet-collapse';
  const sync=()=>host.toggleAttribute('open',visible.value.length>0);
  Object.defineProperty(host,'open',{get:()=>visible.value.length>0,set:value=>{visible.value=value?['body']:[];sync();}});
  host.addEventListener('click',()=>nextTick(sync));
}
const activeTab=ref('credit');
const progress=ref(0);
function enhance(){
  const center=document.getElementById('guest-center');
  if(!center) return;
  const head=center.querySelector('.gc-head');
  const languageHost=document.createElement('div');
  head.appendChild(languageHost);
  render(h(Language),languageHost);
  for(const input of center.querySelectorAll('input')) field(input);
  for(const btn of center.querySelectorAll('button:not([data-kind])')){
    const primary=btn.classList.contains('primary')||btn.id==='create'||btn.closest('form');
    const copy=btn.id.includes('copy');
    const text=btn.textContent;
    mount(btn,h(ElButton,{id:btn.id||undefined,hidden:btn.hidden,nativeType:btn.type,
      type:btn.id==='logout'?'danger':primary||copy||btn.id==='dep-refresh'?'primary':'default',
      plain:copy || ['logout','create'].includes(btn.id),
      icon:copy?CopyDocument:btn.id==='purchase-start'?Download:undefined,
      size:copy?'default':'large',class:primary?'wallet-primary':undefined},()=>text));
  }
  for(const note of center.querySelectorAll('p.warning')){
    const text=note.textContent;
    mount(note,h(ElAlert,{type:'warning',showIcon:true,closable:false,title:text}));
  }
  for(const section of center.querySelectorAll('details')) collapse(section);
  const tabs=center.querySelector('.gc-tabs');
  const names=[...tabs.children].map(n=>[n.dataset.kind,n.textContent]);
  mount(tabs,h(defineComponent({
    setup(){
      const locale=language();
      return ()=>h(ElTabs,{class:'gc-tabs',lang:locale.value,modelValue:activeTab.value,
        'onUpdate:modelValue':value=>center.dispatchEvent(new CustomEvent('wallet-tab',{detail:value}))},
        ()=>names.map(([name,label])=>h(ElTabPane,{name,key:name,label:t(label)})));
    }
  })));
  const meter=document.getElementById('purchase-progress');
  const progressHost=mount(meter,h(defineComponent({
    setup:()=>()=>h(ElProgress,{percentage:progress.value})
  })));
  progressHost.id=meter.id;
  progressHost.className='wallet-progress';
  progressHost.hidden=true;
  Object.defineProperty(progressHost,'value',{set:n=>progress.value=n});
  wrap(center.querySelector('.gc-wallet'),ElCard,{shadow:'never',class:'balance-card'});
  wrap(center.querySelector('.gc-id'),ElCard,{shadow:'never',class:'identity-card'});
  wrap(center.querySelector('#gc-history'),ElCard,{shadow:'never',class:'history-card'});
  const heading=head.querySelector('strong');
  render(icon(User),head.insertBefore(document.createElement('span'),heading));
  i18n.translate(center);
}
function adControls(container,skip){
  const host=document.createElement('div');
  host.className='wallet-theme dark ad-tools';
  container.appendChild(host);
  const remaining=ref(null),allowed=ref(false);
  render(h(defineComponent({setup(){
    const locale=language();
    return ()=>h('div',{class:'ad-strip',lang:locale.value},[
      h('span',{class:'ad-time'},
        t('广告')+(remaining.value===null?'':' · '+remaining.value+'s')),
      allowed.value?h(ElButton,{text:true,onClick:skip},()=>[t('跳过广告'),icon(DArrowRight)]):null
    ]);
  }})),host);
  return {update(seconds,canSkip){remaining.value=Math.max(0,seconds);allowed.value=canSkip;},
    close(){render(null,host);host.remove();}};
}
window.walletUI={confirm,enhance,tab:activeTab,adControls};

const admin=document.getElementById('removal-admin');
if(admin){
  admin.textContent='';
  render(h(defineComponent({setup(){
    const rows=ref([]),page=ref(1),more=ref(false),busy=ref(false),error=ref('');
    async function post(body){
      const res=await fetch(location.pathname,{method:'POST',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json','X-Removal-Admin':'1'},body:JSON.stringify(body)});
      if(!res.ok) throw Error('request');
      return res.json();
    }
    async function load(n,row){
      if(busy.value) return;
      busy.value=true;
      error.value='';
      try{
        if(row){
          if(!await confirm({title:'确认恢复上架？',message:'恢复后所有人都能再次访问，原扣费记录保留，不自动退款。',action:'恢复上架'})) return;
          await post({action:'restore',record:row._id});
        }
        const result=await post({action:'list',page:n});
        rows.value=result.rows;more.value=result.more;page.value=n;
      }catch{error.value='未能确认操作结果，请刷新核对。';}
      finally{busy.value=false;}
    }
    const button=(label,click,disabled=false,type='default')=>h(ElButton,{type,disabled:busy.value||disabled,onClick:click},()=>label);
    const date=s=>new Date(s).toLocaleString('zh-CN',{hour12:false});
    onMounted(()=>load(1));
    return ()=>[
      h('header',[h('h1','付费下架管理'),button('刷新',()=>load(page.value))]),
      error.value?h(ElAlert,{title:error.value,type:'error',closable:false}):null,
      busy.value?h('p','处理中…'):!rows.value.length&&!error.value?h('p','暂无付费下架记录'):null,
      ...rows.value.map(r=>h(ElCard,{key:r._id,shadow:'never'},()=>h('article',[
        h('div',[h('h2',r.title||r.item),h('p','视频编号 '+r.item),h('p','客户编号 '+r.guest),
          h('b','扣费 '+(r.micros/1e6).toFixed(2)+' USDT'),h('p','扣费时间 '+date(r.postedAt)),
          h('p','删除理由 '+(r.reportReason||'未填写'))]),
        r.restoredAt?h('span','已恢复 · '+date(r.restoredAt)):r.pendingDelist?h('span',r.restoring?'恢复中':'下架中'):
          button('恢复上架',()=>load(page.value,r),false,'primary')
      ]))),
      h('footer',[button('上一页',()=>load(page.value-1),page.value===1),h('span','第 '+page.value+' 页'),button('下一页',()=>load(page.value+1),!more.value)])
    ];
  }})),admin);
}
