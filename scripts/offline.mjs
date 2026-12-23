import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
const cards=JSON.parse(await readFile('src/content.json','utf8'))
const origin=new URL(process.env.VITE_APP_URL || 'http://localhost:5173').origin
const template=await readFile('dist/index.html','utf8')
const cardUrls=[]
const escape=value=>value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
for(const card of cards){
  const path='/card/'+card.id
  const meta={'og:title':card.title,'og:description':card.content,'og:type':'article','og:url':origin+path,'og:image':origin+'/share/'+card.id+'-1350.png'}
  const tags=Object.entries(meta).map(([key,value])=>'<meta property="'+key+'" content="'+escape(value)+'"/>').join('\n')
  cardUrls.push(path+'/')
  await mkdir('dist'+path,{recursive:true})
  await writeFile('dist'+path+'/index.html',template.replace('</head>',tags+'</head>').replace(/<title>.*?<\/title>/,'<title>'+escape(card.title)+' · Любопытно</title>'))
}
await mkdir('dist/admin',{recursive:true})
await writeFile('dist/admin/index.html',template.replace(/<title>.*?<\/title>/,'<title>Админ-панель · Любопытно</title>').replace('</head>','<meta name="robots" content="noindex"/></head>'))
await mkdir('dist/privacy',{recursive:true})
await writeFile('dist/privacy/index.html',template.replace(/<title>.*?<\/title>/,'<title>Политика конфиденциальности · Любопытно</title>'))
await mkdir('dist/terms',{recursive:true})
await writeFile('dist/terms/index.html',template.replace(/<title>.*?<\/title>/,'<title>Условия использования · Любопытно</title>'))
const assets=(await readdir('dist/assets')).map(file=>'/assets/'+file)
const urls=['/','/admin/','/privacy/','/terms/',...cardUrls,'/manifest.json','/icon.svg','/icon-180.png','/icon-192.png','/icon-512.png',...assets]
const version=createHash('sha256').update(JSON.stringify(urls)+template).digest('hex').slice(0,12)
await writeFile('dist/sw.js',`
const cacheName='curious-${version}';
self.addEventListener('install', event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(${JSON.stringify(urls)})).then(()=>self.skipWaiting()))
})
self.addEventListener('activate', event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('curious-')&&k!==cacheName).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))
})
self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET'||new URL(request.url).origin!==location.origin)return
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName)
    if(request.mode!=='navigate'){
      const hit=await cache.match(request,{ignoreVary:true})
      if(hit)return hit
    }
    try{
      const response=await fetch(request)
      if(response.ok)await cache.put(request,response.clone())
      return response
    }catch(error){
      const fallback=await cache.match(request,{ignoreVary:true})||(request.mode==='navigate'&&await cache.match('/'))
      if(fallback)return fallback
      throw error
    }
  })())
})
`)
