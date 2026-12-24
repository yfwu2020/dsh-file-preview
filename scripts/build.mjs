import {build} from 'esbuild'
import {copyFile,mkdir,readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
await mkdir('lib',{recursive:true})
await copyFile('src/index.js','lib/index.js')
await copyFile('node_modules/pdfjs-dist/LICENSE','lib/PDFJS-LICENSE')
await build({
  plugins:[{name:'lazy-pdf',setup(build){
    build.onLoad({filter:/pdfjs-dist\/build\/pdf(\.worker)?\.min\.mjs$/},async args=>({
      contents:await readFile(args.path,'utf8'),loader:'text'
    }))
  }}],
  entryPoints:['src/client.js'],outfile:'lib/client.js',bundle:true,format:'cjs',
  platform:'browser',target:'es2022',external:['react','react-dom/client','@deepseek-ai/dsh-client-ui-primitives/client'],
  loader:{'.css':'text','.html':'text'},
  banner:{js:'window.__ModuleLoader__.load({id:"@yfwu2020/dsh-file-preview",factory:(require)=>{const module={exports:{}};const exports=module.exports;'},
  footer:{js:'return {apply:module.exports.apply,inject:module.exports.inject};}});'}
})
