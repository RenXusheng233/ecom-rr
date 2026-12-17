import assert from 'node:assert/strict'
import test from 'node:test'
import { NextRequest } from 'next/server'
import proxy from './proxy'

const origin = 'http://localhost:3001'

function visit(path: string, cookie = '') {
  return proxy(new NextRequest(origin + path, { headers: { cookie } }))
}

test('a storefront cookie cannot open protected Admin routes', () => {
  for (const path of [
    '/',
    '/products',
    '/orders',
    '/users/example',
    '/account',
  ]) {
    const result = visit(path, 'store_session=example')
    assert.equal(result?.headers.get('location'), origin + '/sign-in', path)
  }
})

test('the account page can check an Admin cookie with Store API', () => {
  assert.equal(visit('/account', 'admin_session=example'), undefined)
})

test('an expired cookie cannot trap the sign-in page in a redirect loop', () => {
  assert.equal(
    visit('/sign-in?reason=expired', 'admin_session=expired'),
    undefined,
  )
})

test('signed-in admins can open migrated pages while Clerk user pages stay isolated', () => {
  for (const path of [
    '/',
    '/products',
    '/categories',
    '/orders',
    '/payment-sync',
    '/account',
  ]) {
    assert.equal(visit(path, 'admin_session=example'), undefined, path)
  }
  for (const path of ['/users', '/users/example']) {
    assert.equal(
      visit(path, 'admin_session=example')?.headers.get('location'),
      origin + '/account',
    )
  }
})
