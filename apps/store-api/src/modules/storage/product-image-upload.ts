import type {
  ProductImageUploadPlan,
  ProductImageUploadReceipt,
} from '@repo/types/product-image-upload'

// The caller authorizes the administrator. Only the browser sends file bytes.
export abstract class ProductImageUpload {
  abstract prepare(): Promise<ProductImageUploadPlan>

  // Verify the provider signature and return a server-derived delivery URL.
  abstract verify(receipt: ProductImageUploadReceipt): Promise<string>
}
