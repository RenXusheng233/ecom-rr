import { BadRequestException, Injectable } from '@nestjs/common'
import {
  checkoutRequestSchema,
  type OrderItemSnapshot,
} from '@repo/types/payment-order'
import { CatalogService } from '../catalog/catalog.service'
import type { Prisma } from '../../generated/prisma/client'

@Injectable()
export class CheckoutPricingService {
  constructor(private readonly catalog: CatalogService) {}

  async priceCart(request: unknown, transaction?: Prisma.TransactionClient) {
    const parsed = checkoutRequestSchema.safeParse(request)
    if (!parsed.success) {
      throw new BadRequestException({
        error: 'Invalid checkout request',
        code: 'INVALID_CHECKOUT_REQUEST',
        issues: parsed.error.issues,
      })
    }

    const cart = parsed.data.cart.map((item) => {
      const id = Number(item.productId)
      if (
        !Number.isInteger(id) ||
        id < 1 ||
        id > 2_147_483_647 ||
        String(id) !== item.productId
      ) {
        throw new BadRequestException({
          error: 'Invalid product ID',
          code: 'INVALID_PRODUCT_ID',
          productId: item.productId,
        })
      }
      return { ...item, id }
    })

    const ids = [...new Set(cart.map(({ id }) => id))]
    const products = await this.catalog.findPurchasableProducts(
      ids,
      transaction,
    )
    const productsById = new Map(
      products.map((product) => [product.id, product]),
    )
    const items: OrderItemSnapshot[] = []
    let amountTotal = 0

    for (const { id, ...item } of cart) {
      const { productId, quantity, selectedSize, selectedColor } = item
      const product = productsById.get(id)
      if (!product) {
        throw new BadRequestException({
          error: 'Product is unavailable',
          code: 'PRODUCT_UNAVAILABLE',
          productId,
        })
      }
      if (!product.sizes.includes(selectedSize)) {
        throw new BadRequestException({
          error: 'Invalid product size',
          code: 'INVALID_PRODUCT_SIZE',
          productId,
        })
      }
      if (!product.colors.includes(selectedColor)) {
        throw new BadRequestException({
          error: 'Invalid product color',
          code: 'INVALID_PRODUCT_COLOR',
          productId,
        })
      }

      const unitAmount = product.price * 100
      if (unitAmount <= 0) {
        throw new BadRequestException({
          error: 'Product does not have a valid price',
          code: 'INVALID_PRODUCT_PRICE',
          productId,
        })
      }
      amountTotal += unitAmount * quantity
      if (!Number.isSafeInteger(amountTotal)) {
        throw new BadRequestException({
          error: 'Checkout amount exceeds the safe integer range',
          code: 'INVALID_CHECKOUT_AMOUNT',
        })
      }

      items.push({ ...item, name: product.name, unitAmount })
    }

    return { items, amountTotal, currency: 'usd' as const }
  }
}
