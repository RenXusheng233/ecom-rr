import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { Test } from '@nestjs/testing'
import { ProductImageStorage } from '../src/modules/storage/product-image-storage'
import { StorageModule } from '../src/modules/storage/storage.module'

async function setup(t: TestContext) {
  const base = await mkdtemp(join(tmpdir(), 'store-api-images-'))
  const root = join(base, 'uploads')
  const previous = process.env.STORE_UPLOAD_DIR
  process.env.STORE_UPLOAD_DIR = root
  t.after(async () => {
    if (previous === undefined) delete process.env.STORE_UPLOAD_DIR
    else process.env.STORE_UPLOAD_DIR = previous
    await rm(base, { recursive: true })
  })
  async function connect() {
    const module = await Test.createTestingModule({
      imports: [StorageModule],
    }).compile()
    t.after(() => module.close())
    return module.get(ProductImageStorage)
  }
  return { base, root, storage: await connect(), connect }
}

test('concurrent writes persist separate images across Store API instances', async (t) => {
  const { root, storage, connect } = await setup(t)
  const first = Buffer.from([0, 255, 128])
  const second = Buffer.from([7, 8, 9])
  const [a, b] = await Promise.all([storage.save(first), storage.save(second)])
  assert.match(a, /^products\/[0-9a-f-]{36}\.webp$/)
  assert.notEqual(a, b)
  assert.deepEqual(await readFile(join(root, a)), first)
  const reopened = await connect()
  assert.deepEqual(await reopened.read(a), first)
  assert.deepEqual(await reopened.read(b), second)
  await reopened.delete(a)
  await reopened.delete(a)
  assert.equal(await storage.read(a), null)
  assert.deepEqual(await storage.read(b), second)
})

test('missing images and rejected empty writes leave the filesystem untouched', async (t) => {
  const { base, storage } = await setup(t)
  const key = `products/${randomUUID()}.webp`
  assert.equal(await storage.read(key), null)
  await storage.delete(key)
  await assert.rejects(storage.save(Buffer.alloc(0)), /empty/i)
  assert.deepEqual(await readdir(base), [])
})

test('only generated product keys can be read or removed', async (t) => {
  const { storage } = await setup(t)
  const key = await storage.save(Buffer.from('original'))
  for (const invalid of [
    '../' + key,
    '/' + key,
    'products/../' + key,
    key.replace('/', '\\'),
    key + '\0',
    key + '.png',
    'products/seed.webp',
    key.replace('/', '%2f'),
  ]) {
    await assert.rejects(storage.read(invalid), /invalid/i)
    await assert.rejects(storage.delete(invalid), /invalid/i)
  }
  assert.deepEqual(await storage.read(key), Buffer.from('original'))
})

test('a symlink cannot redirect product storage outside the upload folder', async (t) => {
  const { base, root, storage } = await setup(t)
  const file = randomUUID() + '.webp'
  const key = 'products/' + file
  await mkdir(root)
  await writeFile(join(base, file), 'untouched')
  await symlink(base, join(root, 'products'))
  await assert.rejects(storage.save(Buffer.from('image')))
  await assert.rejects(storage.read(key))
  await assert.rejects(storage.delete(key))
  assert.equal(await readFile(join(base, file), 'utf8'), 'untouched')
  assert.deepEqual((await readdir(base)).sort(), [file, 'uploads'])
})

test('a symlink in place of an image never exposes the target', async (t) => {
  const { base, root, storage } = await setup(t)
  const key = `products/${randomUUID()}.webp`
  await mkdir(join(root, 'products'), { recursive: true })
  await writeFile(join(base, 'private'), 'private data')
  await symlink(join(base, 'private'), join(root, key))
  await assert.rejects(storage.read(key))
})
