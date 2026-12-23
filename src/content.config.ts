import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { z } from 'astro/zod'

const posts = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/posts' }),
  schema: z.object({
    title: z.string().min(1),
    slug: z.string().regex(/^[\p{L}\p{N}][\p{L}\p{N}._()-]*$/u),
    date: z.coerce.date(),
    section: z.enum(['travel','tech']),
    topic: z.string().min(1),
    description: z.string().min(1),
    lang: z.enum(['zh-CN','en']).default('zh-CN'),
    headline: z.string().optional(),
    subtitle: z.string().optional(),
    cover: z.string().optional(),
    coverAlt: z.string().optional(),
    featured: z.boolean().default(false),
    draft: z.boolean().default(false),
  })
})
export const collections = { posts }
