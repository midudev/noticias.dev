import { env } from 'cloudflare:workers'

/** Las URLs de un artículo pueden superar el límite de una clave de Workers KV. */
async function cacheKey(key: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `article:v1:${hex}`
}

export const cache = {
  async get(key: string) {
    return env.NEWS_CACHE.get(await cacheKey(key), 'json')
  },
  async set(key: string, value: unknown, { ttl }: { ttl: number }) {
    await env.NEWS_CACHE.put(await cacheKey(key), JSON.stringify(value), { expirationTtl: ttl })
  },
}
