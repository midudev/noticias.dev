import { COMPACT_VISUALS, type HomeData, type NewsItem, type NewsVisual, type Post, type ShortClip, type Video, type VisualType } from '@/lib/types'

export type Tile =
  | { kind: 'video'; lead: boolean; item: Video }
  | { kind: 'news'; size: 'lead' | 'top' | 'wide' | 'normal' | 'small'; item: NewsItem }
  | { kind: 'post'; item: Post }
  | { kind: 'shorts'; items: ShortClip[] }
  | { kind: 'list'; items: NewsItem[] }

const HOUR = 36e5
const MAX_NEWS_TILES = 9
/** Las infografías grandes lucen en paneles anchos; más de cuatro cansan */
const MAX_WIDE = 5

const freshness = (iso: string | undefined, halfLifeHours: number, now: number) =>
  iso ? 0.5 ** ((now - Date.parse(iso)) / (halfLifeHours * HOUR)) : 0.25

/**
 * Compone la portada mezclando todas las fuentes en un único ranking.
 * Lo de midu entra con ventaja (un vídeo de hoy suele abrir la portada),
 * pero compite con el resto y va perdiendo peso con las horas.
 */
export function buildFrontPage(data: HomeData, now = Date.now()): Tile[] {
  const videos = data.videos.filter((v) => !v.publishedAt || now - Date.parse(v.publishedAt) < 10 * 24 * HOUR).slice(0, 5)
  const posts = data.posts.filter((p) => now - Date.parse(p.publishedAt) < 4 * 24 * HOUR).slice(0, 4)
  const tiledNews = data.news.slice(0, MAX_NEWS_TILES)
  const listedNews = data.news.slice(MAX_NEWS_TILES)

  // Con IA, `score` es la importancia (1-10); sin ella ya viene ponderada por antigüedad
  const newsScore = (item: NewsItem) =>
    data.curatedWithAI ? (30 + item.score * 6) * freshness(item.publishedAt, 36, now) : item.score

  const ranked = [
    ...videos.map((item) => ({ tile: { kind: 'video', lead: false, item } as Tile, score: 100 * freshness(item.publishedAt, 48, now) })),
    ...posts.map((item) => ({
      tile: { kind: 'post', item } as Tile,
      score: (item.link || item.image ? 60 : 48) * freshness(item.publishedAt, 24, now),
    })),
    ...tiledNews.map((item) => ({
      tile: { kind: 'news', size: item.summary || item.description ? 'normal' : 'small', item } as Tile,
      score: newsScore(item),
    })),
  ].sort((a, b) => b.score - a.score)

  const tiles = ranked.map((entry) => entry.tile)
  const [lead] = tiles
  if (!lead) return listedNews.length ? [{ kind: 'list', items: listedNews }] : []

  if (lead.kind === 'video') lead.lead = true
  if (lead.kind === 'news') lead.size = 'lead'

  // La noticia externa más importante va en amarillo junto a la de apertura
  if (lead.kind !== 'news') {
    const index = tiles.findIndex((tile) => tile.kind === 'news')
    if (index > 0) {
      const [top] = tiles.splice(index, 1)
      if (top.kind === 'news') top.size = 'top'
      tiles.splice(1, 0, top)
    }
  }

  assignVisuals(tiles)

  if (data.shorts.length > 0) tiles.splice(Math.min(3, tiles.length), 0, { kind: 'shorts', items: data.shorts.slice(0, 10) })
  balanceGrid(tiles, listedNews)
  if (listedNews.length > 0) tiles.push({ kind: 'list', items: listedNews })

  return tiles
}

const isCompact = (visual: NewsVisual) => (COMPACT_VISUALS as readonly string[]).includes(visual.type)

/**
 * Cada noticia trae hasta tres propuestas de infografía. Se recorre la portada en orden y a cada una
 * se le da la primera propuesta cuyo tipo no se haya usado todavía: ningún tipo se repite en la página.
 * Las grandes necesitan panel ancho (como mucho MAX_WIDE); las compactas caben en uno normal.
 */
function assignVisuals(tiles: Tile[]) {
  const used = new Set<VisualType>()
  let wide = 0

  for (const [index, tile] of tiles.entries()) {
    if (tile.kind !== 'news' || !tile.item.visuals?.length) continue
    const canGrow = tile.size === 'normal' || tile.size === 'small'
    const allowsWide = tile.size === 'lead' || (canGrow && wide < MAX_WIDE)
    const visual = tile.item.visuals.find((v) => !used.has(v.type) && (isCompact(v) ? tile.size !== 'small' : allowsWide))
    if (!visual) continue

    used.add(visual.type)
    const size = !isCompact(visual) && canGrow ? 'wide' : tile.size
    if (size === 'wide') wide++
    // Copia: los datos de la portada se comparten entre peticiones y no se deben tocar
    tiles[index] = { ...tile, size, item: { ...tile.item, visual } }
  }
}

/** Superficie de cada panel en huecos de 4×2 celdas (la rejilla de escritorio tiene 3 por fila). */
function slotsOf(tile: Tile) {
  if (tile.kind === 'video') return tile.lead ? 4 : 1
  if (tile.kind === 'news') return { lead: 2, wide: 2, top: 1, normal: 1, small: 0.5 }[tile.size]
  return 1
}

/**
 * Si los paneles no completan la última fila quedaría un hueco: se quitan los de menos peso
 * del final. Las noticias que salen no se pierden, bajan a la lista de «más noticias».
 */
function balanceGrid(tiles: Tile[], listed: NewsItem[]) {
  const total = () => tiles.reduce((sum, tile) => sum + slotsOf(tile), 0)
  while (total() % 3 !== 0) {
    const index = tiles.findLastIndex(
      (tile, i) => i > 1 && (tile.kind === 'post' || (tile.kind === 'video' && !tile.lead) || (tile.kind === 'news' && tile.size !== 'wide')),
    )
    if (index === -1) return
    const [removed] = tiles.splice(index, 1)
    if (removed.kind === 'news') listed.unshift(removed.item)
  }
}
