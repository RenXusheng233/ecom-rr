import { expect, test, type Page } from '@playwright/test'

const customer = {
  username: 'e2e_customer',
  password: process.env.E2E_CUSTOMER_PASSWORD!,
}

test.beforeEach(async ({ context }) => {
  // Valid shipping details mount the payment form. Keep this suite fully local.
  await context.route(
    (url) =>
      url.hostname !== '127.0.0.1' || url.pathname.startsWith('/sessions/'),
    (route) => route.abort(),
  )
})

async function signIn(page: Page) {
  const response = await page.request.post(
    process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL + '/auth/login',
    {
      data: customer,
      headers: { Origin: process.env.STORE_CHECKOUT_RETURN_ORIGIN! },
    },
  )
  expect(response.status()).toBe(200)
}

async function addProduct(page: Page, name: string) {
  await page.goto('/')
  await expect(
    page.getByRole('link', { name: /Shopping cart\s*\d+/ }),
  ).toBeVisible()
  await page.getByRole('link', { name, exact: true }).click()
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  await page.getByRole('button', { name: 'Add to Cart' }).click()
  await expect(
    page.getByText('Product added to cart.', { exact: true }),
  ).toBeVisible()
}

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
}) => {
  await signIn(page)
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

test('a guest cart survives sign-in and only valid shipping details reach payment', async ({
  page,
}) => {
  await addProduct(page, 'Classic Denim')
  await page.getByRole('link', { name: /Shopping cart\s*1/ }).click()
  await expect(page).toHaveURL('/account/sign-in?redirect_url=%2Fcart')
  await page.getByLabel('Username').fill(customer.username)
  await page.getByLabel('Password', { exact: true }).fill(customer.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()

  await expect(page).toHaveURL('/cart')
  await expect(page.getByText('Classic Denim', { exact: true })).toBeVisible()
  await expect(page.getByText('$45.00', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Continue to checkout' }).click()

  const submit = page.getByRole('button', { name: 'Continue', exact: true })
  await submit.click()
  await expect(page.getByText('Name is required!')).toBeVisible()
  await expect(page.getByText('Postal code is required!')).toBeVisible()
  await page.getByLabel('Name', { exact: true }).fill('Alex Example')
  await page.getByLabel('Email', { exact: true }).fill('alex@example.com')
  await page.getByLabel('Phone').fill('123')
  await page.getByLabel('City').fill('Austin')
  await page.getByLabel('Address', { exact: true }).fill('1 Example Avenue')
  await page.getByLabel('Postal code').fill('78701')
  await page.getByLabel('Country code').fill('USA')
  await submit.click()
  await expect(page.getByText('Enter a valid phone number')).toBeVisible()
  await expect(page.getByText('Enter a two-letter country code')).toBeVisible()
  await expect(page).toHaveURL('/cart?step=2')

  await page.getByLabel('Phone').fill('+1 512 555 0123')
  await page.getByLabel('Country code').fill('US')
  await submit.click()
  await expect(page).toHaveURL('/cart?step=3')
  await expect(
    page.getByRole('heading', { name: 'Stripe test mode' }),
  ).toBeVisible()
  await expect(page.getByText('$45.00', { exact: true })).toBeVisible()
})

test('removing items updates the subtotal and an empty cart cannot skip to checkout', async ({
  page,
}) => {
  await signIn(page)
  await addProduct(page, 'CoreFit T-Shirt')
  await addProduct(page, 'Classic Denim')
  await page.getByRole('link', { name: /Shopping cart\s*2/ }).click()
  await expect(page.getByText('$70.00', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Buy these items' }).click()
  await expect(page.getByLabel('Postal code')).toBeVisible()
  await expect(page.getByText('$70.00', { exact: true })).toBeVisible()

  await page.goto('/cart')
  await page
    .getByRole('button', { name: 'Remove Classic Denim from cart' })
    .click()
  await expect(page.getByText('$25.00', { exact: true })).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Shopping cart\s*1/ }),
  ).toBeVisible()
  await page
    .getByRole('button', { name: 'Remove CoreFit T-Shirt from cart' })
    .click()

  const empty = page.getByRole('heading', { name: 'Your cart is empty' })
  await expect(empty).toBeVisible()
  await expect(
    page.getByRole('link', { name: /Shopping cart\s*0/ }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: /Continue|Buy these items/ }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: 'Browse products' }),
  ).toBeVisible()
  for (const step of [2, 3]) {
    await page.goto('/cart?step=' + step)
    await expect(empty).toBeVisible()
    await expect(page.getByLabel('Postal code')).toHaveCount(0)
    await expect(
      page.getByRole('heading', { name: 'Stripe test mode' }),
    ).toHaveCount(0)
  }
})

test('checkout requires explicit acceptance of the current catalog price', async ({
  page,
}) => {
  await signIn(page)
  await addProduct(page, 'CoreFit T-Shirt')
  // Simulate an older saved cart without changing the catalog for other browsers.
  await page.evaluate((key) => {
    const raw = localStorage.getItem(key)
    if (!raw) throw new Error('Expected a saved cart after adding the T-shirt')
    const saved = JSON.parse(raw)
    saved.state.cart[0].price = 20
    localStorage.setItem(key, JSON.stringify(saved))
  }, `store-api:${process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL}:cart`)
  await page.goto('/cart?step=2')
  await expect(
    page.getByText('Price changed from $20.00 to $25.00 each.'),
  ).toBeVisible()
  await expect(page.getByText('$25.00', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Postal code')).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Continue to checkout' }),
  ).toHaveCount(0)
  await page
    .getByRole('button', { name: 'Accept updated prices and continue' })
    .click()
  await expect(page.getByLabel('Postal code')).toBeVisible()
  await page.goto('/cart')
  await expect(
    page.getByRole('button', { name: 'Continue to checkout' }),
  ).toBeVisible()
  await expect(page.getByText('$25.00', { exact: true })).toBeVisible()
})
