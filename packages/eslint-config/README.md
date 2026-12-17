# `@repo/eslint-config`

Shared ESLint configurations for this workspace. Both [Admin](../../apps/admin/eslint.config.js) and the [storefront](../../apps/client/eslint.config.js) use `nextJsConfig`.

| Import                                                    | Named export   |
| --------------------------------------------------------- | -------------- |
| [`@repo/eslint-config/base`](base.js)                     | `config`       |
| [`@repo/eslint-config/next-js`](next.js)                  | `nextJsConfig` |
| [`@repo/eslint-config/react-internal`](react-internal.js) | `config`       |

Run `pnpm lint` from the repository root, or use `pnpm --filter admin lint` or `pnpm --filter client lint` for a single app.
