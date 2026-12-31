import {
  expect,
  test,
  type APIResponse,
  type Cookie,
  type Page,
  type Request,
  type Response,
} from '@playwright/test'
import { addProduct, fillShippingDetails, signIn } from './checkout-helpers'
import { installLocalStripe, setLocalStripeStatus } from './local-stripe'

const api = process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL!
const createUrl = api + '/sessions/create-checkout-session'

// Share one login per profile to stay within the API's login limit. Each cart
// and its checkout keys still start in a fresh browser context.
let cookies: Cookie[]
test.beforeAll(async ({ request }, { project }) => {
  await signIn(
    { request },
    project.use.isMobile ? 'e2e_pay_mobile' : 'e2e_pay_desktop',
  )
  cookies = (await request.storageState()).cookies
})

test.beforeEach(async ({ context }) => {
  await context.addCookies(cookies)
  await installLocalStripe(context)
})

// Use different carts per scenario so one test's open checkout cannot match another.
async function startCart(page: Page, product: string) {
  await addProduct(page, product)
  await enterCartCheckout(page)
}

async function enterCartCheckout(page: Page) {
  await page.getByRole('link', { name: /Shopping cart\s*1/ }).click()
  await page.getByRole('button', { name: 'Continue to checkout' }).click()
}

async function submitCheckout(page: Page, button = 'Continue') {
  const result = page.waitForResponse(
    (response) =>
      response.url() === createUrl && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: button, exact: true }).click()
  return result
}

function requestKey(request: Request) {
  const key = request.headers()['idempotency-key']
  if (!key) throw new Error('Missing checkout idempotency key')
  return key
}

async function localSessionId(response: Response | APIResponse) {
  expect(response.status()).toBe(200)
  const { checkoutSessionClientSecret } = await response.json()
  const id = /^(cs_test_e2e_[\da-f-]+)_secret_\d+$/.exec(
    checkoutSessionClientSecret,
  )?.[1]
  if (!id) throw new Error('Expected a local checkout session')
  return id
}

async function openAttempt(page: Page, id: string, amountTotal: number) {
  const response = await page.request.get(api + '/sessions/' + id, {
    headers: { Origin: process.env.STORE_CHECKOUT_RETURN_ORIGIN! },
  })
  return expectOpenAttempt(response, amountTotal)
}

async function expectOpenAttempt(
  response: APIResponse | Response,
  amountTotal: number,
) {
  expect(response.status()).toBe(200)
  const status = await response.json()
  expect(status).toMatchObject({
    paymentAttemptId: expect.any(String),
    amountTotal,
    currency: 'usd',
    paymentStatus: 'OPEN',
    orderStatus: 'PENDING',
    orderId: null,
  })
  return status.paymentAttemptId as string
}

test('a local Stripe session reaches the real pre-payment status check', async ({
  page,
}) => {
  await startCart(page, 'CoreFit T-Shirt')
  await fillShippingDetails(page)
  const id = await localSessionId(await submitCheckout(page))

  const pay = page.getByRole('button', { name: 'Simulate payment · $25.00' })
  await expect(page.getByText('Local payment simulator')).toBeVisible()
  await expect(pay).toBeVisible()
  const status = page.waitForResponse(
    (response) =>
      response.url() === api + '/sessions/' + id &&
      response.request().method() === 'GET',
  )
  await pay.click()
  await expectOpenAttempt(await status, 2500)
  await expect(
    page.getByText('Payment stopped by the local simulator.'),
  ).toBeVisible()
})

test('refresh reuses the checkout and a new tab requires an explicit resume', async ({
  page,
  context,
}) => {
  await startCart(page, 'Classic Denim')
  await fillShippingDetails(page)
  const original = await submitCheckout(page)
  const id = await localSessionId(original)
  const key = requestKey(original.request())
  const attemptId = await openAttempt(page, id, 4500)
  const pay = { name: 'Simulate payment · $45.00' }
  await expect(page.getByRole('button', pay)).toBeVisible()

  // Shipping details live in React state. The checkout key survives a reload.
  await page.reload()
  await fillShippingDetails(page)
  const refreshed = await submitCheckout(page)
  expect(requestKey(refreshed.request())).toBe(key)
  expect(await localSessionId(refreshed)).toBe(id)
  await expect(page.getByRole('button', pay)).toBeVisible()

  await page.close()
  const tab = await context.newPage()
  await tab.goto('/cart')
  await tab.getByRole('button', { name: 'Continue to checkout' }).click()
  await fillShippingDetails(tab)
  const review = await submitCheckout(tab)
  expect(requestKey(review.request())).not.toBe(key)
  expect(review.status()).toBe(409)
  expect(await review.json()).toMatchObject({
    error: { code: 'CHECKOUT_REVIEW_REQUIRED' },
    review: { attemptId, action: 'resume', paymentStatus: 'OPEN' },
  })
  const previous = tab.getByRole('region', { name: 'Previous checkout' })
  await expect(previous).toContainText('$45.00')
  await expect(tab.getByRole('button', pay)).toHaveCount(0)
  await expect(
    tab.getByRole('button', { name: 'Start a separate purchase' }),
  ).toHaveCount(0)

  const resumed = await submitCheckout(tab, 'Resume checkout')
  expect(await localSessionId(resumed)).toBe(id)
  await expect(tab.getByRole('button', pay)).toBeVisible()
  expect(await openAttempt(tab, id, 4500)).toBe(attemptId)
})

test('retry after a lost response reuses the saved attempt and Stripe session', async ({
  page,
}) => {
  await startCart(page, 'Air Max Sneaker')
  await fillShippingDetails(page)
  let lostKey = ''
  let lostId = ''
  await page.route(
    createUrl,
    async (route) => {
      // Let Store API commit first. Only the response to the browser is lost.
      lostKey = requestKey(route.request())
      lostId = await localSessionId(await route.fetch({ maxRedirects: 0 }))
      await route.abort('connectionreset')
    },
    { times: 1 },
  )
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(
    page.getByRole('alert').filter({ hasText: 'Unable to load checkout' }),
  ).toBeVisible()
  const attemptId = await openAttempt(page, lostId, 6000)

  const retry = await submitCheckout(page, 'Retry checkout')
  expect(requestKey(retry.request())).toBe(lostKey)
  expect(await localSessionId(retry)).toBe(lostId)
  await expect(
    page.getByRole('button', { name: 'Simulate payment · $60.00' }),
  ).toBeVisible()
  expect(await openAttempt(page, lostId, 6000)).toBe(attemptId)
})

const outcomes = [
  {
    status: 'PROCESSING',
    size: 'M',
    color: 'purple',
    message: 'Payment is still processing',
  },
  {
    status: 'EXPIRED',
    size: 'M',
    color: 'green',
    message: 'The earlier checkout expired without payment',
  },
  {
    status: 'FAILED',
    size: 'L',
    color: 'purple',
    message: 'The earlier payment failed',
  },
] as const

for (const { status, size, color, message } of outcomes) {
  test(`${status} checkout offers only the safe next action`, async ({
    page,
  }) => {
    await addProduct(page, 'CoreFit T-Shirt', { size, color })
    await enterCartCheckout(page)
    await fillShippingDetails(page)
    const original = await submitCheckout(page)
    const id = await localSessionId(original)
    const attemptId = await openAttempt(page, id, 2500)
    const pay = page.getByRole('button', { name: 'Simulate payment · $25.00' })
    await expect(pay).toBeVisible()
    setLocalStripeStatus(id, status)

    // An already rendered payment form must recheck the session before confirmation.
    await pay.click()
    await expect(
      page.getByText(/couldn’t verify an open checkout/),
    ).toBeVisible()
    await page.reload()
    await fillShippingDetails(page)
    const review = await submitCheckout(page)
    expect(review.status()).toBe(409)
    const expected = {
      error: { code: 'CHECKOUT_REVIEW_REQUIRED' },
      review: {
        attemptId,
        paymentStatus: status,
        action: status === 'PROCESSING' ? null : 'new',
      },
    }
    expect(await review.json()).toMatchObject(expected)
    const previous = page.getByRole('region', { name: 'Previous checkout' })
    await expect(previous.getByRole('status')).toContainText(message)
    await expect(pay).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'Resume checkout' }),
    ).toHaveCount(0)

    if (status === 'PROCESSING') {
      await expect(
        page.getByRole('button', { name: 'Start a separate purchase' }),
      ).toHaveCount(0)
      const checked = await submitCheckout(page, 'Check status again')
      expect(checked.status()).toBe(409)
      expect(await checked.json()).toMatchObject(expected)
      await expect(previous.getByRole('status')).toContainText(message)
      await expect(pay).toHaveCount(0)
      return
    }

    const next = await submitCheckout(page, 'Start a separate purchase')
    expect(next.request().postDataJSON().decision).toEqual({
      attemptId,
      action: 'new',
    })
    expect(requestKey(next.request())).not.toBe(requestKey(original.request()))
    const nextId = await localSessionId(next)
    expect(nextId).not.toBe(id)
    expect(await openAttempt(page, nextId, 2500)).not.toBe(attemptId)
    await expect(pay).toBeVisible()
  })
}

test('Buy Now and cart keep independent checkouts for identical items', async ({
  page,
}) => {
  await addProduct(page, 'CoreFit T-Shirt', { size: 'L', color: 'green' })
  await page.getByRole('button', { name: 'Buy this item' }).click()
  await fillShippingDetails(page)
  const buyUrl = page.url()
  const direct = await submitCheckout(page)
  const directId = await localSessionId(direct)
  const directBody = direct.request().postDataJSON()
  expect(directBody.source).toBe('buy-now')
  const pay = page.getByRole('button', { name: 'Simulate payment · $25.00' })
  await expect(pay).toBeVisible()

  await enterCartCheckout(page)
  await fillShippingDetails(page)
  const cart = await submitCheckout(page)
  expect(cart.request().postDataJSON()).toMatchObject({
    source: 'cart',
    cart: directBody.cart,
  })
  expect(requestKey(cart.request())).not.toBe(requestKey(direct.request()))
  const cartId = await localSessionId(cart)
  expect(cartId).not.toBe(directId)
  await expect(pay).toBeVisible()
  expect(await openAttempt(page, cartId, 2500)).not.toBe(
    await openAttempt(page, directId, 2500),
  )

  // Switching back must still recover each source's original session.
  for (const [url, expectedId] of [
    [buyUrl, directId],
    ['/cart?step=2', cartId],
  ] as const) {
    await page.goto(url)
    await fillShippingDetails(page)
    expect(await localSessionId(await submitCheckout(page))).toBe(expectedId)
    await expect(pay).toBeVisible()
  }
})
