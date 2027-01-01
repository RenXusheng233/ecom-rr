import { expect, test, type Page } from '@playwright/test'
import {
  addProduct,
  blockPayments,
  fillShippingDetails,
  openProduct,
  selectVariant,
  signIn,
  signInThroughForm,
} from './checkout-helpers'

test.beforeEach(blockPayments)

async function buyNow(page: Page) {
  await page.getByRole('button', { name: 'Buy this item' }).click()
}

async function expectDirectCheckout(
  page: Page,
  expected: { name: string; selection: string; subtotal: string },
) {
  const { name, selection, subtotal } = expected
  await expect(
    page.getByRole('heading', { name: 'Checkout', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Order details' }),
  ).toBeVisible()
  const summary = page.getByRole('paragraph')
  await expect(summary.filter({ hasText: name })).toHaveText(name)
  await expect(summary.filter({ hasText: selection })).toHaveText(selection)
  await expect(summary.filter({ hasText: subtotal })).toHaveText(subtotal)
}

test('guest Buy Now keeps only the selection through sign-in and shipping', async ({
  page,
}) => {
  await addProduct(page, 'Classic Denim')
  const shirts = {
    name: 'CoreFit T-Shirt',
    selection: 'Size m · green · Qty 2',
    subtotal: '$50.00',
  }
  await openProduct(page, shirts.name)
  await selectVariant(page, 'M', 'green')
  await page.getByRole('button', { name: 'Increase quantity' }).click()
  await buyNow(page)
  await expect(
    page.getByRole('heading', { name: 'Welcome back' }),
  ).toBeVisible()
  await signInThroughForm(page)

  await expectDirectCheckout(page, shirts)
  await expect(page.getByText('Classic Denim', { exact: true })).toHaveCount(0)
  await fillShippingDetails(page)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Stripe test mode' }),
  ).toBeVisible()
  await expectDirectCheckout(page, shirts)

  await page.getByRole('link', { name: /Shopping cart\s*1/ }).click()
  await expect(
    page.getByRole('heading', { name: 'Your Shopping Cart' }),
  ).toBeVisible()
  await expect(page.getByText('Classic Denim', { exact: true })).toBeVisible()
  await expect(page.getByText('Quantity: 1', { exact: true })).toBeVisible()
  await expect(page.getByText('$45.00', { exact: true })).toBeVisible()
  await expect(page.getByText('CoreFit T-Shirt', { exact: true })).toHaveCount(
    0,
  )
})

test('buying the same variant again never combines it with the saved cart', async ({
  page,
}) => {
  await signIn(page)
  const shirt = {
    name: 'CoreFit T-Shirt',
    selection: 'Size s · purple · Qty 1',
    subtotal: '$25.00',
  }
  await addProduct(page, shirt.name)
  await buyNow(page)
  await expectDirectCheckout(page, shirt)
  await page.reload()
  await expectDirectCheckout(page, shirt)

  await page.goto('/cart')
  await expect(page.getByText('CoreFit T-Shirt', { exact: true })).toBeVisible()
  await expect(page.getByText('Size: s', { exact: true })).toBeVisible()
  await expect(page.getByText('Color: purple', { exact: true })).toBeVisible()
  await expect(page.getByText('Quantity: 1', { exact: true })).toBeVisible()
  await expect(page.getByText('$25.00', { exact: true })).toBeVisible()
})

test('direct links use the catalog price and reject unavailable or invalid selections', async ({
  page,
}) => {
  await signIn(page)
  const shoes = {
    name: 'Air Max Sneaker',
    selection: 'Size 42 · white · Qty 1',
    subtotal: '$60.00',
  }
  await openProduct(page, shoes.name)
  await selectVariant(page, '42', 'white')
  await buyNow(page)
  await expectDirectCheckout(page, shoes)
  const checkout = new URL(page.url())
  await page.goto(checkout.href + '&price=1&step=3')
  await expect(page.getByLabel('Postal code')).toBeVisible()
  await expectDirectCheckout(page, shoes)

  for (const [field, value] of [
    ['size', '50'],
    ['color', 'red'],
    ['quantity', '0'],
    ['buy', '2147483647'],
  ] as const) {
    await test.step('Reject invalid ' + field, async () => {
      const invalid = new URL(checkout)
      invalid.searchParams.set(field, value)
      await page.goto(invalid.href)
      await expect(
        page.getByRole('heading', { name: 'Checkout unavailable' }),
      ).toBeVisible()
      await expect(
        page.getByRole('link', { name: 'Browse products' }),
      ).toBeVisible()
      await expect(page.getByLabel('Postal code')).toHaveCount(0)
    })
  }
  await page.goto('/cart')
  await expect(
    page.getByRole('heading', { name: 'Your cart is empty' }),
  ).toBeVisible()
})
