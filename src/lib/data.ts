import { curateNews, type MiduContent } from '@/lib/curate'
import { getBlueskyPosts, linksFrom } from '@/lib/sources/bluesky'
import { getRepo, repoSlug } from '@/lib/sources/github'
import { getInstagramReels } from '@/lib/sources/instagram'
import { getNewsCandidates } from '@/lib/sources/news'
import { getYouTube } from '@/lib/sources/youtube'
import type { HomeData, ShortClip, SourceStatus } from '@/lib/types'

const TTL = 10 * 60 * 1000

let cache: { at: number; promise: Promise<HomeData> } | undefined

/**
 * La portada y el RSS comparten estos datos. En Vercel cada ruta ya se cachea con ISR;
 * esta caché en memoria evita repetir las peticiones (y la llamada a la IA) entre ambas.
 */
export function getHomeData(): Promise<HomeData> {
  if (cache && Date.now() - cache.at < TTL) return cache.promise
  const promise = load().catch((error) => {
    cache = undefined
    throw error
  })
  cache = { at: Date.now(), promise }
  return promise
}

const settle = async <T>(name: string, task: () => Promise<T>) => {
  try {
    return { name, value: await task() }
  } catch (error) {
    console.warn(`[${name}]`, error instanceof Error ? error.name : 'Error')
    return { name, value: undefined }
  }
}

async function load(): Promise<HomeData> {
  const [youtube, reels, posts, candidates] = await Promise.all([
    settle('YouTube', getYouTube),
    settle('Instagram', getInstagramReels),
    settle('Bluesky', () => getBlueskyPosts()),
    settle('Noticias', getNewsCandidates),
  ])

  const videos = youtube.value?.videos ?? []
  const shorts: ShortClip[] = [...(reels.value ?? []), ...(youtube.value?.shorts ?? [])].map((clip) => ({
    ...clip,
    // los títulos de shorts y reels son el caption entero: la primera línea es el gancho
    title: clip.title.split('\n').find((line) => line.trim())?.trim() ?? '',
  }))
  const allPosts = posts.value ?? []

  // Instagram y YouTube Shorts suelen llevar el mismo clip: si comparten título, queda uno
  const seen = new Set<string>()
  const uniqueShorts = shorts
    .sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''))
    .filter((clip) => {
      const key = clip.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 40)
      if (key && seen.has(key)) return false
      seen.add(key)
      return true
    })

  const content: MiduContent[] = [
    ...videos.map((v) => ({ kind: 'vídeo', text: v.title, publishedAt: v.publishedAt, urls: [v.url] })),
    ...uniqueShorts.map((s) => ({ kind: s.platform === 'instagram' ? 'reel' : 'short', text: s.title, publishedAt: s.publishedAt })),
    ...allPosts.map((p) => ({
      kind: 'post',
      text: [p.text, p.link?.title, p.image?.alt].filter(Boolean).join(' — '),
      publishedAt: p.publishedAt,
      urls: linksFrom([p]),
    })),
  ]

  const curated = await curateNews(candidates.value?.items ?? [], content)
  const { curatedWithAI } = curated

  // Los enlaces a repositorios de GitHub se muestran con su ficha: estrellas, lenguaje y actividad
  const [news, postsWithRepos] = await Promise.all([
    Promise.all(curated.news.map(async (item) => ({ ...item, repo: await getRepo(item.url) }))),
    Promise.all(
      allPosts.map(async (post) => {
        const url = linksFrom([post]).find((link) => repoSlug(link))
        return url ? { ...post, repo: await getRepo(url) } : post
      }),
    ),
  ])

  const sources: SourceStatus[] = [
    { name: 'YouTube', ok: Boolean(youtube.value), count: videos.length, via: youtube.value?.via },
    { name: 'Instagram', ok: Boolean(reels.value), count: reels.value?.length ?? 0, via: reels.value ? 'API' : 'sin token' },
    { name: 'Bluesky', ok: Boolean(posts.value), count: allPosts.length },
    { name: 'Noticias', ok: Boolean(candidates.value), count: candidates.value?.items.length ?? 0 },
  ]

  return {
    generatedAt: new Date().toISOString(),
    videos,
    shorts: uniqueShorts,
    posts: postsWithRepos,
    news,
    curatedWithAI,
    sources,
  }
}
