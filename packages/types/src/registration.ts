import { z } from 'zod'

export const accountUsername = z
  .string()
  .trim()
  .refine((value) => /^[A-Za-z0-9_-]{4,30}$/.test(value))
  .toLowerCase()
  .refine((value) => !['admin', 'root', 'system'].includes(value))

const accountPassword = z
  .string()
  .max(256)
  .refine((value) => {
    const length = Array.from(value).length
    return (
      length >= 8 &&
      length <= 128 &&
      value.trim() !== '' &&
      !/\p{Surrogate}/u.test(value)
    )
  })

export const registrationSchema = z.strictObject({
  username: accountUsername,
  password: accountPassword,
})

export const passwordChangeSchema = z
  .strictObject({
    currentPassword: accountPassword,
    newPassword: accountPassword,
  })
  .refine(({ currentPassword, newPassword }) => currentPassword !== newPassword)

export const regenerateRecoveryCodeSchema = z.strictObject({
  currentPassword: accountPassword,
})

export const passwordResetSchema = z.strictObject({
  username: accountUsername,
  recoveryCode: z
    .string()
    .trim()
    .refine((value) =>
      /^(?:[a-f0-9]{32}|(?:[a-f0-9]{4}-){7}[a-f0-9]{4})$/i.test(value),
    ),
  newPassword: accountPassword,
})
