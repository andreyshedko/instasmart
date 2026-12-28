import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
const cards=JSON.parse(await readFile('src/content.json','utf8'))
const origin=new URL(process.env.VITE_APP_URL || 'https://umlenta.app').origin
const template=await readFile('dist/index.html','utf8')
const cardUrls=[]
const escape=value=>value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
const cleanTemplate=template
  .replace(/<meta\s+(?:property|name)="(?:og:[^"]+|twitter:[^"]+|description)"[^>]*>\s*/g,'')
for(const card of cards){
  const path='/card/'+card.id
  const meta={'og:title':card.title,'og:description':card.content,'og:type':'article','og:url':origin+path,'og:image':origin+'/share/'+card.id+'-1350.png'}
  const tags=Object.entries(meta).map(([key,value])=>'<meta property="'+key+'" content="'+escape(value)+'"/>').join('\n')
  cardUrls.push(path+'/')
  await mkdir('dist'+path,{recursive:true})
  await writeFile('dist'+path+'/index.html',cleanTemplate.replace('</head>',tags+'</head>').replace(/<title>.*?<\/title>/,'<title>'+escape(card.title)+' · УмЛента</title>'))
}
await mkdir('dist/admin',{recursive:true})
await writeFile('dist/admin/index.html',template.replace(/<title>.*?<\/title>/,'<title>Админ-панель · УмЛента</title>').replace('</head>','<meta name="robots" content="noindex"/></head>'))
await mkdir('dist/privacy',{recursive:true})
await writeFile('dist/privacy/index.html',template.replace(/<title>.*?<\/title>/,'<title>Политика конфиденциальности · УмЛента</title>'))
await mkdir('dist/terms',{recursive:true})
await writeFile('dist/terms/index.html',template.replace(/<title>.*?<\/title>/,'<title>Условия использования · УмЛента</title>'))
await mkdir('dist/account-deletion',{recursive:true})
await writeFile('dist/account-deletion/index.html',template.replace(/<title>.*?<\/title>/,'<title>Удаление аккаунта и данных · УмЛента</title>'))
await mkdir('dist/reset-password',{recursive:true})
await writeFile('dist/reset-password/index.html',template.replace(/<title>.*?<\/title>/,'<title>Смена пароля · УмЛента</title>').replace('</head>','<meta name="robots" content="noindex"/></head>'))
const assets=(await readdir('dist/assets')).map(file=>'/assets/'+file)
const urls=['/','/admin/','/privacy/','/terms/','/account-deletion/','/reset-password/',...cardUrls,'/robots.txt','/brand/favicon-white.ico','/brand/favicon-white-16.png','/brand/favicon-white-32.png','/logo.svg','/logo-white.svg','/brand/icon-white-180.png','/brand/icon-white-192.png','/brand/icon-white-512.png','/manifest.json','/splash-1170x2532.png','/splash-1290x2796.png','/splash-1536x2048.png',...assets]
const fileHashes=[]
for(const url of urls){
  const relative=url==='/'?'index.html':(url.endsWith('/')?url.slice(1)+'index.html':url.slice(1))
  try{ fileHashes.push(createHash('sha256').update(await readFile('dist/'+relative)).digest('hex')) }catch{ /* dynamic route */ }
}
const version=createHash('sha256').update(JSON.stringify(urls)+template+fileHashes.join('')+'sw-no-api-cache-v1').digest('hex').slice(0,12)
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
  const url=new URL(request.url)
  if(request.method!=='GET')return
  // API-запросы всегда идут в сеть: их нельзя кэшировать (иначе админка и
  // каталог видят устаревшие данные после модерации).
  if(url.pathname.startsWith('/api/'))return
  if(url.origin!==location.origin){
    if(request.destination==='image'&&url.protocol==='https:'){
      event.respondWith((async()=>{
        const cache=await caches.open(cacheName)
        const hit=await cache.match(request,{ignoreVary:true})
        if(hit)return hit
        try{
          const response=await fetch(request)
          if(response&&(response.ok||response.type==='opaque'))await cache.put(request,response.clone())
          return response
        }catch(error){
          const fallback=await cache.match(request,{ignoreVary:true})
          if(fallback)return fallback
          throw error
        }
      })())
    }
    return
  }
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
self.addEventListener('push', event => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch {}
  const title = data.title || 'УмЛента'
  const body = data.body || 'Новая идея уже ждёт в ленте'
  const icon = data.icon || '/brand/icon-white-192.png'
  const badge = data.badge || '/brand/icon-white-192.png'
  event.waitUntil(self.registration.showNotification(title, { body, icon, badge, tag: 'curious-reminder', data: { url: data.url || '/' } }))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  const target = (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async list => {
    for (const client of list) {
      if (new URL(client.url).origin === location.origin) {
        await client.focus()
        if ('navigate' in client && target !== '/') client.navigate(target)
        return
      }
    }
    return clients.openWindow(target)
  }))
})
`)
const appleTeamId=String(process.env.APPLE_TEAM_ID||'').trim()
const androidFingerprints=String(process.env.ANDROID_CERT_SHA256||'').split(',').map(v=>v.trim().toUpperCase()).filter(Boolean)
if(appleTeamId||androidFingerprints.length){
  await mkdir('dist/.well-known',{recursive:true})
  if(appleTeamId){
    const bundleId=String(process.env.APPLE_BUNDLE_ID||'ru.umlenta.app').trim()
    await writeFile('dist/.well-known/apple-app-site-association',JSON.stringify({applinks:{details:[{appIDs:[appleTeamId+'.'+bundleId],components:[{'/':'/card/*',comment:'Карточки УмЛенты'},{'/':'/',comment:'Лента УмЛенты'}]}]}},null,2))
  }
  if(androidFingerprints.length){
    const packageName=String(process.env.ANDROID_PACKAGE_NAME||'ru.umlenta.app').trim()
    await writeFile('dist/.well-known/assetlinks.json',JSON.stringify([{relation:['delegate_permission/common.handle_all_urls'],target:{namespace:'android_app',package_name:packageName,sha256_cert_fingerprints:androidFingerprints}}],null,2))
  }
}
