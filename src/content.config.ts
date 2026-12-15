import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const artifactSchema = z.object({
  type: z.enum(['web-local', 'exe', 'apk', 'bat', 'docs-only']),
  status: z.enum(['ready', 'trying', 'planned', 'unsupported', 'failed']),
  href: z.string().optional().default(''),
});

const sourceSchema = z
  .object({
    note: z.string().optional().default(''),
    url: z.string().optional().default(''),
  })
  .optional();

const tools = defineCollection({
  loader: glob({ base: './src/content/tools', pattern: '**/*.{md,mdx}' }),
  schema: z.object({
    vault: z.literal('tools'),
    id: z.string(),
    slug: z.string(),
    name_zh: z.string(),
    name_en: z.string().optional().default(''),
    summary_zh: z.string(),
    kind: z.enum(['tool', 'script', 'idea']),
    tags: z.array(z.string()).min(1),
    tag_source: z.enum(['manual', 'auto', 'mixed']).default('manual'),
    artifacts: z.array(artifactSchema).default([]),
    privacy: z.string().optional().default(''),
    source: sourceSchema,
    related: z.array(z.string()).default([]),
    updated: z.coerce.date(),
  }),
});

const materials = defineCollection({
  loader: glob({ base: './src/content/materials', pattern: '**/*.{md,mdx}' }),
  schema: z.object({
    vault: z.literal('materials'),
    id: z.string(),
    slug: z.string(),
    name_zh: z.string(),
    name_en: z.string().optional().default(''),
    summary_zh: z.string(),
    kind: z.enum(['skill', 'prompt', 'project', 'tip', 'reference']),
    tags: z.array(z.string()).min(1),
    tag_source: z.enum(['manual', 'auto', 'mixed']).default('manual'),
    body_path: z.string().optional().default(''),
    source: sourceSchema,
    related: z.array(z.string()).default([]),
    updated: z.coerce.date(),
  }),
});

const demands = defineCollection({
  loader: glob({ base: './src/content/demands', pattern: '**/*.{md,mdx}' }),
  schema: z.object({
    vault: z.literal('demands'),
    id: z.string(),
    slug: z.string(),
    title_zh: z.string(),
    summary_zh: z.string(),
    kind: z.enum(['feature', 'customize', 'improvement', 'other']),
    tags: z.array(z.string()).min(1),
    tag_source: z.enum(['manual', 'auto', 'mixed']).default('auto'),
    origin: z.enum(['agent', 'crawler']),
    origin_ref: z.string().optional().default(''),
    status: z.enum(['open', 'accepted', 'done', 'deferred']).default('open'),
    heat: z.number().int().nonnegative().default(0),
    links_to: z.array(z.string()).default([]),
    updated: z.coerce.date(),
  }),
});

export const collections = { tools, materials, demands };
