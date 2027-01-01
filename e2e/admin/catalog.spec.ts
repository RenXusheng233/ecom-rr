import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { simulateUploadRetry } from './local-cloudinary'

const storefront = process.env.STORE_CHECKOUT_RETURN_ORIGIN!

async function addCategory(page: Page, name: string, slug: string) {
  await page.goto('/categories')
  await page
    .getByRole('main')
    .getByRole('button', { name: 'Add category' })
    .click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill(name)
  await expect(dialog.getByLabel('Slug', { exact: true })).toHaveValue(slug)
  await dialog.getByRole('button', { name: 'Add category' }).click()
  await expect(dialog).toBeHidden()
  const row = page.getByRole('row').filter({ hasText: name })
  await expect(row).toContainText(slug)
  return row
}

async function browse(shop: Page) {
  await shop.goto(storefront + '/products')
  // Both lists must have loaded before checking for missing entries.
  await expect(shop.getByRole('button', { name: 'Clothing' })).toBeVisible()
  await expect(
    shop.getByRole('link', { name: 'CoreFit T-Shirt', exact: true }),
  ).toBeVisible()
}

async function expectDetails(shop: Page, name: string, price: string) {
  await expect(shop.getByRole('heading', { name, exact: true })).toBeVisible()
  await expect(
    shop.getByRole('heading', { name: price, exact: true }),
  ).toBeVisible()
  const image = shop.getByRole('img', { name: name + ' in green' })
  await expect(image).toBeVisible()
  await expect(image).not.toHaveJSProperty('naturalWidth', 0)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/sign-in')
  await page.getByLabel('Username', { exact: true }).fill('e2e_admin')
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.E2E_ADMIN_PASSWORD!)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Store overview' }),
  ).toBeVisible()
})

test('an empty category can be renamed and deleted', async ({ page }) => {
  const row = await addCategory(page, 'Seasonal Wear', 'seasonal-wear')
  await row.getByRole('button', { name: 'Edit Seasonal Wear' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Summer Wear')
  await dialog.getByLabel('Slug', { exact: true }).fill('summer')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog).toBeHidden()
  await page.reload()
  const renamed = page.getByRole('row').filter({ hasText: 'Summer Wear' })
  await expect(
    renamed.getByRole('cell', { name: 'summer', exact: true }),
  ).toBeVisible()
  await renamed.getByRole('button', { name: 'Delete Summer Wear' }).click()
  await dialog.getByRole('button', { name: 'Delete category' }).click()
  await expect(dialog).toBeHidden()
  await page.reload()
  await expect(
    page.getByRole('row').filter({ hasText: 'Clothing' }),
  ).toBeVisible()
  await expect(renamed).toHaveCount(0)
  await expect(row).toHaveCount(0)
})

async function createProduct(page: Page) {
  await page.goto('/products')
  await page
    .getByRole('main')
    .getByRole('button', { name: 'Add product' })
    .click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Product name').fill('Studio Tee')
  await dialog.getByLabel('Short description').fill('Cotton tee')
  await dialog
    .getByLabel('Description', { exact: true })
    .fill('A green cotton tee for the studio.')
  await dialog.getByLabel('Price').fill('32')
  await dialog.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Studio Wear' }).click()
  await dialog.getByRole('checkbox', { name: /^m$/i }).click()
  await dialog.getByRole('checkbox', { name: /^green$/i }).click()

  const image = dialog.getByLabel('Image for green')
  const file = {
    name: '1gr.png',
    mimeType: 'image/png',
    buffer: readFileSync('apps/admin/public/products/1gr.png'),
  }
  await image.setInputFiles(file)
  await expect(dialog.getByText(/Cloudinary rejected the upload/)).toBeVisible()
  await image.setInputFiles(file)
  await expect(
    dialog.getByRole('status').filter({ hasText: 'Uploaded' }),
  ).toContainText('1gr.png')
  await dialog.getByRole('button', { name: 'Add product' }).click()
  await expect(dialog).toBeHidden()
  await expect(
    page.getByRole('row').filter({ hasText: 'Studio Tee' }),
  ).toContainText('$32.00')
}

test('a shopper sees product edits, loses access on archive and regains it on restore', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000)
  await simulateUploadRetry(page.context())
  const shop = await browser.newPage()
  const category = shop.getByRole('button', { name: 'Studio Wear' })
  const product = page.getByRole('row').filter({ hasText: 'Studio Cotton Tee' })
  const link = shop.getByRole('link', {
    name: 'Studio Cotton Tee',
    exact: true,
  })
  try {
    const row = await addCategory(page, 'Studio Wear', 'studio-wear')
    await expect(row).toContainText('Hidden')
    await browse(shop)
    await expect(category).toHaveCount(0)

    await test.step('Retry a rejected upload and publish the first product', async () => {
      await createProduct(page)
      await browse(shop)
      await category.click()
      await expect(category).toHaveAttribute('aria-pressed', 'true')
      await expect(shop).toHaveURL(
        storefront + '/products?category=studio-wear',
      )
      await expect(
        shop.getByRole('link', { name: 'CoreFit T-Shirt', exact: true }),
      ).toHaveCount(0)
      await shop.getByRole('link', { name: 'Studio Tee', exact: true }).click()
      await expectDetails(shop, 'Studio Tee', '$32')
      await expect(
        shop.getByRole('radio', { name: 'M', exact: true }),
      ).toBeChecked()
      await expect(
        shop.getByRole('radio', { name: 'green', exact: true }),
      ).toBeChecked()
    })
    const detail = shop.url()
    await test.step('Keep the image and update the name and price at the same URL', async () => {
      await page.getByRole('button', { name: 'Edit Studio Tee' }).click()
      const dialog = page.getByRole('dialog')
      await expect(dialog.getByText('Current image')).toBeVisible()
      await dialog.getByLabel('Product name').fill('Studio Cotton Tee')
      await dialog.getByLabel('Price').fill('35')
      await dialog.getByRole('button', { name: 'Save changes' }).click()
      await expect(dialog).toBeHidden()
      await expect(product).toContainText('$35.00')
      await shop.reload()
      await expectDetails(shop, 'Studio Cotton Tee', '$35')
    })

    await test.step('Archiving hides the last product and protects its category', async () => {
      await product
        .getByRole('button', { name: 'Archive Studio Cotton Tee' })
        .click()
      await expect(product).toContainText('Archived')
      await page.goto('/categories')
      await expect(row.getByRole('cell')).toHaveText([
        'Studio Wear',
        'studio-wear',
        '1',
        '0',
        '1',
        'Hidden',
        /Edit/,
      ])
      await expect(
        row.getByRole('button', { name: 'Delete Studio Wear' }),
      ).toBeDisabled()
      await browse(shop)
      await expect(category).toHaveCount(0)
      await expect(link).toHaveCount(0)
      await shop.goto(detail)
      await expect(shop.getByRole('heading', { name: '404' })).toBeVisible()
    })

    await test.step('Restoring brings back the filter and the original product link', async () => {
      await page.goto('/products')
      await product
        .getByRole('button', { name: 'Restore Studio Cotton Tee' })
        .click()
      await expect(product).toContainText('Active')
      await page.goto('/categories')
      await expect(row.getByRole('cell')).toHaveText([
        'Studio Wear',
        'studio-wear',
        '1',
        '1',
        '0',
        'Visible',
        /Edit/,
      ])
      await browse(shop)
      await expect(category).toBeVisible()
      await link.click()
      await expect(shop).toHaveURL(detail)
      await expectDetails(shop, 'Studio Cotton Tee', '$35')
    })
  } finally {
    await shop.close()
  }
})
