import { z } from 'zod'

export const accountEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email())

export const registrationSchema = z.strictObject({
  email: accountEmail,
  password: z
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
    }),
})
