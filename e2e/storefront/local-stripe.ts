import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type BrowserContext, type Cookie } from '@playwright/test'
import { signIn } from './checkout-helpers'

// One login per suite and profile. Carts and checkout keys stay isolated per test.
export function usePaymentCustomer(suite: 'pay' | 'orders') {
  let cookies: Cookie[]
  test.beforeAll(async ({ request }, { project }) => {
    const profile = project.use.isMobile ? 'mobile' : 'desktop'
    await signIn({ request }, `e2e_${suite}_${profile}`)
    cookies = (await request.storageState()).cookies
  })

  test.beforeEach(async ({ context }) => {
    await context.addCookies(cookies)
    await installLocalStripe(context)
  })
}

// Playwright and Store API share only the disposable run directory, with no test HTTP routes.
export function setLocalStripeStatus(
  id: string,
  status: 'EXPIRED' | 'FAILED' | 'PROCESSING' | 'PAID',
) {
  if (!/^cs_test_e2e_[\da-f]{32}$/.test(id))
    throw new Error('Invalid local session')
  writeFileSync(join(process.env.E2E_DIR!, id), status, { flag: 'wx' })
}

async function installLocalStripe(context: BrowserContext) {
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
            const match = /^(cs_test_e2e_[\da-f]{32})_secret_(\d+)$/.exec(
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
                  confirm: async () => {
                    const { confirmLocalStripe } = window as Window & {
                      confirmLocalStripe?: (id: string) => Promise<void>
                    }
                    if (!confirmLocalStripe) {
                      return {
                        type: 'error',
                        error: {
                          message: 'Payment stopped by the local simulator.',
                        },
                      }
                    }
                    await confirmLocalStripe(match[1]!)
                    window.location.assign('/return?session_id=' + match[1])
                    return { type: 'success' }
                  },
                },
              }),
            }
          },
        }
      },
    })
  })
}
