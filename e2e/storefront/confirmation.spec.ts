import { expect, test, type Page } from '@playwright/test'
import { deliverCheckoutEvent } from '../../apps/store-api/test/e2e-webhook'
import {
  addProduct,
  enterCartCheckout,
  fillShippingDetails,
} from './checkout-helpers'
import { setLocalStripeStatus, usePaymentCustomer } from './local-stripe'

usePaymentCustomer('orders')

async function pay(page: Page, amount: string, result: 'PAID' | 'FAILED') {
  await page.exposeFunction('confirmLocalStripe', (id: string) => {
    setLocalStripeStatus(id, result)
  })
  await fillShippingDetails(page)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page
    .getByRole('button', { name: 'Simulate payment · ' + amount })
    .click()
  await expect(page).toHaveURL(/\/return\?session_id=cs_test_e2e_[a-f0-9]+$/)
  const id = new URL(page.url()).searchParams.get('session_id')!
  await expect(
    page.getByRole('heading', {
      name:
        result === 'PAID'
          ? 'Confirming your demo order'
          : 'Test payment failed',
    }),
  ).toBeVisible()
  await expect(page.getByText('PENDING', { exact: true })).toBeVisible()
  await expect(
    page.getByText(result === 'PAID' ? 'PROCESSING' : 'FAILED', {
      exact: true,
    }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Shopping cart\s*1/ }),
  ).toBeVisible()
  return id
}

async function confirmOrder(page: Page, id: string) {
  // Delay delivery until the customer has seen the pending state.
  await deliverCheckoutEvent(id)
  await expect(
    page.getByRole('heading', { name: 'Demo order confirmed' }),
  ).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('CONFIRMED', { exact: true })).toBeVisible()
  const response = await page.request.get(
    process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL + '/sessions/' + id,
    {
      headers: { Origin: process.env.STORE_CHECKOUT_RETURN_ORIGIN! },
    },
  )
  expect(response.status()).toBe(200)
  const status = await response.json()
  expect(status).toMatchObject({
    orderStatus: 'CONFIRMED',
    paymentStatus: 'SUCCEEDED',
    orderId: expect.any(String),
  })
  return status.orderId as string
}

test('a failed payment keeps the cart and leaves the checkout without an order', async ({
  page,
}) => {
  await addProduct(page, 'Classic Denim')
  await enterCartCheckout(page)
  await pay(page, '$45.00', 'FAILED')
  await page.getByRole('link', { name: 'View my orders' }).click()
  await expect(
    page.getByRole('heading', { name: /No orders yet|My orders/ }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Classic Denim' }),
  ).toHaveCount(0)
  await page.goto('/cart')
  await expect(page.getByText('Classic Denim', { exact: true })).toBeVisible()
  await expect(page.getByText('$45.00', { exact: true })).toBeVisible()
})

test('a confirmed cart clears once and its paid receipt survives a refresh', async ({
  page,
}) => {
  await addProduct(page, 'CoreFit T-Shirt', { size: 'M', color: 'green' })
  await enterCartCheckout(page)
  const id = await pay(page, '$25.00', 'PAID')
  const returnUrl = page.url()
  const orderId = await confirmOrder(page, id)
  await expect(
    page.getByRole('link', { name: /Shopping cart\s*0/ }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'See your order' }).click()
  const receipt = page
    .getByRole('article')
    .filter({ hasText: 'Order #' + orderId })
  await expect(receipt).toHaveCount(1)
  await page.reload()
  await expect(receipt.getByText('Paid', { exact: true })).toBeVisible()
  await expect(
    receipt.getByRole('heading', { name: 'CoreFit T-Shirt' }),
  ).toBeVisible()
  await expect(receipt).toContainText('Size M')
  await expect(receipt).toContainText('Color Green')
  await expect(receipt).toContainText('1 × $25.00')
  await expect(receipt.getByRole('definition')).toHaveText('$25.00')
  await page.goto('/cart')
  await expect(
    page.getByRole('heading', { name: 'Your cart is empty' }),
  ).toBeVisible()

  // A bookmark for the old order must not clear a later, identical cart.
  await addProduct(page, 'CoreFit T-Shirt', { size: 'M', color: 'green' })
  await page.goto(returnUrl)
  await expect(
    page.getByRole('heading', { name: 'Demo order confirmed' }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Shopping cart\s*1/ }),
  ).toBeVisible()
})

test('a confirmed Buy Now purchase preserves the identical saved item', async ({
  page,
}) => {
  await addProduct(page, 'Air Max Sneaker', { size: '42', color: 'white' })
  await page.getByRole('button', { name: 'Buy this item' }).click()
  const id = await pay(page, '$60.00', 'PAID')
  await confirmOrder(page, id)
  await page.goto('/cart')
  await expect(page.getByText('Air Max Sneaker', { exact: true })).toBeVisible()
  await expect(page.getByText('Size: 42')).toBeVisible()
  await expect(page.getByText('Color: white')).toBeVisible()
  await expect(page.getByText('Quantity: 1')).toBeVisible()
})

test('a changed cart survives delayed confirmation of the original checkout', async ({
  page,
}) => {
  await addProduct(page, 'CoreFit T-Shirt')
  await enterCartCheckout(page)
  const id = await pay(page, '$25.00', 'PAID')
  const returnUrl = page.url()
  await addProduct(page, 'Air Max Sneaker')
  await page.goto(returnUrl)
  await expect(
    page.getByRole('heading', { name: 'Confirming your demo order' }),
  ).toBeVisible()
  await confirmOrder(page, id)
  await page.goto('/cart')
  await expect(page.getByText('CoreFit T-Shirt', { exact: true })).toBeVisible()
  await expect(page.getByText('Air Max Sneaker', { exact: true })).toBeVisible()
  await expect(page.getByText('$85.00', { exact: true })).toBeVisible()
})
