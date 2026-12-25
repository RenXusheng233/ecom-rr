import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { ProductImageStorage } from './product-image-storage'

const productKey =
  /^products\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webp$/

function isMissing(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

@Injectable()
export class LocalProductImageStorage implements ProductImageStorage {
  private readonly root = resolve(
    process.env.STORE_UPLOAD_DIR?.trim() || 'uploads',
  )
  private readonly directory = join(this.root, 'products')

  private async pathFor(key: string) {
    if (!productKey.test(key)) throw new Error('Invalid product image key')
    // The configured root is trusted. The products subdirectory must not be a link.
    if (!(await lstat(this.directory)).isDirectory()) {
      throw new Error('Expected a product image directory')
    }
    return join(this.root, key)
  }

  async save(webp: Buffer): Promise<string> {
    if (!webp.length) throw new Error('Cannot store an empty image')
    const key = `products/${randomUUID()}.webp`
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    const path = await this.pathFor(key)
    const file = await open(path, 'wx', 0o600)
    try {
      await file.writeFile(webp)
    } catch (error) {
      await unlink(path)
      throw error
    } finally {
      await file.close()
    }
    return key
  }

  async read(key: string): Promise<Buffer | null> {
    try {
      const path = await this.pathFor(key)
      const file = await open(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      )
      try {
        if (!(await file.stat()).isFile())
          throw new Error('Expected an image file')
        return await file.readFile()
      } finally {
        await file.close()
      }
    } catch (error) {
      if (isMissing(error)) return null
      throw error
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await unlink(await this.pathFor(key))
    } catch (error) {
      if (!isMissing(error)) throw error
    }
  }
}
