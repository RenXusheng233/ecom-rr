import { z } from 'zod'

export const ALL_CATEGORIES_SLUG = 'all'

export const CategoryFormSchema = z.object({
  name: z.string('Name is required!').trim().min(1, 'Name is required!'),
  slug: z
    .string('Slug is required!')
    .trim()
    .min(1, 'Slug is required!')
    .refine(
      (slug) => slug.toLowerCase() !== ALL_CATEGORIES_SLUG,
      'This slug is reserved for the All products filter.',
    ),
})

export const CATEGORY_PRESETS = [
  'T-shirts',
  'Shoes',
  'Accessories',
  'Bags',
  'Dresses',
  'Jackets',
  'Gloves',
] as const

const nonSlugCharacters = new RegExp('[^\\p{L}\\p{N}]+', 'gu')

export const createCategorySlug = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(nonSlugCharacters, '-')
    .replace(/^-+|-+$/g, '')
