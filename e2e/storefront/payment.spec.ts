import { expect, test } from '@playwright/test'
import { addProduct, fillShippingDetails, signIn } from './checkout-helpers'
import { installLocalStripe } from './local-stripe'

const api = process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL!

test('a local Stripe session reaches the real pre-payment status check', async ({
  page,
  context,
  isMobile,
}) => {
  await installLocalStripe(context)
  await signIn(page, isMobile ? 'e2e_pay_mobile' : 'e2e_pay_desktop')
  await addProduct(page, 'CoreFit T-Shirt')
  await page.getByRole('link', { name: /Shopping cart\s*1/ }).click()
  await page.getByRole('button', { name: 'Continue to checkout' }).click()
  await fillShippingDetails(page)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()

  const pay = page.getByRole('button', { name: 'Simulate payment · $25.00' })
  await expect(page.getByText('Local payment simulator')).toBeVisible()
  await expect(pay).toBeVisible()
  const status = page.waitForResponse(
    (response) =>
      response.url().startsWith(api + '/sessions/cs_test_e2e_') &&
      response.request().method() === 'GET',
  )
  await pay.click()
  const response = await status
  expect(response.status()).toBe(200)
  expect(await response.json()).toMatchObject({
    paymentAttemptId: expect.any(String),
    amountTotal: 2500,
    currency: 'usd',
    paymentStatus: 'OPEN',
    orderStatus: 'PENDING',
    orderId: null,
  })
  await expect(
    page.getByText('Payment stopped by the local simulator.'),
  ).toBeVisible()
})
