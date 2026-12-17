import assert from 'node:assert/strict'
import test from 'node:test'
import { NextRequest } from 'next/server'
import proxy from './proxy'

const origin = 'http://localhost:3001'

function visit(path: string, cookie = '', method = 'GET') {
  return proxy(new NextRequest(origin + path, { method, headers: { cookie } }))
}

test('public product images load without an Admin session', () => {
  for (const path of [
    '/products/6g.png',
    '/products/8b.png',
    '/products/1gr.png',
  ]) {
    assert.equal(visit(path), undefined, path)
    assert.equal(visit(path, '', 'HEAD'), undefined, path)
  }
})

test('the image exception keeps product pages and writes protected', () => {
  for (const path of [
    '/products',
    '/products/6g',
    '/products/6g.png/edit',
    '/products/export.png.csv',
    '/products/private/6g.png',
    '/users/6g.png',
  ]) {
    assert.equal(
      visit(path)?.headers.get('location'),
      origin + '/sign-in',
      path,
    )
  }
  assert.equal(
    visit('/products/6g.png', '', 'POST')?.headers.get('location'),
    origin + '/sign-in',
  )
})

test('a storefront cookie cannot open protected Admin routes', () => {
  for (const path of [
    '/',
    '/products',
    '/orders',
    '/users',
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

test('signed-in admins can open business pages and account details', () => {
  for (const path of [
    '/',
    '/products',
    '/categories',
    '/orders',
    '/payment-sync',
    '/account',
    '/users',
    '/users/example',
  ]) {
    assert.equal(visit(path, 'admin_session=example'), undefined, path)
  }
})
