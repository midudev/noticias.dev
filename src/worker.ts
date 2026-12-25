import astro from '@astrojs/cloudflare/entrypoints/server'
import { refreshHomeData } from './lib/data'

const CANONICAL_HOST = 'www.noticias.dev'

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (url.hostname === 'noticias.dev') {
      url.hostname = CANONICAL_HOST
      url.protocol = 'https:'
      return Response.redirect(url.href, 308)
    }

    const page = url.pathname === '/' || url.pathname === '/rss/feed.xml'
    if (page && request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
    }
    const result = await astro.fetch(request, env, ctx)
    const response = new Response(result.body, result)
    response.headers.set('X-Content-Type-Options', 'nosniff')
    response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
    if (url.hostname !== CANONICAL_HOST) response.headers.set('X-Robots-Tag', 'noindex')
    if (page && response.ok && !response.headers.has('Set-Cookie')) {
      response.headers.set('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=120')
    }
    return response
  },

  async scheduled() {
    await refreshHomeData()
  },
} satisfies ExportedHandler<Env>
