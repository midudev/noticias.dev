import { parseFeed, summaryOf } from '@/lib/feed'
import { fetchJson, fetchText } from '@/lib/http'
import { normalizeUrl, safeWebUrl, similarTitles } from '@/lib/text'
import type { NewsCategory, NewsItem } from '@/lib/types'

const HOUR = 36e5

/**
 * Blogs oficiales y medios de referencia. `weight` es la relevancia base de una entrada
 * nueva: los anuncios de quien hace la herramienta pesan más que la cobertura de terceros.
 */
const FEEDS: Array<{ name: string; url: string; category: NewsCategory; weight: number }> = [
  { name: 'OpenAI', url: 'https://openai.com/news/rss.xml', category: 'ia', weight: 55 },
  { name: 'Google DeepMind', url: 'https://deepmind.google/blog/rss.xml', category: 'ia', weight: 50 },
  { name: 'Google', url: 'https://blog.google/technology/ai/rss/', category: 'ia', weight: 40 },
  { name: 'Hugging Face', url: 'https://huggingface.co/blog/feed.xml', category: 'ia', weight: 35 },
  { name: 'Simon Willison', url: 'https://simonwillison.net/atom/entries/', category: 'ia', weight: 35 },
  { name: 'The Verge', url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', category: 'ia', weight: 32 },
  { name: 'TechCrunch', url: 'https://techcrunch.com/category/artificial-intelligence/feed/', category: 'ia', weight: 30 },
  { name: 'Ars Technica', url: 'https://arstechnica.com/ai/feed/', category: 'ia', weight: 30 },
  { name: 'React', url: 'https://react.dev/rss.xml', category: 'dev', weight: 55 },
  { name: 'TypeScript', url: 'https://devblogs.microsoft.com/typescript/feed/', category: 'dev', weight: 55 },
  { name: 'Node.js', url: 'https://nodejs.org/en/feed/blog.xml', category: 'dev', weight: 45 },
  { name: 'GitHub', url: 'https://github.blog/feed/', category: 'dev', weight: 40 },
  { name: 'Chrome for Developers', url: 'https://developer.chrome.com/static/blog/feed.xml', category: 'dev', weight: 40 },
  { name: 'WebKit', url: 'https://webkit.org/feed/', category: 'dev', weight: 40 },
  { name: 'VS Code', url: 'https://code.visualstudio.com/feed.xml', category: 'dev', weight: 40 },
  { name: 'Astro', url: 'https://astro.build/rss.xml', category: 'dev', weight: 40 },
  { name: 'Bun', url: 'https://bun.com/rss.xml', category: 'dev', weight: 40 },
  { name: 'web.dev', url: 'https://web.dev/static/blog/feed.xml', category: 'dev', weight: 35 },
  { name: 'Deno', url: 'https://deno.com/feed', category: 'dev', weight: 35 },
  { name: 'Rust', url: 'https://blog.rust-lang.org/feed.xml', category: 'dev', weight: 35 },
  { name: 'Vercel', url: 'https://vercel.com/atom', category: 'dev', weight: 30 },
  { name: 'Cloudflare', url: 'https://blog.cloudflare.com/rss/', category: 'dev', weight: 25 },
]

export const editorialOrigins = new Set(FEEDS.map((feed) => new URL(feed.url).origin))

const AI_TERMS =
  /\b(ai|ia|llms?|gpt[\w.-]*|chatgpt|openai|anthropic|claude|gemini|deepmind|mistral|llama|deepseek|qwen|grok|copilot|cursor|agents?|agentic|mcp|transformers?|neural|diffusion|inference|fine-?tun\w*|embeddings?|rag|prompts?|machine learning|models?|nvidia|gpus?)\b/i
const DEV_TERMS =
  /\b(javascript|typescript|node(\.js)?|deno|bun|react|vue|svelte|angular|astro|next\.js|vite|css|html|wasm|webassembly|rust|golang|go \d|python|java|kotlin|swift|c\+\+|zig|ruby|php|elixir|haskell|ocaml|sql|postgres(ql)?|sqlite|mysql|redis|database|linux|kernel|git|github|gitlab|docker|kubernetes|api|compiler|programming|programmer|developers?|open[- ]source|framework|library|browser|chrome|firefox|safari|webkit|http|tls|vulnerability|cve|exploit|terminal|vim|emacs|vs ?code|ide|algorithm|software|coding|frontend|backend|cloudflare|aws|vercel|serverless|show hn)\b/i

/** Las noticias generalistas de Hacker News o Lobsters se descartan. */
function classify(title: string, url: string): NewsCategory | null {
  const text = `${title} ${URL.parse(url)?.hostname ?? ''}`
  if (AI_TERMS.test(text)) return 'ia'
  if (DEV_TERMS.test(text)) return 'dev'
  return null
}

/** Pierde la mitad de su relevancia cada ~30 horas. */
const decay = (publishedAt: string, now: number) => 1 / (1 + (now - Date.parse(publishedAt)) / (30 * HOUR))

const ANNOUNCEMENT = /\b(introducing|announc\w+|launch\w*|releas\w+|now available|generally available|ga\b|v?\d+\.\d+)/i

async function hackerNews(now: number): Promise<NewsItem[]> {
  const params = new URLSearchParams({
    tags: 'story',
    numericFilters: `created_at_i>${Math.floor((now - 48 * HOUR) / 1000)},points>=120`,
    hitsPerPage: '80',
    attributesToRetrieve: 'title,url,points,num_comments,created_at',
  })
  const { hits } = await fetchJson<{ hits: any[] }>(`https://hn.algolia.com/api/v1/search?${params}`)

  return hits.flatMap((hit) => {
    if (!hit.url) return []
    const category = classify(hit.title, hit.url)
    if (!category) return []
    const points = hit.points as number
    return [
      {
        id: `hn-${hit.objectID}`,
        title: hit.title,
        url: hit.url,
        source: 'Hacker News',
        publishedAt: new Date(hit.created_at).toISOString(),
        category,
        // 150 puntos ≈ 40, 400 ≈ 75, 1000+ = 100
        score: Math.min(100, 25 * Math.log2(points / 50)) * decay(hit.created_at, now),
        discussionUrl: `https://news.ycombinator.com/item?id=${hit.objectID}`,
        points,
      },
    ]
  })
}

async function lobsters(now: number): Promise<NewsItem[]> {
  const stories = await fetchJson<any[]>('https://lobste.rs/hottest.json')
  return stories.flatMap((story) => {
    if (!story.url || now - Date.parse(story.created_at) > 48 * HOUR) return []
    const category = classify(`${story.title} ${story.tags.join(' ')}`, story.url) ?? 'dev'
    return [
      {
        id: `lobsters-${story.short_id}`,
        title: story.title,
        url: story.url,
        source: 'Lobsters',
        publishedAt: new Date(story.created_at).toISOString(),
        category,
        score: Math.min(80, 20 * Math.log2(story.score / 10)) * decay(story.created_at, now),
        discussionUrl: story.comments_url,
        points: story.score,
      },
    ]
  })
}

async function feeds(now: number): Promise<NewsItem[]> {
  const results = await Promise.allSettled(
    FEEDS.map(async (feed) => {
      const entries = parseFeed(await fetchText(feed.url, { timeout: 6000 }))
      return entries.flatMap((entry): NewsItem[] => {
        if (!entry.publishedAt || !entry.url || !entry.title) return []
        const age = now - Date.parse(entry.publishedAt)
        // fuera de ventana o con fecha futura (notas de versión programadas)
        if (age > 4 * 24 * HOUR || age < -HOUR) return []
        const boost = ANNOUNCEMENT.test(entry.title) ? 15 : 0
        return [
          {
            id: `${feed.name}-${entry.id}`,
            title: entry.title,
            url: entry.url,
            source: feed.name,
            publishedAt: entry.publishedAt,
            category: feed.category,
            score: (feed.weight + boost) * decay(entry.publishedAt, now),
            description: summaryOf(entry.raw),
          },
        ]
      })
    }),
  )

  results.forEach((result, i) => {
    if (result.status === 'rejected') console.warn(`[news] ${FEEDS[i].name}:`, String(result.reason))
  })
  return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
}

/**
 * Junta todas las fuentes y fusiona duplicados por URL. Si un post oficial también
 * está en Hacker News se queda con la fuente original y suma la conversación.
 */
export async function getNewsCandidates(): Promise<{ items: NewsItem[]; failed: string[] }> {
  const now = Date.now()
  const sources = [
    ['Hacker News', hackerNews(now)],
    ['Lobsters', lobsters(now)],
    ['Blogs', feeds(now)],
  ] as const

  const settled = await Promise.allSettled(sources.map(([, promise]) => promise))
  const failed: string[] = []
  const all: NewsItem[] = []
  settled.forEach((result, i) => {
    if (result.status === 'fulfilled') all.push(...result.value)
    else {
      failed.push(sources[i][0])
      console.warn(`[news] ${sources[i][0]}:`, String(result.reason))
    }
  })

  const byUrl = new Map<string, NewsItem>()
  for (const candidate of all) {
    const url = safeWebUrl(candidate.url)
    if (!url) continue
    const discussionUrl = safeWebUrl(candidate.discussionUrl)
    const item = { ...candidate, url, discussionUrl, points: discussionUrl ? candidate.points : undefined }
    const key = normalizeUrl(item.url)
    const existing = byUrl.get(key)
    if (!existing) {
      byUrl.set(key, item)
      continue
    }
    const [official, aggregator] = existing.discussionUrl ? [item, existing] : [existing, item]
    byUrl.set(key, {
      ...official,
      score: Math.max(existing.score, item.score) + 10,
      discussionUrl: official.discussionUrl ?? aggregator.discussionUrl,
      points: official.points ?? aggregator.points,
    })
  }

  // Mismo tema contado por varias fuentes: se queda la más relevante y gana un extra
  const merged: NewsItem[] = []
  for (const item of [...byUrl.values()].sort((a, b) => b.score - a.score)) {
    const twin = merged.find((kept) => similarTitles(kept.title, item.title))
    if (!twin) merged.push(item)
    else {
      twin.score += 5
      twin.discussionUrl ??= item.discussionUrl
      twin.points ??= item.points
    }
  }

  return { items: merged.sort((a, b) => b.score - a.score), failed }
}
