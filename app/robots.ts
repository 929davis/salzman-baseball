import type { MetadataRoute } from 'next'
import { PUBLIC_SITE_ENABLED } from '@/lib/siteFlags'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'

export default function robots(): MetadataRoute.Robots {
  // Public site is switched off (lib/siteFlags.ts): ask search engines to stay away entirely.
  if (!PUBLIC_SITE_ENABLED) return { rules: { userAgent: '*', disallow: '/' } }
  return {
    rules: { userAgent: '*', allow: '/' },
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}
