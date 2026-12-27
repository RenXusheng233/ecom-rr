import type { MetadataRoute } from 'next'
import { storefrontOrigin } from '../lib/seo'

export default function robots(): MetadataRoute.Robots {
  // Let crawlers read the noindex directive on non-catalog pages.
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/api/' },
    sitemap: `${storefrontOrigin}/sitemap.xml`,
  }
}
