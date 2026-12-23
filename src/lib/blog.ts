import {getCollection, type CollectionEntry} from 'astro:content'
export type Post=CollectionEntry<'posts'>
export const labels = {travel:'游记',tech:'技术'}
export const dateISO=(date:Date)=>date.toISOString().slice(0,10)
export const stamp=(date:Date)=>dateISO(date).replaceAll('-','.')
export const pathOf=(post:Post)=>'/'+encodeURIComponent(post.data.slug)+'/'

// Atom readers and Disqus use the original URLs as stable identifiers.
// Only posts published before the domain move have these identifiers.
export const feedId='https://lincoln-zhou.github.io/'
const originalSlugs=new Set([
  'About-This-Blog',
  'The-Basics-of-Building-a-Blog',
  'Customize-the-Blog',
  'Add-Advanced-Features-to-the-Blog',
  'Choosing-a-Mac-Laptop-in-2020',
  'Steam转区教程(2020年8月)',
  'Install-ROS-on-Ubuntu-20.04.3',
  'Batch-Download-Image-Data-From-Pinterest',
  'Download-Reddit-Saved-Posts',
])
export const identityOf=(post:Post,site:URL)=>
  new URL(pathOf(post),originalSlugs.has(post.data.slug)?feedId:site).href

export async function published(){
  const rows=(await getCollection('posts',({data})=>import.meta.env.DEV||!data.draft))
    .sort((a,b)=>b.data.date.getTime()-a.data.date.getTime() || a.id.localeCompare(b.id))
  const reserved=new Set(['tech','travel','about','privacy','404','index','cname','feed.xml','sitemap.xml','images','photographs'])
  for(const {data} of rows){
    const slug=data.slug.toLowerCase()
    if(reserved.has(slug))throw new Error('Duplicate or reserved post path: '+data.slug)
    if(data.cover&&!data.coverAlt) throw new Error('Please add coverAlt to '+slug)
    reserved.add(slug)
  }
  return rows
}
