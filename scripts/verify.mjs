import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {existsSync,readFileSync,copyFileSync,readdirSync,statSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'

const dist='dist'
const site='https://lincoln-zhou.github.io'
const read=name=>readFileSync(join(dist,name),'utf8')
const legacy=JSON.parse(readFileSync('tests/legacy.json','utf8'))
copyFileSync(join(dist,'privacy/index.html'),join(dist,'privacy.html'))
const feed=read('feed.xml')
const map=read('sitemap.xml')
const tech=read('tech/index.html')
for (const item of legacy){
  const html=read(item.path+'/index.html')
  const body=html.split('id="frames"')[1]?.split('<footer')[0]
  assert(html.includes('>'+item.title+'</h1>'),'Changed legacy title '+item.path)
  if(item.codeSHA256){
    const code=[...html.matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/g)].map(([,block])=>block
      .replace(/<[^>]*>/g,'').replaceAll('&lt;','<').replaceAll('&gt;','>')
      .replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&amp;','&').replace(/^[ \t]+$/gm,'').trim())
    const hash=createHash('sha256').update(code.join('\0')).digest('hex')
    assert.equal(hash,item.codeSHA256,'Changed legacy code '+item.path)
  }
  assert(body,'Missing article '+item.path)
  assert.equal(body.match(/<pre\b/g)?.length??0,item.blocks,'Changed code block count: '+item.path)
  assert.equal(body.match(/<img\b/g)?.length??0,item.images,'Changed image count: '+item.path)
  for (const anchor of item.anchors)assert(body.includes('id="'+anchor+'"'),'Lost heading '+item.path+'#'+anchor)
  assert(feed.includes('<id>'+item.id+'</id>'),'Lost Atom ID '+item.id)
  assert(html.includes('datetime="'+item.date+'"'),'Lost date '+item.date)
  assert(map.includes('<loc>'+item.id+'/</loc>'),'Lost sitemap URL '+item.id)
  assert(tech.includes('href="/'+encodeURIComponent(item.path)+'/"'),'Unlisted article '+item.path)
}
const referenced=new Set()
function check(ref,source){
  if(!ref||ref.startsWith('#')||ref.startsWith('data:'))return
  const u=new URL(ref,new URL('/'+source,site))
  if(u.origin!==site)return
  let resolved=join(dist,decodeURIComponent(u.pathname))
  if(existsSync(resolved)&&statSync(resolved).isDirectory())resolved=join(resolved,'index.html')
  referenced.add(resolved)
  assert(existsSync(resolved),'Missing '+ref+' referenced from '+source)
}
for(const route of ['/.nojekyll','/404.html','/about/','/travel/','/tech/','/privacy.html','/feed.xml','/sitemap.xml'])check(route,'index.html')
const pages=readdirSync(dist,{recursive:true}).filter(f=>f.endsWith('.html'))
for(const page of pages){
  const html=read(page)
  assert(!html.includes('<dialog'),'Unexpected modal '+page)
  assert.equal(html.match(/<h1\b/g)?.length,1,'Missing or duplicate title: '+page)
  for(const m of html.matchAll(/\s(?:src|href)="([^"]+)"/g))check(m[1],page)
  for(const m of html.matchAll(/\ssrcset="([^"]+)"/g))for(const part of m[1].split(','))check(part.trim().split(' ')[0],page)
}
for(const f of readdirSync(join(dist,'_astro')).filter(f=>f.endsWith('.css'))){
  for(const match of read('_astro/'+f).matchAll(/url\(["']?([^"')]+)/g))check(match[1],'_astro/'+f)
}
// Remove unused derivatives from the build only. Draft-only and R2 photos stay off Pages.
const photos=join(dist,'photographs')
if(existsSync(photos)){
  for(const file of readdirSync(photos,{recursive:true})){
    if(/-\d+-[a-f0-9]{16}\.webp$/.test(file)&&!referenced.has(join(photos,file)))unlinkSync(join(photos,file))
  }
}
console.log('Verified '+pages.length+' HTML pages, '+legacy.length+' legacy article URLs, headings, dates, code blocks, images, Atom IDs and local links.')
