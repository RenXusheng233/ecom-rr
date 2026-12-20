export abstract class ProductImageStorage {
  // Callers supply encoded WebP bytes. Only relative keys cross this boundary.
  abstract save(webp: Buffer): Promise<string>
  abstract read(key: string): Promise<Buffer | null>
  abstract delete(key: string): Promise<void>
}
