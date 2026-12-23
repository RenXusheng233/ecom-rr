import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import test from 'node:test'

for (const entry of ['store', 'stripe-events']) {
  test(`${entry} loads without require(ESM) or TypeScript support`, () => {
    // Run the deployed entry point in plain Node, outside the tsx test loader.
    const result = spawnSync(
      process.execPath,
      [
        '--no-experimental-require-module',
        '--no-experimental-strip-types',
        '-e',
        "require('node:assert/strict').equal(typeof require(process.argv[1]), 'function')",
        resolve(__dirname, `../api/${entry}.js`),
      ],
      {
        env: { VERCEL: '1', VERCEL_REGION: 'sin1' },
        encoding: 'utf8',
        timeout: 15_000,
      },
    )
    assert.ifError(result.error)
    assert.equal(result.status, 0, result.stderr)
  })
}
