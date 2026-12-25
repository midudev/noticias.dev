import type { HomeData } from './types'

export const EDITION_KEY = 'home:v1'
const HALF_HOUR = 30 * 60 * 1000

interface EditionStore {
  read(): Promise<HomeData | null>
  save(data: HomeData): Promise<void>
}

/** Una escritura publica la misma edición para la portada y el RSS. */
export async function getEdition(store: EditionStore, load: () => Promise<HomeData>, scheduled = false) {
  const previous = await store.read()
  // El cron actualiza cada media hora. Si se retrasa, la primera visita
  // después de una hora también puede recuperar la edición.
  if (!scheduled && previous && Date.now() - Date.parse(previous.generatedAt) < 2 * HALF_HOUR) return previous

  try {
    const next = await load()
    if (!next.news.length) throw new Error('Las fuentes no devolvieron noticias')

    // Una interrupción temporal de YouTube o Bluesky no debe borrar sus bloques.
    if (previous) {
      if (!next.videos.length) next.videos = previous.videos
      if (!next.shorts.length) next.shorts = previous.shorts
      if (!next.posts.length) next.posts = previous.posts
    }

    await store.save(next)
    return next
  } catch (error) {
    // Deja el fallo visible en el cron sin sustituir el último resultado válido.
    if (previous && !scheduled) return previous
    throw error
  }
}
