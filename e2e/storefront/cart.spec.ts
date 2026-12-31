import { expect, test, type Page } from '@playwright/test'

async function expectCart(page: Page) {
  await expect(
    page.getByRole('heading', { name: 'Your Shopping Cart' }),
  ).toBeVisible()
  await expect(page.getByText('CoreFit T-Shirt', { exact: true })).toBeVisible()
  await expect(page.getByText('Size: m', { exact: true })).toBeVisible()
  await expect(page.getByText('Color: green', { exact: true })).toBeVisible()
  await expect(page.getByText('Quantity: 2', { exact: true })).toBeVisible()
  await expect(
    page.getByText('$50.00 estimated', { exact: true }),
  ).toBeVisible()
  await expect(page.getByText('$50.00', { exact: true })).toBeVisible()
}

test('the first add shows feedback and the selected variant survives a reload', async ({
  page,
  baseURL,
}) => {
  // Use the real session cookie without making sign-in UI part of this cart test.
  const data = {
    username: 'shopper_' + crypto.randomUUID().slice(0, 12),
    password: crypto.randomUUID(),
  }
  const auth = process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL + '/auth'
  const options = { data, headers: { Origin: baseURL! } }
  const registration = await page.request.post(auth + '/register', options)
  expect(registration.status()).toBe(202)
  const login = await page.request.post(auth + '/login', options)
  expect(login.status()).toBe(200)

  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Main' })
  await expect(nav.getByRole('link', { name: 'My account' })).toBeVisible()
  await page.getByRole('link', { name: 'CoreFit T-Shirt', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'CoreFit T-Shirt' }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: /^\$25(?:\.00)?$/ }),
  ).toBeVisible()

  for (const name of ['M', 'green']) {
    const radio = page.getByRole('radio', { name, exact: true })
    await page.locator('label').filter({ has: radio }).click()
    await expect(radio).toBeChecked()
  }
  await page.getByRole('button', { name: 'Increase quantity' }).click()
  await page.getByRole('button', { name: 'Add to Cart' }).click()
  await expect(
    page.getByText('Product added to cart.', { exact: true }),
  ).toBeVisible()
  await nav.getByRole('link', { name: /Shopping cart\s*2/ }).click()
  await expectCart(page)
  await page.reload()
  await expectCart(page)
})
