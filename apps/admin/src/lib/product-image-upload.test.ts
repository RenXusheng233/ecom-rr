import assert from 'node:assert/strict'
import test from 'node:test'
import { ProductWriteSchema } from '@repo/types/product-form'
import { adminRequest, adminStoreApiUrl } from './admin-catalog-api'
import { uploadProductImage } from './product-image-upload'

const file = new File(['fixture'], 'shirt.png', { type: 'image/png' })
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
const uploadResult = {
  ...receipt,
  resource_type: 'image',
  type: 'upload',
  secure_url: 'https://example.org/untrusted.png',
}

test('prepares with Admin credentials and sends only the signed form and file to Cloudinary', async (t) => {
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(url)
    assert.equal(init.method, 'POST')
    if (calls.length === 1) {
      assert.equal(init.credentials, 'include')
      assert.equal(init.body, '{}')
      return Response.json(plan)
    }
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    assert.equal(new Headers(init.headers).has('Authorization'), false)
    assert.ok(init.body instanceof FormData)
    const image = init.body.get('file')
    assert.ok(image instanceof File)
    assert.equal(await image.text(), 'fixture')
    assert.deepEqual(Object.fromEntries(init.body), {
      ...plan.fields,
      file: image,
    })
    return Response.json(uploadResult)
  })
  assert.deepEqual(await uploadProductImage(file, adminRequest), receipt)
  assert.deepEqual(calls, [
    adminStoreApiUrl + '/admin/product-images/prepare',
    plan.uploadUrl,
  ])
})

test('never sends a file without authorization or to an unexpected host', async (t) => {
  let calls = 0
  let response = Response.json({}, { status: 401 })
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    return response
  })
  await assert.rejects(uploadProductImage(file, adminRequest), { status: 401 })
  response = Response.json({}, { status: 503 })
  await assert.rejects(uploadProductImage(file, adminRequest), /configured/i)
  response = Response.json({ ...plan, uploadUrl: 'https://example.org/upload' })
  await assert.rejects(uploadProductImage(file, adminRequest))
  assert.equal(calls, 3)
})

test('failed uploads and mismatched receipts never produce a product image', async (t) => {
  const prepare = async () => Response.json(plan)
  let response = Response.json(uploadResult, { status: 400 })
  t.mock.method(globalThis, 'fetch', async () => response)
  await assert.rejects(uploadProductImage(file, prepare), /cloudinary/i)
  response = Response.json({
    ...uploadResult,
    public_id: 'products/51118768-694e-4ef8-9cda-8fd5fa66cb73',
  })
  await assert.rejects(uploadProductImage(file, prepare), /receipt/i)
  response = Response.json({ secure_url: uploadResult.secure_url })
  await assert.rejects(uploadProductImage(file, prepare), /receipt/i)
})

test('product form requires an image per selected color and can mix receipts and unchanged URLs', () => {
  const product = {
    name: 'Shirt',
    shortDescription: 'Cotton shirt',
    description: 'Cotton shirt',
    price: 20,
    sizes: ['s'],
    colors: ['blue', 'gray'],
    categorySlug: 'clothing',
    images: {
      blue: receipt,
      gray: 'https://res.cloudinary.com/demo/image/upload/old.jpg',
    },
  }
  assert.deepEqual(ProductWriteSchema.parse(product), product)
  assert.equal(
    ProductWriteSchema.safeParse({ ...product, images: { blue: receipt } })
      .success,
    false,
  )
})
