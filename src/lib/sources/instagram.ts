import { INSTAGRAM_ACCESS_TOKEN } from 'astro:env/server'
import { fetchJson } from '@/lib/http'
import { safeWebUrl } from '@/lib/text'
import type { ShortClip } from '@/lib/types'

interface Media {
  id: string
  caption?: string
  media_type: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM'
  media_product_type?: 'FEED' | 'REELS' | 'STORY' | 'AD'
  thumbnail_url?: string
  media_url?: string
  permalink: string
  timestamp: string
}

/**
 * Reels de @midu.dev con la Instagram API (Instagram Login).
 * Requiere un token de larga duración de una cuenta profesional; caduca a los 60 días.
 */
export async function getInstagramReels(): Promise<ShortClip[] | null> {
  if (!INSTAGRAM_ACCESS_TOKEN) return null

  const fields = 'id,caption,media_type,media_product_type,thumbnail_url,media_url,permalink,timestamp'
  const { data } = await fetchJson<{ data: Media[] }>(
    `https://graph.instagram.com/me/media?fields=${fields}&limit=25&access_token=${INSTAGRAM_ACCESS_TOKEN}`,
  )

  return data
    .filter((media) => media.media_product_type === 'REELS' || media.media_type === 'VIDEO')
    .filter((media) => safeWebUrl(media.permalink) && safeWebUrl(media.thumbnail_url ?? media.media_url))
    .slice(0, 10)
    .map((media) => ({
      id: media.id,
      title: (media.caption ?? '').split('\n')[0].trim(),
      url: media.permalink,
      thumbnail: media.thumbnail_url ?? media.media_url ?? '',
      platform: 'instagram',
      publishedAt: new Date(media.timestamp).toISOString(),
    }))
}
