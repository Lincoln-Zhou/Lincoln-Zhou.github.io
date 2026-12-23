export const escapeXML=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export const asXML=(body:string, type='application/xml')=>new Response('<?xml version="1.0" encoding="utf-8"?>\n'+body,{headers:{'Content-Type':type+'; charset=utf-8'}})
