import { defineConfig } from 'astro/config'
import mdx from '@astrojs/mdx'
import { satteri } from '@astrojs/markdown-satteri'
import { photographPlugin } from './scripts/markdown-photos.mjs'

export default defineConfig({
  site: 'https://lincoln-zhou.github.io',
  output: 'static',
  build: { format: 'directory' },
  integrations: [mdx()],
  devToolbar: { enabled: false },
  markdown: {
    shikiConfig: { theme: 'github-dark' },
    processor: satteri({ hastPlugins: [photographPlugin()] }),
  },
})
