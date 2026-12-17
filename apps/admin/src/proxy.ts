import { NextResponse, type NextRequest } from 'next/server'

export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (pathname === '/sign-in' || pathname.startsWith('/sign-in/')) return

  // Only prefilter missing cookies. Store API validates the session and role.
  if (!request.cookies.get('admin_session')?.value) {
    return NextResponse.redirect(new URL('/sign-in', request.url))
  }

  // User management still depends on Clerk.
  if (pathname === '/users' || pathname.startsWith('/users/')) {
    return NextResponse.redirect(new URL('/account', request.url))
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
