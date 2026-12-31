import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ProductImageField from './ProductImageField'

function render(
  overrides: Partial<ComponentProps<typeof ProductImageField>> = {},
) {
  return renderToStaticMarkup(
    createElement(ProductImageField, {
      color: 'green',
      hasImage: false,
      disabled: false,
      uploading: false,
      onUpload: () => {},
      ...overrides,
    }),
  )
}

test('explains which product color needs an image and disables input while uploading', () => {
  assert.match(render(), /Image for green/)
  assert.match(render(), /Choose image/)
  assert.match(render(), /Required/)
  const pending = render({ uploading: true, feedback: { error: 'Failed' } })
  assert.match(pending, /Uploading/)
  assert.match(pending, /disabled=""/)
  assert.doesNotMatch(pending, /Failed/)
})

test('distinguishes a saved image from a new upload', () => {
  assert.match(render({ hasImage: true }), /Current image/)
  const uploaded = render({ hasImage: true, feedback: { name: 'tee.png' } })
  assert.match(uploaded, /Replace image/)
  assert.match(uploaded, /Uploaded.*tee.png/)
})

test('a failed replacement identifies the retained image without announcing success', () => {
  const failure = { error: 'Upload failed.' }
  const retry = render({
    hasImage: true,
    feedback: { ...failure, name: 'tee.png' },
  })
  assert.match(retry, /Upload failed.*Keeping.*tee.png/)
  assert.doesNotMatch(retry, /Uploaded/)
  assert.match(
    render({ hasImage: true, feedback: failure }),
    /Current image kept/,
  )
  assert.doesNotMatch(render({ feedback: failure }), /kept|Keeping/)
})
