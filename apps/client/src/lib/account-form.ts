import {
  accountUsername,
  passwordChangeSchema,
  passwordResetSchema,
  registrationSchema,
} from '@repo/types/registration'
import { AuthError } from './auth-api'

export function credentialError(
  username: string,
  password: string,
  confirmation?: string,
) {
  if (!registrationSchema.safeParse({ username, password }).success) {
    if (confirmation === undefined) return 'Incorrect username or password.'
    return accountUsername.safeParse(username).success
      ? 'Use 8–128 characters, including at least one non-space character.'
      : 'Choose a different username with 4–30 letters, numbers, underscores or hyphens.'
  }
  if (confirmation !== undefined && confirmation !== password)
    return 'Passwords do not match.'
  return null
}

export function requestError(error: unknown) {
  if (error instanceof AuthError) {
    if (error.status === 429)
      return 'Too many attempts. Please try again later.'
    if (error.code === 'USERNAME_UNAVAILABLE')
      return 'That name is taken. Try another username.'
    if (error.code === 'INVALID_CREDENTIALS')
      return 'Incorrect username or password.'
  }
  return 'We couldn’t confirm your request. Please check your connection and try again.'
}

export function passwordChangeError(
  currentPassword: string,
  newPassword: string,
  confirmation: string,
) {
  if (currentPassword === newPassword)
    return 'Choose a different password from your current one.'
  if (!passwordChangeSchema.safeParse({ currentPassword, newPassword }).success)
    return 'Both passwords must contain 8–128 characters and at least one non-space character.'
  if (newPassword !== confirmation) return 'Passwords do not match.'
  return null
}

const invalidRecovery =
  'Check your username and recovery code. Use the most recent code you saved.'

export function passwordResetError(
  input: { username: string; recoveryCode: string; newPassword: string },
  confirmation: string,
) {
  if (
    !passwordResetSchema.shape.newPassword.safeParse(input.newPassword).success
  )
    return 'Use 8–128 characters, including at least one non-space character.'
  if (input.newPassword !== confirmation) return 'Passwords do not match.'
  return passwordResetSchema.safeParse(input).success ? null : invalidRecovery
}

export function recoveryError(error: unknown) {
  if (error instanceof AuthError) {
    if (error.status === 429) return requestError(error)
    if (
      error.code === 'INVALID_RECOVERY' ||
      error.code === 'INVALID_RECOVERY_REQUEST'
    )
      return invalidRecovery
  }
  return 'We couldn’t confirm the reset. Try to sign in with your new password. If it works, replace your recovery code in My account.'
}
