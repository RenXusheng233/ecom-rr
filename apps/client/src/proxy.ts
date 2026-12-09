import { clerkMiddleware } from '@clerk/nextjs/server'
import {
  NextResponse,
  type NextFetchEvent,
  type NextRequest,
} from 'next/server'
import { isCatalogPreview } from './lib/catalog-api'

const clerkProxy = clerkMiddleware()
const accountRoutes = /^\/(?:orders|return|sign-in|sign-up|test)(?:\/|$)/

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  if (!isCatalogPreview) return clerkProxy(request, event)

  if (accountRoutes.test(request.nextUrl.pathname)) {
    return NextResponse.redirect(new URL('/products', request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes
    '/(api|trpc)(.*)',
    // Match account catch-all pages even when a URL ends like an asset.
    '/sign-in/:path*',
    '/sign-up/:path*',
  ],
}
