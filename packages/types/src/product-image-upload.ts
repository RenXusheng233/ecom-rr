import { z } from 'zod'

const productPublicId = z
  .string()
  .regex(
    /^products\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  )
const signature = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i)

export const productImageUploadPlanSchema = z.strictObject({
  uploadUrl: z
    .string()
    .regex(
      /^https:\/\/api\.cloudinary\.com\/v1_1\/[a-zA-Z0-9_-]+\/image\/upload$/,
    ),
  fields: z.strictObject({
    api_key: z.string().min(1),
    upload_preset: z.string().min(1),
    public_id: productPublicId,
    overwrite: z.literal('false'),
    timestamp: z.string().regex(/^[1-9]\d{9}$/),
    signature,
  }),
})

// Parsing a receipt checks its shape. Store API must verify its signature before use.
export const productImageUploadReceiptSchema = z.strictObject({
  public_id: productPublicId,
  version: z.number().int().safe().positive(),
  signature,
})

export type ProductImageUploadPlan = z.infer<
  typeof productImageUploadPlanSchema
>
export type ProductImageUploadReceipt = z.infer<
  typeof productImageUploadReceiptSchema
>

const cloudinaryImageResult = z.object({
  ...productImageUploadReceiptSchema.shape,
  resource_type: z.literal('image'),
  type: z.literal('upload'),
})

export function readProductImageUploadReceipt(
  plan: ProductImageUploadPlan,
  result: unknown,
): ProductImageUploadReceipt {
  const { public_id, version, signature } = cloudinaryImageResult.parse(result)
  if (public_id !== plan.fields.public_id) {
    throw new Error('The upload response belongs to another product image.')
  }
  return { public_id, version, signature }
}
