import { expect, type BrowserContext, type Page } from '@playwright/test'

const customer = {
  username: 'e2e_customer',
  password: process.env.E2E_CUSTOMER_PASSWORD!,
}

export async function blockPayments({ context }: { context: BrowserContext }) {
  // Valid shipping details mount the payment form. Keep this suite fully local.
  await context.route(
    (url) =>
      url.hostname !== '127.0.0.1' || url.pathname.startsWith('/sessions/'),
    (route) => route.abort(),
  )
}

export async function signIn(
  { request }: Pick<Page, 'request'>,
  username = customer.username,
) {
  const response = await request.post(
    process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL + '/auth/login',
    {
      data: { ...customer, username },
      headers: { Origin: process.env.STORE_CHECKOUT_RETURN_ORIGIN! },
    },
  )
  expect(response.status()).toBe(200)
}

export async function openProduct(page: Page, name: string) {
  await page.goto('/')
  await expect(
    page.getByRole('link', { name: /Shopping cart\s*\d+/ }),
  ).toBeVisible()
  await page.getByRole('link', { name, exact: true }).click()
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
}

export async function addProduct(
  page: Page,
  name: string,
  variant?: { size: string; color: string },
) {
  await openProduct(page, name)
  if (variant) await selectVariant(page, variant.size, variant.color)
  await page.getByRole('button', { name: 'Add to Cart' }).click()
  await expect(
    page.getByText('Product added to cart.', { exact: true }),
  ).toBeVisible()
}

export async function enterCartCheckout(page: Page) {
  await page.getByRole('link', { name: /Shopping cart\s*1/ }).click()
  await page.getByRole('button', { name: 'Continue to checkout' }).click()
}

export async function signInThroughForm(page: Page) {
  await page.getByLabel('Username').fill(customer.username)
  await page.getByLabel('Password', { exact: true }).fill(customer.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

export async function selectVariant(page: Page, size: string, color: string) {
  for (const name of [size, color]) {
    const radio = page.getByRole('radio', { name, exact: true })
    await page.locator('label').filter({ has: radio }).click()
    await expect(radio).toBeChecked()
  }
}

export async function fillShippingDetails(
  page: Page,
  phone = '+1 512 555 0123',
  country = 'US',
) {
  await page.getByLabel('Name', { exact: true }).fill('Alex Example')
  await page.getByLabel('Email', { exact: true }).fill('alex@example.com')
  await page.getByLabel('Phone').fill(phone)
  await page.getByLabel('City').fill('Austin')
  await page.getByLabel('Address', { exact: true }).fill('1 Example Avenue')
  await page.getByLabel('Postal code').fill('78701')
  await page.getByLabel('Country code').fill(country)
}
