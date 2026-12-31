import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { avatarChoices, resolveAvatar } from '../../hooks/useAvatar'
import AvatarPicker from './AvatarPicker'

test('accepts only built-in avatars and defaults to the cat', () => {
  for (const { id } of avatarChoices) {
    assert.equal(resolveAvatar(id), id)
    assert.ok(
      existsSync(new URL(`../../../public/avatars/${id}.svg`, import.meta.url)),
    )
  }
  for (const value of [null, '', '../other', 'unknown', 'constructor']) {
    assert.equal(resolveAvatar(value), 'cat')
  }
})

test('renders one selected avatar and labeled choices without browser storage', () => {
  const html = renderToStaticMarkup(
    createElement(AvatarPicker, {
      accountId: 'test-account',
      username: 'River',
    }),
  )
  assert.match(html, /River/)
  assert.match(html, /Choose your avatar/)
  assert.equal(html.match(/type="radio"/g)?.length, avatarChoices.length)
  assert.equal(html.match(/checked=""/g)?.length, 1)
  for (const { label } of avatarChoices) assert.ok(html.includes(label))
})
