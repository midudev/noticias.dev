import { fetchJson } from '@/lib/http'
import { safeWebUrl } from '@/lib/text'
import type { Post, PostImage, PostLink, PostSegment } from '@/lib/types'

const HANDLE = 'midu.dev'

interface Facet {
  index: { byteStart: number; byteEnd: number }
  features: Array<{ $type: string; uri?: string; did?: string; tag?: string }>
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** Los facets de Bluesky usan offsets en bytes UTF-8, no en caracteres. */
function segment(text: string, facets: Facet[] = []): PostSegment[] {
  const bytes = encoder.encode(text)
  const segments: PostSegment[] = []
  let cursor = 0

  for (const facet of [...facets].sort((a, b) => a.index.byteStart - b.index.byteStart)) {
    const { byteStart, byteEnd } = facet.index
    if (byteStart < cursor || byteEnd > bytes.length) continue

    const feature = facet.features[0]
    const href =
      safeWebUrl(feature?.uri) ??
      (feature?.did ? `https://bsky.app/profile/${feature.did}` : undefined) ??
      (feature?.tag ? `https://bsky.app/hashtag/${encodeURIComponent(feature.tag)}` : undefined)

    if (byteStart > cursor) segments.push({ text: decoder.decode(bytes.slice(cursor, byteStart)) })
    segments.push({ text: decoder.decode(bytes.slice(byteStart, byteEnd)), href })
    cursor = byteEnd
  }

  if (cursor < bytes.length) segments.push({ text: decoder.decode(bytes.slice(cursor)) })
  return segments
}

function readEmbed(embed: any): { link?: PostLink; image?: PostImage } {
  if (!embed) return {}
  switch (embed.$type) {
    case 'app.bsky.embed.external#view': {
      const { title, thumb } = embed.external ?? {}
      const uri = safeWebUrl(embed.external?.uri)
      if (!uri) return {}
      return { link: { url: uri, title: title || uri, domain: new URL(uri).hostname.replace(/^www\./, ''), thumbnail: safeWebUrl(thumb) } }
    }
    case 'app.bsky.embed.images#view': {
      const [first] = embed.images
      const src = safeWebUrl(first?.thumb)
      return src ? { image: { src, alt: first.alt ?? '' } } : {}
    }
    case 'app.bsky.embed.video#view': {
      const src = safeWebUrl(embed.thumbnail)
      return src ? { image: { src, alt: embed.alt ?? 'Vídeo' } } : {}
    }
    case 'app.bsky.embed.recordWithMedia#view':
      return readEmbed(embed.media)
    default:
      return {}
  }
}

export async function getBlueskyPosts(limit = 40): Promise<Post[]> {
  const { feed } = await fetchJson<{ feed: any[] }>(
    `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${HANDLE}&limit=40&filter=posts_no_replies`,
  )

  return feed
    .filter((item) => !item.reason && item.post.author.handle === HANDLE)
    .slice(0, limit)
    .map(({ post }) => {
      const { text, facets, createdAt } = post.record
      const rkey = post.uri.split('/').pop()
      return {
        id: post.cid,
        url: `https://bsky.app/profile/${HANDLE}/post/${rkey}`,
        text,
        segments: segment(text, facets),
        publishedAt: new Date(createdAt).toISOString(),
        likes: post.likeCount ?? 0,
        reposts: post.repostCount ?? 0,
        ...readEmbed(post.embed),
      }
    })
}

/** Enlaces que midu ha compartido: sirven para saber qué noticias ya ha contado. */
export function linksFrom(posts: Post[]): string[] {
  return posts.flatMap((post) => [
    ...post.segments.flatMap((s) => (s.href?.startsWith('http') ? [s.href] : [])),
    ...(post.link ? [post.link.url] : []),
  ])
}
