import assert from 'node:assert/strict'
import test from 'node:test'
import {
  productImageUploadPlanSchema,
  productImageUploadReceiptSchema,
  readProductImageUploadReceipt,
} from '@repo/types/product-image-upload'

const plan = {
  uploadUrl: 'https://api.cloudinary.com/v1_1/demo/image/upload',
  fields: {
    api_key: '12345',
    upload_preset: 'signed_products',
    public_id: 'products/83644902-8104-45db-a782-9dcc19dc94d3',
    overwrite: 'false',
    timestamp: '1764950400',
    signature: 'a'.repeat(64),
  },
}
const receipt = {
  public_id: plan.fields.public_id,
  version: 1764950401,
  signature: 'b'.repeat(40),
}
const result = {
  ...receipt,
  resource_type: 'image',
  type: 'upload',
  secure_url: 'https://example.org/untrusted.webp',
  width: 640,
}

test('the upload plan permits only signed image form fields and the Cloudinary image endpoint', () => {
  assert.deepEqual(productImageUploadPlanSchema.parse(plan), plan)
  for (const uploadUrl of [
    'https://api.cloudinary.com.example.org/v1_1/demo/image/upload',
    'http://api.cloudinary.com/v1_1/demo/image/upload',
    'https://api.cloudinary.com/v1_1/demo/raw/upload',
  ]) {
    assert.equal(
      productImageUploadPlanSchema.safeParse({ ...plan, uploadUrl }).success,
      false,
    )
  }
  for (const change of [
    { api_secret: 'unexpected' },
    { overwrite: 'true' },
    { signature: undefined },
    { timestamp: 'invalid' },
    { upload_preset: '' },
    { public_id: '../private' },
  ]) {
    const fields = { ...plan.fields, ...change }
    assert.equal(
      productImageUploadPlanSchema.safeParse({ ...plan, fields }).success,
      false,
    )
  }
})

test('only the receipt fields are forwarded from a matching image upload', () => {
  const parsed = productImageUploadPlanSchema.parse(plan)
  assert.deepEqual(readProductImageUploadReceipt(parsed, result), receipt)
  assert.deepEqual(productImageUploadReceiptSchema.parse(receipt), receipt)
})

test('a response for another file or delivery type cannot complete this upload', () => {
  const parsed = productImageUploadPlanSchema.parse(plan)
  for (const change of [
    { public_id: 'products/51118768-694e-4ef8-9cda-8fd5fa66cb73' },
    { resource_type: 'video' },
    { type: 'private' },
    { signature: undefined },
  ]) {
    assert.throws(() =>
      readProductImageUploadReceipt(parsed, { ...result, ...change }),
    )
  }
})

test('a submitted receipt rejects extra URLs, malformed identifiers, versions and signatures', () => {
  for (const change of [
    { secure_url: result.secure_url },
    { public_id: 'other/83644902-8104-45db-a782-9dcc19dc94d3' },
    { public_id: 'products/../private' },
    { version: 0 },
    { version: 1.2 },
    { version: Number.MAX_SAFE_INTEGER + 1 },
    { signature: 'x'.repeat(40) },
    { signature: 'abc' },
  ]) {
    assert.equal(
      productImageUploadReceiptSchema.safeParse({ ...receipt, ...change })
        .success,
      false,
    )
  }
})
