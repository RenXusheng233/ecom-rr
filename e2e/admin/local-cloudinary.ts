import { createHash } from 'node:crypto'
import { expect, type BrowserContext } from '@playwright/test'

function sign(parameters: string) {
  return createHash('sha256')
    .update(parameters)
    .update(process.env.E2E_CLOUDINARY_SECRET!)
    .digest('hex')
}

export async function simulateUploadRetry(context: BrowserContext) {
  let attempts = 0
  await context.route(
    (url) => url.hostname !== '127.0.0.1',
    async (route) => {
      const request = route.request()
      if (
        request.url() !== 'https://api.cloudinary.com/v1_1/e2e/image/upload' ||
        request.method() !== 'POST'
      )
        return route.abort()

      const headers = {
        'Access-Control-Allow-Origin': process.env.STORE_ADMIN_ORIGIN!,
      }
      if (++attempts === 1)
        return route.fulfill({ status: 400, headers, json: {} })

      const body = request.postDataBuffer()
      if (!body) throw new Error('Missing image upload body')
      const fields = await new Response(new Uint8Array(body), {
        headers: { 'Content-Type': request.headers()['content-type']! },
      }).formData()
      const publicId = fields.get('public_id')
      const timestamp = fields.get('timestamp')
      expect(fields.get('file')).toBeInstanceOf(File)
      expect(fields.get('overwrite')).toBe('false')
      expect(fields.get('upload_preset')).toBe('e2e_products')
      expect(fields.get('signature')).toBe(
        sign(
          `overwrite=false&public_id=${publicId}&timestamp=${timestamp}&upload_preset=e2e_products`,
        ),
      )

      await route.fulfill({
        headers,
        json: {
          resource_type: 'image',
          type: 'upload',
          public_id: publicId,
          version: 1,
          signature: sign(`public_id=${publicId}&version=1`),
        },
      })
    },
  )
}
