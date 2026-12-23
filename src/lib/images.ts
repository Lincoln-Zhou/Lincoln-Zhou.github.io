type Variant={file:string,width:number,height:number}
type Album={base:string,photos:Record<string,{variants:Variant[]}>}
const albums=import.meta.glob<Album>('../content/albums/*.json',{eager:true,import:'default'})

export function photo(id:string){
  const [name,key,...rest]=id.split('/')
  const album=albums['../content/albums/'+name+'.json']
  const variants=album?.photos[key]?.variants
  if (!variants?.length||rest.length)throw new Error('Missing photograph '+id)
  const url=(item:Variant)=>album.base+'/'+encodeURIComponent(item.file)
  const full=variants.at(-1)!
  return {
    full:url(full),width:full.width,height:full.height,
    src:url(variants.find(v=>Math.max(v.width,v.height)>=1050)??full),
    srcset:variants.map(item=>url(item)+' '+item.width+'w').join(', ')
  }
}
