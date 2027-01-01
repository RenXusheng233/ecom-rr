import { expect, test, type Page } from '@playwright/test'

async function signIn(page: Page, username: string, password: string) {
  await expect(
    page.getByRole('heading', { name: 'Welcome back' }),
  ).toBeVisible()
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

async function saveRecoveryCode(page: Page) {
  await expect(
    page.getByRole('heading', { name: 'Save your recovery code' }),
  ).toBeVisible()
  const code = page.locator('main code')
  await expect(code).toBeVisible()
  const value = (await code.innerText()).trim()
  expect(
    value.length,
    'The customer must receive a recovery code',
  ).toBeGreaterThan(0)
  const next = page.getByRole('button', { name: 'Continue to sign in' })
  await expect(next).toBeDisabled()
  await page.getByRole('checkbox', { name: /saved my recovery code/ }).check()
  await next.click()
  await expect(
    page.getByRole('heading', { name: 'Welcome back' }),
  ).toBeVisible()
  await expect(code).toHaveCount(0)
  return value
}

async function resetPassword(
  page: Page,
  username: string,
  code: string,
  password: string,
) {
  await expect(
    page.getByRole('heading', { name: 'Reset password' }),
  ).toBeVisible()
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Recovery code', { exact: true }).fill(code)
  await page.getByLabel('New password', { exact: true }).fill(password)
  await page.getByLabel('Confirm new password').fill(password)
  await page.getByRole('button', { name: 'Reset password' }).click()
}

test('customer registration, session persistence and single-use recovery', async ({
  page,
}) => {
  const username = 'shopper_' + crypto.randomUUID().slice(0, 12)
  const password = crypto.randomUUID()
  const newPassword = crypto.randomUUID()

  const code =
    await test.step('Register from the protected orders page', async () => {
      await page.goto('/orders')
      await expect(page).toHaveURL('/account/sign-in?redirect_url=%2Forders')
      await page.getByRole('link', { name: 'Create an account' }).click()
      await expect(
        page.getByRole('heading', { name: 'Create your account' }),
      ).toBeVisible()
      await page.getByLabel(/^Username/).fill(username)
      await page.getByLabel('Password', { exact: true }).fill(password)
      await page.getByLabel('Confirm password').fill(password)
      await page.getByRole('button', { name: 'Create account' }).click()
      return saveRecoveryCode(page)
    })

  await test.step('Sign in and keep the same customer after refresh', async () => {
    await signIn(page, username, password)
    await expect(page).toHaveURL('/orders')
    await expect(
      page.getByRole('heading', { name: 'No orders yet' }),
    ).toBeVisible()
    await page
      .getByRole('main')
      .getByRole('link', { name: 'My account' })
      .click()
    const profile = page.getByRole('heading', { name: username })
    await expect(profile).toBeVisible()
    await page.reload()
    await expect(profile).toBeVisible()
  })

  await test.step('Sign out and lose access to protected pages', async () => {
    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(
      page.getByRole('heading', { name: 'You’re signed out' }),
    ).toBeVisible()
    await page.goto('/orders')
    await expect(page).toHaveURL('/account/sign-in?redirect_url=%2Forders')
    await page.goto('/cart')
    await expect(page).toHaveURL('/account/sign-in?redirect_url=%2Fcart')
  })

  await test.step('Reset the password and reject the used recovery code', async () => {
    const forgot = page.getByRole('link', { name: 'Forgot password?' })
    await forgot.click()
    await resetPassword(page, username, code, newPassword)
    const replacement = await saveRecoveryCode(page)
    // Compare in memory so a failure doesn't print either code.
    expect(replacement !== code, 'A reset must issue a different code').toBe(
      true,
    )
    await forgot.click()
    await resetPassword(page, username, code, crypto.randomUUID())
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      'Use the most recent code you saved.',
    )
    await page.getByRole('link', { name: 'Back to sign in' }).click()
  })

  await test.step('Only the new password returns the customer to the cart', async () => {
    await signIn(page, username, password)
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(
      'Incorrect username or password.',
    )
    await signIn(page, username, newPassword)
    await expect(page).toHaveURL('/cart')
    await expect(
      page.getByRole('heading', { name: 'Your cart is empty' }),
    ).toBeVisible()
  })
})
