import { BadRequestException } from '@nestjs/common'
import { ProductFormSchema } from '@repo/types/product-form'

// Both catalog previews use next/image with these remote hosts.
const imageHosts = new Set([
  'res.cloudinary.com',
  'images.pexels.com',
  'img.clerk.com',
])

function isSupportedProductImage(source: string) {
  if (source !== source.trim()) return false
  if (source.startsWith('/')) {
    return !source.startsWith('//') && !source.includes('\\')
  }

  const url = URL.parse(source)
  return (
    url?.protocol === 'https:' &&
    imageHosts.has(url.hostname) &&
    !url.username &&
    !url.password
  )
}

const StoreProductFormSchema = ProductFormSchema.refine(
  ({ images }) => Object.values(images).every(isSupportedProductImage),
  {
    message: 'Use a local path or a supported HTTPS image URL.',
    path: ['images'],
  },
)

export function parseStoreProduct(input: unknown) {
  const parsed = StoreProductFormSchema.safeParse(input)
  if (!parsed.success) {
    throw new BadRequestException({
      error: 'Invalid product',
      issues: parsed.error.issues,
    })
  }
  return parsed.data
}
