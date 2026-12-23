import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,rm,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import sharp from 'sharp'
import {prepare,upload} from '../scripts/photos.mjs'
async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'album-test-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const dir=join(root,'source')
  await mkdir(dir)
  const create=async (name,width,height,orientation)=>sharp({create:{width,height,channels:3,background:'#85b4c5'}})
    .withMetadata({orientation}).jpeg().toFile(join(dir,name+'.jpg'))
  await create('pan',3200,1000,1)
  await create('tall',1200,800,6)
  await create('square',360,360,1)
  await writeFile(join(dir,'private.NEF'),'ignored')
  const data=await prepare(root,'test',dir)
  const manifest=async()=>JSON.parse(await readFile(join(root,'src/content/albums/test.json'),'utf8'))
  return {root,dir,data,manifest}
}
test('preserves crop, respects EXIF orientation, never upscales, strips metadata and ignores RAW',async t=>{
  const {root,dir,data}=await fixture(t)
  const {square,tall,pan}=data.photos
  assert.equal(Object.keys(data.photos).length,3)
  assert.deepEqual(pan.variants.map(x=>x.width),[480,1280,1920,2880])
  assert.equal(pan.variants.at(-1).height,900)
  assert.equal(tall.variants.at(-1).width,800)
  assert.equal(tall.variants.at(-1).height,1200)
  assert.deepEqual(square.variants.map(x=>x.width),[360])
  for(const photo of Object.values(data.photos))for(const v of photo.variants){
    // Don't let libvips cache a Windows file handle across the second prepare().
    const m=await sharp(await readFile(join(root,'public/photographs/test',v.file))).metadata()
    assert.equal(m.exif,undefined)
    assert.equal(m.format,'webp')
  }
  assert.deepEqual((await prepare(root,'test',dir)).photos,data.photos)
  assert.equal((await upload(root,'test',{dry:true})).count,7)
  await assert.rejects(prepare(root,'../wrong',dir),/slug/)
  await assert.rejects(upload(root,'test',{env:{}}),/Missing R2_ACCOUNT_ID/)
})
test('only changes public URL after every upload and public check succeeds',async t=>{
  const {root,manifest}=await fixture(t)
  const env={R2_ACCOUNT_ID:'a'.repeat(32),R2_BUCKET:'test',R2_ACCESS_KEY_ID:'local',R2_SECRET_ACCESS_KEY:'local',R2_PUBLIC_URL:'https://img.example.org'}
  let count=0
  const send=async input=>{
    assert.equal(input.IfNoneMatch,'*')
    assert(input.Key.startsWith('photographs/test/'))
    assert.equal(input.ContentType,'image/webp')
    count++
  }
  await assert.rejects(upload(root,'test',{env,send,probe:async()=>{throw Error('not public')}}),/not public/)
  assert.equal((await manifest()).base,'/photographs/test')
  const probe=async url=>assert(url.startsWith('https://img.example.org/photographs/test/'))
  await upload(root,'test',{env,send,probe})
  assert.equal(count,8)
  assert.equal((await manifest()).base,'https://img.example.org/photographs/test')
  await upload(root,'test',{env,send:async()=>{throw {$metadata:{httpStatusCode:412}}},probe})
})
test('damaged images fail verification before any network operation',async t=>{
  const {root,data}=await fixture(t)
  await writeFile(join(root,'public/photographs/test',data.photos.pan.variants[0].file),'bad')
  await assert.rejects(upload(root,'test',{dry:true}),/changed/)
})
