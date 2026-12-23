import { readFileSync } from 'node:fs'

// GitHub Pages, Astro and the local editor share the same public hostname.
export const siteHost = readFileSync(new URL('../public/CNAME', import.meta.url), 'utf8').trim()
export const siteOrigin = 'https://' + siteHost
