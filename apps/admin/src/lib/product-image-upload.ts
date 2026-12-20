import {
  productImageUploadPlanSchema,
  readProductImageUploadReceipt,
  type ProductImageUploadReceipt,
} from '@repo/types/product-image-upload'
import { AdminRequestError, type adminRequest } from './admin-catalog-api'

export async function uploadProductImage(
  file: File,
  request: typeof adminRequest,
): Promise<ProductImageUploadReceipt> {
  let prepared: Response
  try {
    prepared = await request('/admin/product-images/prepare', {
      method: 'POST',
      body: {},
    })
  } catch (error) {
    if (error instanceof AdminRequestError && error.status === 503) {
      throw new Error(
        'Image uploads are not configured. Check Store API settings.',
      )
    }
    throw error
  }
  const plan = productImageUploadPlanSchema.safeParse(await prepared.json())
  if (!plan.success)
    throw new Error('Invalid upload instructions from Store API.')
  const body = new FormData()
  for (const [name, value] of Object.entries(plan.data.fields)) {
    body.append(name, value)
  }
  body.append('file', file)
  const response = await fetch(plan.data.uploadUrl, {
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    body,
  })
  if (!response.ok) {
    throw new Error(
      'Cloudinary rejected the upload. Check the file and upload preset.',
    )
  }
  try {
    return readProductImageUploadReceipt(plan.data, await response.json())
  } catch {
    throw new Error('Invalid image upload receipt. Please retry.')
  }
}
