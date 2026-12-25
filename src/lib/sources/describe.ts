import { getCache } from '@vercel/functions'
import { fetchText } from '@/lib/http'
import { canReadArticle, normalizeUrl } from '@/lib/text'
import { editorialOrigins } from './news'
import type { NewsItem } from '@/lib/types'

const cache = getCache({ namespace: 'noticias' })
const TTL = 3 * 24 * 60 * 60

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

const decode = (text: string) =>
  text.replace(/&(#x?[\da-f]+|\w+);/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10)
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    return ENTITIES[entity.toLowerCase()] ?? match
  })

function metaDescription(html: string): string | undefined {
  const head = html.slice(0, 120_000)
  for (const name of ['og:description', 'twitter:description', 'description']) {
    const match =
      head.match(new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]+content=["']([^"']+)["']`, 'i')) ??
      head.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${name}["']`, 'i'))
    if (match) return decode(match[1]).replace(/\s+/g, ' ').trim().slice(0, 320)
  }
}

/**
 * Completa la entradilla de las noticias que no la traen (las de Hacker News, por ejemplo)
 * leyendo las metaetiquetas del artículo. Sin ella, la IA solo vería el titular.
 */
export async function withDescriptions(items: NewsItem[]): Promise<NewsItem[]> {
  return Promise.all(
    items.map(async (item) => {
      if (item.description || !canReadArticle(item.url, editorialOrigins)) return item
      const key = `desc:v1:${normalizeUrl(item.url)}`
      try {
        // get() devuelve null si no hay entrada; '' significa que ya se buscó y no había
        const cached = (await cache.get(key)) as string | null
        if (cached != null) return { ...item, description: cached || undefined }
        const description = metaDescription(await fetchText(item.url, { timeout: 4000, browser: true, redirect: 'error' })) ?? ''
        await cache.set(key, description, { ttl: TTL, tags: ['descriptions'] })
        return { ...item, description: description || undefined }
      } catch {
        return item
      }
    }),
  )
}
