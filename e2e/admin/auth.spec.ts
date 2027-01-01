import { expect, test, type Page } from '@playwright/test'

const storefront = process.env.STORE_CHECKOUT_RETURN_ORIGIN!
const customer = {
  username: 'e2e_customer',
  password: process.env.E2E_CUSTOMER_PASSWORD!,
}
const admin = {
  username: 'e2e_admin',
  password: process.env.E2E_ADMIN_PASSWORD!,
}

async function signIn(page: Page, account: typeof customer) {
  await page.getByLabel('Username', { exact: true }).fill(account.username)
  await page.getByLabel('Password', { exact: true }).fill(account.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

async function expectCustomerSession(page: Page) {
  await page.goto(storefront + '/account')
  await expect(
    page.getByRole('heading', { name: customer.username }),
  ).toBeVisible()
}

async function expectAdminSignIn(page: Page) {
  await expect(page).toHaveURL('/sign-in')
  await expect(
    page.getByRole('heading', { name: 'Admin sign in' }),
  ).toBeVisible()
}

// Check Store API with the same browser cookies independently of the page redirect.
async function dashboardStatus(page: Page) {
  const response = await page.request.get(
    process.env.NEXT_PUBLIC_ADMIN_CATALOG_URL + '/admin/dashboard',
    {
      headers: { Origin: new URL(page.url()).origin },
    },
  )
  return response.status()
}

test.beforeEach(async ({ page }) => {
  await page.goto(storefront + '/account/sign-in')
  await signIn(page, customer)
  await expect(
    page.getByRole('heading', { name: customer.username }),
  ).toBeVisible()
})

test('a signed-in customer cannot open Admin or sign in with storefront credentials', async ({
  page,
}) => {
  await page.goto('/users')
  await expectAdminSignIn(page)
  await signIn(page, customer)
  await expect(page.locator('form').getByRole('alert')).toHaveText(
    'Check your admin username and password and try again.',
  )
  await expectAdminSignIn(page)
  expect(await dashboardStatus(page)).toBe(401)
  await page.goto('/')
  await expectAdminSignIn(page)
  await expectCustomerSession(page)
})

test('an administrator can view users after refresh and sign out independently', async ({
  page,
}) => {
  await page.goto('/sign-in')
  await signIn(page, admin)
  await expect(
    page.getByRole('heading', { name: 'Store overview' }),
  ).toBeVisible()
  expect(await dashboardStatus(page)).toBe(200)
  await page.getByRole('link', { name: /^Customers\s*\d+/ }).click()
  await expect(page).toHaveURL('/users')
  const users = page.getByRole('table', { name: 'Users' })
  await expect(
    users.getByRole('row', { name: /e2e_admin Administrator/ }),
  ).toBeVisible()
  await page.reload()
  await expect(
    users.getByRole('row', { name: /e2e_customer Customer/ }),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Account menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expectAdminSignIn(page)
  expect(await dashboardStatus(page)).toBe(401)
  await page.goto('/users')
  await expectAdminSignIn(page)
  await expectCustomerSession(page)
})
