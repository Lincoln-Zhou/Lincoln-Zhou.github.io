import type { APIRoute } from 'astro'
import {published,pathOf} from '../lib/blog'
import {asXML,escapeXML} from '../lib/xml'
export const GET:APIRoute=async({site})=>{
  const pages=['/','/travel/','/tech/','/about/','/privacy.html',...(await published()).map(pathOf)]
  return asXML('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+pages.map(path=>'<url><loc>'+escapeXML(new URL(path,site).href)+'</loc></url>').join('\n')+'\n</urlset>')
}
