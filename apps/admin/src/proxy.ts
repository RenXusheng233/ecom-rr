import { NextResponse, type NextRequest } from 'next/server'

export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (pathname === '/sign-in' || pathname.startsWith('/sign-in/')) return

  // The image optimizer reads public/products without the browser's session.
  if (
    (request.method === 'GET' || request.method === 'HEAD') &&
    /^\/products\/[\w-]+\.png$/.test(pathname)
  ) {
    return
  }

  // Only prefilter missing cookies. Store API validates the session and role.
  if (!request.cookies.get('admin_session')?.value) {
    return NextResponse.redirect(new URL('/sign-in', request.url))
  }
}

export const config = {
  matcher: [
    '/',
    '/account/:path*',
    '/categories/:path*',
    '/products/:path*',
    '/orders/:path*',
    '/payment-sync/:path*',
    '/users/:path*',
  ],
}
