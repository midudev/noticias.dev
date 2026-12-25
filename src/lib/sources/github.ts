import { getCache } from '@vercel/functions'
import { parseFeed } from '@/lib/feed'
import { fetchJson, fetchText } from '@/lib/http'
import type { RepoInfo } from '@/lib/types'

const cache = getCache({ namespace: 'noticias' })
const TTL = 6 * 60 * 60

/** Rutas de github.com que no son repositorios */
const RESERVED = new Set([
  'about', 'apps', 'collections', 'customer-stories', 'enterprise', 'events', 'explore', 'features', 'login',
  'marketplace', 'orgs', 'pricing', 'readme', 'security', 'settings', 'site', 'sponsors', 'team', 'topics', 'trending',
])

/** https://github.com/ggml-org/llama.cpp/tree/master → ggml-org/llama.cpp */
export function repoSlug(url: string): string | null {
  const parsed = URL.parse(url)
  if (!parsed || parsed.hostname.replace(/^www\./, '') !== 'github.com') return null
  const [owner, name] = parsed.pathname.split('/').filter(Boolean)
  if (!owner || !name || RESERVED.has(owner.toLowerCase())) return null
  return `${owner}/${name.replace(/\.git$/, '')}`
}

/** "131k" → 131000: shields.io devuelve las cifras ya redondeadas */
const parseCompact = (text?: string) => {
  const match = text?.match(/^([\d.]+)\s*([kmb])?$/i)
  if (!match) return undefined
  const factor = { k: 1e3, m: 1e6, b: 1e9 }[match[2]?.toLowerCase() as 'k'] ?? 1
  return Math.round(Number(match[1]) * factor)
}

/** shields.io tiene su propio pool de tokens y caché: sirve de respaldo sin gastar nuestro límite */
const shield = (path: string) =>
  fetchJson<{ value?: string; name?: string; message?: string }>(`https://img.shields.io/github/${path}.json`, { timeout: 4000 })
    .then((badge) => (badge.message && badge.message !== 'invalid' && badge.message !== 'inaccessible' ? badge : undefined))
    .catch(() => undefined)

/** La página pública del repo incluye un bloque JSON con la descripción, las estrellas y los forks */
async function fromRepoPage(slug: string) {
  const html = await fetchText(`https://github.com/${slug}`, { timeout: 5000, browser: true })
  const about = html.match(/"sidebarAboutData":(\{.*?"forksCount":\d+)/)?.[1] ?? ''
  const number = (key: string) => Number(about.match(new RegExp(`"${key}":(\\d+)`))?.[1]) || undefined
  const description = about.match(/"description":"((?:[^"\\]|\\.)*)"/)?.[1]
  return {
    stars: number('stargazerCount'),
    forks: number('forksCount'),
    description: description ? JSON.parse(`"${description}"`) : undefined,
  }
}

/**
 * Sin la API de GitHub (60 peticiones por hora sin token, compartidas con toda la IP de Vercel) ni proxies
 * que también se agotan: página pública del repo, feed Atom de commits y shields.io como respaldo.
 */
async function fetchRepo(slug: string): Promise<RepoInfo> {
  const [page, language, release, commits] = await Promise.all([
    fromRepoPage(slug).catch(() => undefined),
    shield(`languages/top/${slug}`),
    shield(`v/release/${slug}`),
    fetchText(`https://github.com/${slug}/commits.atom`, { timeout: 4000 })
      .then((xml) =>
        parseFeed(xml)
          .slice(0, 3)
          .flatMap((entry) => (entry.publishedAt ? [{ message: entry.title.split('\n')[0].trim(), date: entry.publishedAt }] : [])),
      )
      .catch(() => []),
  ])

  // Solo si la página no se pudo leer se piden las cifras (redondeadas) a shields.io
  const [stars, forks] = page?.stars
    ? [undefined, undefined]
    : await Promise.all([shield(`stars/${slug}`), shield(`forks/${slug}`)])
  const starCount = page?.stars ?? parseCompact(stars?.message)
  if (starCount === undefined && commits.length === 0) throw new Error('no se pudo leer el repositorio')

  const [owner, name] = slug.split('/')
  return {
    slug,
    url: `https://github.com/${slug}`,
    owner,
    name,
    avatar: `https://github.com/${owner}.png?size=80`,
    description: page?.description,
    stars: starCount ?? 0,
    forks: page?.forks ?? parseCompact(forks?.message) ?? 0,
    language: language?.name,
    release: release?.message,
    commits,
  }
}

export async function getRepo(url: string): Promise<RepoInfo | undefined> {
  const slug = repoSlug(url)
  if (!slug) return undefined

  const key = `repo:v3:${slug.toLowerCase()}`
  // get() devuelve null si no hay entrada; '' significa que ya se buscó y falló
  const cached = (await cache.get(key).catch(() => null)) as RepoInfo | '' | null
  if (cached != null) return cached || undefined

  const repo = await fetchRepo(slug).catch((error) => {
    console.warn(`[github] ${slug}:`, String(error))
    return null
  })
  // Los que fallan también se guardan (vacíos) un rato para no insistir en cada refresco
  await cache.set(key, repo ?? '', { ttl: repo ? TTL : TTL / 6, tags: ['repos'] }).catch(() => {})
  return repo ?? undefined
}
