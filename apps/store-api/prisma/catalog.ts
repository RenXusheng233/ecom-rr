import 'dotenv/config'
import { readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../src/generated/prisma/client'
import {
  CatalogError,
  exportCatalog,
  importCatalog,
  parseCatalog,
} from './catalog-transfer'

function writePrivate(path: string, data: unknown) {
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
}

async function main() {
  const [command, ...args] = process.argv.slice(2)
  const exporting = command === 'export'
  const [mode, file, review] = exporting ? ['export', ...args] : args
  const dryRun = mode === '--dry-run' && args.length === 2
  const apply =
    mode === '--apply' &&
    args.length === 3 &&
    /^[0-9a-f]{24}$/.test(review ?? '')
  const valid = exporting
    ? args.length === 1
    : command === 'import' && (dryRun || apply)
  if (!valid || !file || !isAbsolute(file)) {
    throw new CatalogError(
      'Use catalog:export /absolute/file.json or catalog:import --dry-run /absolute/file.json or catalog:import --apply /absolute/file.json REVIEW.',
    )
  }

  const cloud = process.env.STORE_CLOUDINARY_CLOUD_NAME
  if (!cloud)
    throw new CatalogError(
      'Set STORE_CLOUDINARY_CLOUD_NAME for image validation.',
    )
  const connectionString = exporting
    ? process.env.STORE_DATABASE_URL
    : process.env.CATALOG_TARGET_URL
  if (!connectionString)
    throw new CatalogError(
      exporting
        ? 'Set the local STORE_DATABASE_URL.'
        : 'Set CATALOG_TARGET_URL for this command only.',
    )
  const url = URL.parse(connectionString)
  if (!url)
    throw new CatalogError('Invalid database URL. Check the connection string.')
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    !['postgresql:', 'postgres:'].includes(url.protocol) ||
    !url.hostname ||
    !url.pathname.slice(1) ||
    (exporting && !local)
  )
    throw new CatalogError(
      'Check the database URL. Export requires local PostgreSQL.',
    )
  const target = url.host + url.pathname
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) })
  try {
    if (exporting) {
      const catalog = parseCatalog(await exportCatalog(db), cloud)
      writePrivate(file, catalog)
      console.log(
        `Exported ${catalog.categories.length} categories and ${catalog.products.length} active products.`,
      )
      return
    }
    console.log(`Target: ${target}`)
    const input: unknown = JSON.parse(readFileSync(file, 'utf8'))
    const backup = (snapshot: unknown) => {
      const path = file + '.before-' + Date.now() + '.json'
      writePrivate(path, snapshot)
      console.log('Saved catalog backup:', path)
    }
    const plan = await importCatalog(
      db,
      input,
      review ? { cloud, target, review, backup } : { cloud, target },
    )
    console.log(review ? 'Applied' : 'Dry run — no writes')
    for (const row of plan.categories) console.log('Add category:', row.slug)
    for (const row of plan.create)
      console.log('Add product:', row.categorySlug, row.name)
    for (const row of plan.update)
      console.log(
        'Update product:',
        row.id,
        row.name,
        'colors:',
        row.colors.join(', '),
        'replace equivalent images:',
        row.replaced.join(', ') || 'none',
      )
    console.log(
      `Categories to add: ${plan.categories.length}. Products to add: ${plan.create.length}. Products to update: ${plan.update.length}.`,
    )
    if (
      dryRun &&
      (plan.categories.length || plan.create.length || plan.update.length)
    )
      console.log('Review code:', plan.review)
  } finally {
    await db.$disconnect()
  }
}

// Driver messages can contain connection strings, SQL or input data.
function failureMessage(error: unknown) {
  if (error instanceof CatalogError) return error.message
  if (error instanceof SyntaxError)
    return 'Invalid JSON in the catalog file. Check the export.'
  const code =
    error instanceof Error && 'code' in error ? error.code : undefined
  switch (code) {
    case 'ENOENT':
      return 'Catalog file or directory not found. Check the absolute path.'
    case 'EEXIST':
      return 'File already exists. Choose a new filename.'
    case 'EACCES':
    case 'EPERM':
    case 'EROFS':
      return 'Catalog file access denied. Check the file and backup directory permissions.'
    case 'ENOSPC':
      return 'Insufficient disk space for the export or backup.'
    case 'P1000':
    case 'P1010':
    case '42501':
      return 'Database access denied. Check the database role, password and catalog permissions.'
    case 'P1001':
    case 'ENOTFOUND':
    case 'ECONNREFUSED':
      return 'Database connection failed. Check the database host and network.'
    case 'P1002':
    case 'P1008':
    case 'P2024':
    case 'ETIMEDOUT':
      return 'Database request timed out. Check connectivity and retry the dry run.'
    case 'P2028':
    case 'P2034':
    case '55P03':
      return 'Database transaction failed. Check for concurrent catalog changes and retry the dry run.'
  }
  if (typeof code === 'string' && /^P[0-9]{4}$/.test(code))
    return `Database operation failed (${code}). Check the connection and schema.`
  return 'Unexpected catalog transfer failure. Check the database and local files.'
}

void main().catch((error: unknown) => {
  console.error(failureMessage(error))
  if (process.argv[3] === '--apply')
    console.error(
      'Run --dry-run to check the current catalog before retrying --apply.',
    )
  process.exitCode = 1
})
