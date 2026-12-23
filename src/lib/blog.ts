import {getCollection, type CollectionEntry} from 'astro:content'
export type Post=CollectionEntry<'posts'>
export const labels = {travel:'游记',tech:'技术'}
export const dateISO=(date:Date)=>date.toISOString().slice(0,10)
export const stamp=(date:Date)=>dateISO(date).replaceAll('-','.')
export const pathOf=(post:Post)=>'/'+encodeURIComponent(post.data.slug)+'/'
export async function published(){
  const rows=(await getCollection('posts',({data})=>import.meta.env.DEV||!data.draft))
    .sort((a,b)=>b.data.date.getTime()-a.data.date.getTime() || a.id.localeCompare(b.id))
  const reserved=new Set(['tech','travel','about','privacy','404','index','feed.xml','sitemap.xml','images','photographs'])
  for(const {data} of rows){
    const slug=data.slug.toLowerCase()
    if(reserved.has(slug))throw new Error('Duplicate or reserved post path: '+data.slug)
    if(data.cover&&!data.coverAlt) throw new Error('Please add coverAlt to '+slug)
    reserved.add(slug)
  }
  return rows
}
