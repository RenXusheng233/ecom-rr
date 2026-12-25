import assert from 'node:assert/strict'
import test from 'node:test'
import { AuthError } from './auth-api'
import {
  credentialError,
  passwordChangeError,
  passwordResetError,
  recoveryError,
  requestError,
} from './account-form'

test('registration follows the shared username and password rules', () => {
  assert.ok(credentialError('root', 'abcdefgh', 'abcdefgh'))
  assert.ok(credentialError('shopper', 'short', 'short'))
  assert.ok(credentialError('shopper', 'abcdefgh', ''))
  assert.equal(credentialError(' Shopper ', 'abcdefgh', 'abcdefgh'), null)
  assert.equal(credentialError(' Shopper ', 'abcdefgh'), null)
})

test('login failures stay generic and registration conflicts offer a different username', () => {
  assert.match(
    requestError(new AuthError('INVALID_CREDENTIALS', 401)),
    /username or password/i,
  )
  assert.match(
    requestError(new AuthError('USERNAME_UNAVAILABLE', 409)),
    /another username/i,
  )
  assert.match(requestError(new AuthError('LIMIT', 429)), /later/)
  assert.doesNotMatch(
    requestError(new Error('private detail')),
    /private detail/,
  )
})

test('password changes require a valid current password and a different, confirmed new password', () => {
  assert.ok(passwordChangeError('short', 'newpassword', 'newpassword'))
  assert.ok(passwordChangeError('original', 'short', 'short'))
  assert.match(
    passwordChangeError('original', 'original', 'original') ?? '',
    /different/,
  )
  assert.match(
    passwordChangeError('original', 'newpassword', 'wrong') ?? '',
    /match/,
  )
  assert.equal(
    passwordChangeError('original', 'newpassword', 'newpassword'),
    null,
  )
})

test('reset validates the shared code formats and password confirmation', () => {
  const input = {
    username: ' Shopper ',
    recoveryCode: 'abcd'.repeat(8),
    newPassword: 'after123',
  }
  assert.equal(passwordResetError(input, input.newPassword), null)
  assert.equal(
    passwordResetError(
      { ...input, recoveryCode: Array(8).fill('ABCD').join('-') },
      input.newPassword,
    ),
    null,
  )
  assert.match(passwordResetError(input, 'wrong') ?? '', /match/)
  assert.match(
    passwordResetError({ ...input, newPassword: 'short' }, 'short') ?? '',
    /8–128/,
  )
  const invalid = recoveryError(new AuthError('INVALID_RECOVERY', 401))
  assert.equal(
    passwordResetError({ ...input, recoveryCode: 'bad' }, input.newPassword),
    invalid,
  )
  assert.equal(
    passwordResetError({ ...input, username: 'root' }, input.newPassword),
    invalid,
  )
})

test('recovery distinguishes throttling from an uncertain reset result', () => {
  assert.match(recoveryError(new AuthError('LIMIT', 429)), /later/)
  for (const error of [
    new TypeError('offline'),
    new AuthError('INVALID_RESPONSE'),
    new AuthError('UNKNOWN', 500),
  ]) {
    assert.match(recoveryError(error), /sign in with your new password/i)
  }
})
