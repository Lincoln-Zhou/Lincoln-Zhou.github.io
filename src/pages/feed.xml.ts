import type {APIRoute} from 'astro'
import {published,pathOf,feedId,identityOf} from '../lib/blog'
import {asXML,escapeXML as esc} from '../lib/xml'

export const GET:APIRoute=async({site})=>{
  const posts=await published()
  const entries=posts.map(p=>{
    const link=new URL(pathOf(p),site).href
    const date=p.data.date.toISOString()
    const html=p.rendered?.html
    return `<entry>
    <title>${esc(p.data.title)}</title><id>${esc(identityOf(p,site!).slice(0,-1))}</id>
    <link rel="alternate" href="${esc(link)}"/>
    <published>${date}</published><updated>${date}</updated>
    <author><name>Lincoln Zhou</name></author><summary>${esc(p.data.description)}</summary>
    ${html?'<content type="html" xml:base="'+esc(link)+'">'+esc(html)+'</content>':''}
  </entry>`
  })
  return asXML(`<feed xmlns="http://www.w3.org/2005/Atom">
    <id>${feedId}</id><title>Lincoln Zhou</title>
    <link rel="self" href="${new URL('/feed.xml',site)}"/>
    <link rel="alternate" href="${site!.href}"/>
    <updated>${posts[0].data.date.toISOString()}</updated>
    ${entries.join('\n')}
  </feed>`,'application/atom+xml')
}
