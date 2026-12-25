import rss from '@astrojs/rss'
import type { APIRoute } from 'astro'
import { getHomeData } from '@/lib/data'

export const prerender = false

export const GET: APIRoute = async (context) => {
  const { videos, news } = await getHomeData()

  const items = [
    ...videos.map((video) => ({
      title: video.title,
      link: video.url,
      pubDate: video.publishedAt ? new Date(video.publishedAt) : undefined,
      description: `Nuevo vídeo de ${video.channel} en YouTube.`,
      categories: ['midudev'],
    })),
    ...news.map((item) => ({
      title: item.title,
      link: item.url,
      pubDate: new Date(item.publishedAt),
      description: [item.summary, `Fuente: ${item.source}.`].filter(Boolean).join(' '),
      categories: [item.category === 'ia' ? 'IA' : 'Programación'],
    })),
  ].sort((a, b) => (b.pubDate?.getTime() ?? 0) - (a.pubDate?.getTime() ?? 0))

  return rss({
    title: 'noticias.dev',
    description: 'Las noticias de programación e inteligencia artificial que importan.',
    site: context.site!,
    items,
    customData: '<language>es-es</language>',
  })
}
