import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BrowserContext } from '@playwright/test'

// Playwright and Store API share only the disposable run directory, with no test HTTP routes.
export function setLocalStripeStatus(
  id: string,
  status: 'EXPIRED' | 'FAILED' | 'PROCESSING',
) {
  if (!/^cs_test_e2e_[\da-f-]+$/.test(id))
    throw new Error('Invalid local session')
  writeFileSync(join(process.env.E2E_DIR!, id), status, { flag: 'wx' })
}

export async function installLocalStripe(context: BrowserContext) {
  await context.route(
    (url) => url.hostname !== '127.0.0.1',
    (route) => route.abort(),
  )
  // Keep the real React CheckoutProvider and replace only the browser SDK.
  await context.addInitScript(() => {
    function unsupported() {
      throw new Error('Unsupported local Stripe operation')
    }
    Object.assign(window, {
      Stripe(key: string) {
        if (key !== 'pk_test_e2e_placeholder') return unsupported()
        return {
          // React Stripe.js checks for these methods before accepting the instance.
          elements: unsupported,
          createToken: unsupported,
          createPaymentMethod: unsupported,
          confirmCardPayment: unsupported,
          initCheckout({ clientSecret }: { clientSecret: string }) {
            const match = /^(cs_test_e2e_[\da-f-]+)_secret_(\d+)$/.exec(
              clientSecret,
            )
            if (!match) return unsupported()
            const amount = '$' + (Number(match[2]) / 100).toFixed(2)
            return {
              on() {},
              createPaymentElement: () => ({
                mount(node: HTMLElement) {
                  node.textContent = 'Local payment simulator'
                },
              }),
              loadActions: async () => ({
                type: 'success',
                actions: {
                  getSession: () => ({
                    id: match[1],
                    total: { total: { amount } },
                  }),
                  confirm: async () => ({
                    type: 'error',
                    error: {
                      message: 'Payment stopped by the local simulator.',
                    },
                  }),
                },
              }),
            }
          },
        }
      },
    })
  })
}
