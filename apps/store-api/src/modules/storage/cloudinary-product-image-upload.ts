import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common'
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  productImageUploadPlanSchema,
  productImageUploadReceiptSchema,
  type ProductImageUploadReceipt,
} from '@repo/types/product-image-upload'
import { ProductImageUpload } from './product-image-upload'

function settings() {
  return {
    cloud: process.env.STORE_CLOUDINARY_CLOUD_NAME,
    key: process.env.STORE_CLOUDINARY_API_KEY,
    secret: process.env.STORE_CLOUDINARY_API_SECRET,
    preset: process.env.STORE_CLOUDINARY_UPLOAD_PRESET,
  }
}

export function cloudinarySettingsAreEmpty() {
  return !Object.values(settings()).some(Boolean)
}

function configuration() {
  const { cloud, key, secret, preset } = settings()
  if (
    !cloud ||
    !/^[a-zA-Z0-9_-]+$/.test(cloud) ||
    !key ||
    !/^\d+$/.test(key) ||
    !secret ||
    /\s/.test(secret) ||
    !preset ||
    !/^[a-zA-Z0-9_-]+$/.test(preset)
  ) {
    throw new ServiceUnavailableException({
      error: 'IMAGE_UPLOAD_NOT_CONFIGURED',
    })
  }
  return { cloud, key, secret, preset }
}

@Injectable()
export class CloudinaryProductImageUpload implements ProductImageUpload {
  async prepare() {
    const { cloud, key, secret, preset } = configuration()
    const publicId = 'products/' + randomUUID()
    const timestamp = Math.floor(Date.now() / 1000).toString()
    // Cloudinary signs the sorted upload parameters, excluding the API key and file.
    const signature = createHash('sha256')
      .update(
        `overwrite=false&public_id=${publicId}&timestamp=${timestamp}&upload_preset=${preset}`,
      )
      .update(secret)
      .digest('hex')
    return productImageUploadPlanSchema.parse({
      uploadUrl: `https://api.cloudinary.com/v1_1/${cloud}/image/upload`,
      fields: {
        api_key: key,
        upload_preset: preset,
        public_id: publicId,
        overwrite: 'false',
        timestamp,
        signature,
      },
    })
  }

  async verify(receipt: ProductImageUploadReceipt) {
    const { cloud, secret } = configuration()
    const parsed = productImageUploadReceiptSchema.safeParse(receipt)
    if (!parsed.success)
      throw new BadRequestException({ error: 'INVALID_IMAGE_RECEIPT' })
    const { public_id, version, signature } = parsed.data
    // Cloudinary supports both default SHA-1 and SHA-256 response signatures.
    const expected = createHash(signature.length === 40 ? 'sha1' : 'sha256')
      .update(`public_id=${public_id}&version=${version}`)
      .update(secret)
      .digest()
    if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
      throw new BadRequestException({ error: 'INVALID_IMAGE_RECEIPT' })
    }
    return `https://res.cloudinary.com/${cloud}/image/upload/v${version}/${public_id}`
  }
}
