import { defineConfig } from 'astro/config'
import mdx from '@astrojs/mdx'
import { satteri } from '@astrojs/markdown-satteri'
import { photographPlugin } from './scripts/markdown-photos.mjs'
import { siteOrigin } from './scripts/site.mjs'

export default defineConfig({
  site: siteOrigin,
  output: 'static',
  build: { format: 'directory' },
  integrations: [mdx()],
  devToolbar: { enabled: false },
  markdown: {
    shikiConfig: { theme: 'github-dark' },
    processor: satteri({ hastPlugins: [photographPlugin()] }),
  },
})
