import { YOUTUBE_API_KEY } from 'astro:env/server'
import { parseFeed, textOf } from '@/lib/feed'
import { fetchJson, fetchText } from '@/lib/http'
import type { ShortClip, Video } from '@/lib/types'

const CHANNELS = [
  { id: 'UC8LeXCWOalN8SxlrPcG-PaQ', handle: 'midudev', name: 'midudev' },
  { id: 'UC3aj05GEEyzdOqYM5FLSFeg', handle: 'midulive', name: 'midulive' },
]

type Channel = (typeof CHANNELS)[number]

interface ChannelResult {
  videos: Video[]
  shorts: ShortClip[]
  via: string
}

const videoThumb = (id: string) => `https://i.ytimg.com/vi/${id}/hq720.jpg`
const shortThumb = (id: string) => `https://i.ytimg.com/vi/${id}/oar2.jpg`

const compact = new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 })

function formatDuration(iso: string) {
  const [, h = '0', m = '0', s = '0'] = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) ?? []
  const pad = (n: string) => n.padStart(2, '0')
  return Number(h) > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/* ------------------------------------------------------------------ */
/* 1. YouTube Data API (fechas exactas, duración y visitas)            */
/* ------------------------------------------------------------------ */

async function fromApi(channel: Channel, key: string): Promise<ChannelResult> {
  const base = channel.id.slice(2)
  const playlist = (prefix: string) =>
    fetchJson<any>(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=10&playlistId=${prefix}${base}&key=${key}`,
    )
      .then((data) => data.items ?? [])
      // UUSH devuelve 404 si el canal no tiene shorts
      .catch(() => [])

  const [longs, shorts] = await Promise.all([playlist('UULF'), playlist('UUSH')])

  const ids = longs.map((item: any) => item.contentDetails.videoId).join(',')
  const details = ids
    ? await fetchJson<any>(
        `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,statistics&id=${ids}&key=${key}`,
      )
    : { items: [] }
  const byId = new Map<string, any>(details.items.map((item: any) => [item.id, item]))

  return {
    via: 'API',
    videos: longs.map((item: any) => {
      const id = item.contentDetails.videoId
      const extra = byId.get(id)
      return {
        id,
        title: item.snippet.title,
        url: `https://www.youtube.com/watch?v=${id}`,
        thumbnail: videoThumb(id),
        channel: channel.name,
        publishedAt: item.contentDetails.videoPublishedAt ?? item.snippet.publishedAt,
        duration: extra ? formatDuration(extra.contentDetails.duration) : undefined,
        views: extra ? compact.format(Number(extra.statistics.viewCount)) : undefined,
      }
    }),
    shorts: shorts.map((item: any) => {
      const id = item.contentDetails.videoId
      return {
        id,
        title: item.snippet.title,
        url: `https://www.youtube.com/shorts/${id}`,
        thumbnail: shortThumb(id),
        platform: 'youtube',
        publishedAt: item.contentDetails.videoPublishedAt ?? item.snippet.publishedAt,
      }
    }),
  }
}

/* ------------------------------------------------------------------ */
/* 2. RSS del canal (gratis, pero YouTube a veces responde 404)        */
/* ------------------------------------------------------------------ */

async function fromRss(channel: Channel): Promise<ChannelResult> {
  const xml = await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${channel.id}`, {
    timeout: 5000,
  })
  const entries = parseFeed(xml)
  if (entries.length === 0) throw new Error('RSS vacío')

  const videos: Video[] = []
  const shorts: ShortClip[] = []

  for (const entry of entries) {
    const id = textOf(entry.raw['yt:videoId'])
    const title = textOf(entry.raw['media:group']?.['media:title']) || entry.title
    if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) continue
    if (entry.url.includes('/shorts/')) {
      shorts.push({ id, title, url: `https://www.youtube.com/shorts/${id}`, thumbnail: shortThumb(id), platform: 'youtube', publishedAt: entry.publishedAt })
    } else {
      const views = Number(entry.raw['media:group']?.['media:community']?.['media:statistics']?.['@_views'])
      videos.push({
        id,
        title,
        url: `https://www.youtube.com/watch?v=${id}`,
        thumbnail: videoThumb(id),
        channel: channel.name,
        publishedAt: entry.publishedAt,
        views: views ? compact.format(views) : undefined,
      })
    }
  }

  return { via: 'RSS', videos, shorts }
}

/* ------------------------------------------------------------------ */
/* 3. Página pública del canal (último recurso, fechas aproximadas)    */
/* ------------------------------------------------------------------ */

const UNIT_MS: Record<string, number> = {
  segundo: 1e3,
  minuto: 6e4,
  min: 6e4,
  hora: 36e5,
  h: 36e5,
  día: 864e5,
  dia: 864e5,
  semana: 6048e5,
  mes: 2592e6,
  año: 31536e6,
}

/** "hace 12 h" → fecha ISO aproximada */
function parseRelative(text: string, now = Date.now()): string | undefined {
  const match = text.match(/hace (\d+)\s*(segundo|minuto|min|hora|h|día|dia|semana|mes|año)/i)
  if (!match) return undefined
  const unit = UNIT_MS[match[2].toLowerCase()]
  return new Date(now - Number(match[1]) * unit).toISOString()
}

function initialData(html: string) {
  const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/s)
  if (!match) throw new Error('No se encontró ytInitialData')
  return JSON.parse(match[1])
}

function collect(node: any, key: string, out: any[] = []) {
  if (Array.isArray(node)) node.forEach((child) => collect(child, key, out))
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === key) out.push(v)
      else collect(v, key, out)
    }
  }
  return out
}

const channelPage = (channel: Channel, tab: string) =>
  fetchText(`https://www.youtube.com/@${channel.handle}/${tab}`, {
    browser: true,
    headers: { cookie: 'SOCS=CAI' },
  }).then(initialData)

/** La miniatura animada (WebP firmado) que YouTube enseña al pasar el ratón por un vídeo */
const animatedThumb = (lockup: any): string | undefined =>
  JSON.stringify(lockup.contentImage ?? {}).match(/"(https:\/\/i\.ytimg\.com\/an_webp\/[^"]+)"/)?.[1]

/** Solo las miniaturas animadas: el RSS y la API no las incluyen */
async function animatedPreviews(channel: Channel): Promise<Map<string, string>> {
  const data = await channelPage(channel, 'videos')
  const previews = new Map<string, string>()
  for (const lockup of collect(data, 'lockupViewModel')) {
    const preview = animatedThumb(lockup)
    if (lockup.contentId && preview) previews.set(lockup.contentId, preview)
  }
  return previews
}

async function fromPage(channel: Channel): Promise<ChannelResult> {
  const [videosData, shortsData] = await Promise.all([
    channelPage(channel, 'videos'),
    channelPage(channel, 'shorts').catch(() => ({})),
  ])

  const videos: Video[] = collect(videosData, 'lockupViewModel')
    .filter((lockup) => lockup.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO')
    .slice(0, 10)
    .map((lockup) => {
      const id: string = lockup.contentId
      const meta = lockup.metadata?.lockupMetadataViewModel
      const parts = collect(meta, 'metadataParts').flat()
      const texts: string[] = parts.map((part: any) => part.text?.content ?? '')
      const badge = collect(lockup.contentImage, 'thumbnailBadgeViewModel')[0]?.text
      return {
        id,
        title: meta?.title?.content ?? '',
        url: `https://www.youtube.com/watch?v=${id}`,
        thumbnail: videoThumb(id),
        preview: animatedThumb(lockup),
        channel: channel.name,
        publishedAt: texts.map((t) => parseRelative(t)).find(Boolean),
        duration: badge && /^\d+:\d+/.test(badge) ? badge : undefined,
        views: texts[0]?.replace(/\s*visualizaciones?/, ''),
      }
    })

  const shorts: ShortClip[] = collect(shortsData, 'shortsLockupViewModel')
    .slice(0, 10)
    .map((lockup) => {
      const id: string = lockup.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId
      const title: string = lockup.overlayMetadata?.primaryText?.content ?? ''
      return {
        id,
        title: title.split('\n')[0],
        url: `https://www.youtube.com/shorts/${id}`,
        thumbnail: shortThumb(id),
        platform: 'youtube' as const,
      }
    })
    .filter((short) => short.id)

  return { via: 'web', videos, shorts }
}

async function fetchChannel(channel: Channel): Promise<ChannelResult> {
  const strategies: Array<() => Promise<ChannelResult>> = []
  if (YOUTUBE_API_KEY) strategies.push(() => fromApi(channel, YOUTUBE_API_KEY!))
  strategies.push(() => fromRss(channel), () => fromPage(channel))

  let lastError: unknown
  for (const strategy of strategies) {
    try {
      return await strategy()
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

const byDateDesc = (a: { publishedAt?: string }, b: { publishedAt?: string }) =>
  (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')

async function fetchChannelWithPreviews(channel: Channel): Promise<ChannelResult> {
  const [result, previews] = await Promise.all([
    fetchChannel(channel),
    animatedPreviews(channel).catch(() => new Map<string, string>()),
  ])
  return { ...result, videos: result.videos.map((video) => ({ ...video, preview: video.preview ?? previews.get(video.id) })) }
}

export async function getYouTube() {
  const results = await Promise.allSettled(CHANNELS.map(fetchChannelWithPreviews))
  const ok = results.filter((r): r is PromiseFulfilledResult<ChannelResult> => r.status === 'fulfilled')

  for (const result of results) {
    if (result.status === 'rejected') console.warn('[youtube]', String(result.reason))
  }
  if (ok.length === 0) throw new Error('Ningún canal de YouTube respondió')

  return {
    videos: ok.flatMap((r) => r.value.videos).sort(byDateDesc),
    shorts: ok.flatMap((r) => r.value.shorts).sort(byDateDesc),
    via: [...new Set(ok.map((r) => r.value.via))].join(' + '),
  }
}
