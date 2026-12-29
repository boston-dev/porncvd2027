const fs=require('node:fs');
const path=require('node:path');
const esbuild=require('esbuild');
const modules=path.dirname(path.dirname(require.resolve('element-plus/package.json')));
const out=path.join(__dirname,'../public/vendor/element-wallet');
fs.mkdirSync(out,{recursive:true});
const result=esbuild.buildSync({
  absWorkingDir:__dirname, entryPoints:['wallet.js'],bundle:true,minify:true,metafile:true,
  nodePaths:[modules],target:'es2020',format:'iife',legalComments:'linked',
  define:{'process.env.NODE_ENV':'"production"',__VUE_OPTIONS_API__:'true',__VUE_PROD_DEVTOOLS__:'false',__VUE_PROD_HYDRATION_MISMATCH_DETAILS__:'false'},
  outfile:path.join(out,'wallet.js')
});
const css=['base','el-icon','el-overlay','el-dialog','el-button','el-input','el-select','el-option','el-scrollbar','el-popper','el-tooltip','el-card','el-alert','el-tabs','el-tab-pane','el-collapse','el-collapse-item','el-progress','dark/css-vars'];
const styles=css.map(name=>fs.readFileSync(path.join(modules,'element-plus/theme-chalk',name+'.css'),'utf8')).join('\n');
fs.writeFileSync(path.join(out,'wallet.css'),styles.replaceAll('html.dark','.wallet-theme.dark')+'\n'+fs.readFileSync(path.join(__dirname,'ad-tools.css'),'utf8'));
const packages=new Set();
for(const file of Object.keys(result.metafile.outputs).filter(s=>s.endsWith('wallet.js'))){
  for(const name of Object.keys(result.metafile.outputs[file].inputs)){
    const pkg=name.replaceAll('\\','/').split('node_modules/').pop().match(/^(@[^/]+\/)?[^/]+/)[0];
    if(name.includes('node_modules')) packages.add(pkg);
  }
}
const licenses=[];
for(const pkg of packages){
  const folder=path.join(modules,pkg);
  const filename=fs.readdirSync(folder).find(n=>/^license(\.\w+)?$/i.test(n));
  if(filename) licenses.push(pkg+'\n'+fs.readFileSync(path.join(folder,filename),'utf8'));
}
fs.writeFileSync(path.join(out,'LICENSES.txt'),licenses.join('\n\n'));
