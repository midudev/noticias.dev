export type Platform = 'youtube' | 'instagram' | 'bluesky'

export interface Video {
  id: string
  title: string
  url: string
  thumbnail: string
  /** Miniatura animada de YouTube (WebP de unos segundos) para la vista previa al pasar el ratón */
  preview?: string
  channel: string
  publishedAt?: string
  duration?: string
  views?: string
}

export interface ShortClip {
  id: string
  title: string
  url: string
  thumbnail: string
  platform: Extract<Platform, 'youtube' | 'instagram'>
  publishedAt?: string
}

export interface RepoInfo {
  /** owner/repo */
  slug: string
  url: string
  owner: string
  name: string
  avatar: string
  description?: string
  stars: number
  forks: number
  /** Lenguaje principal tal como lo da shields.io ("c++", "typescript") */
  language?: string
  /** Etiqueta de la última release */
  release?: string
  /** Últimos commits de la rama principal */
  commits: Array<{ message: string; date: string }>
}

export interface PostLink {
  url: string
  title: string
  domain: string
  thumbnail?: string
}

export interface PostImage {
  src: string
  alt: string
}

/** Texto troceado para pintar enlaces y menciones sin usar `set:html`. */
export type PostSegment = { text: string; href?: string }

export interface Post {
  id: string
  url: string
  text: string
  segments: PostSegment[]
  publishedAt: string
  likes: number
  reposts: number
  link?: PostLink
  image?: PostImage
  repo?: RepoInfo
}

export type NewsCategory = 'ia' | 'dev'

export interface VisualLine {
  kind:
    | 'cmd' | 'out' | 'ok' | 'err' | 'add' | 'del' | 'ctx' | 'info' | 'warn'
    | 'user' | 'ai' | 'item' | 'done' | 'dir' | 'file'
  text: string
  /** Nivel de anidación (árbol de ficheros) */
  depth: number
}

/** Infografías que caben en un panel normal; el resto necesitan uno ancho */
export const COMPACT_VISUALS = ['stat', 'gauge', 'trend'] as const
export const WIDE_VISUALS = [
  'terminal', 'diff', 'chart', 'flow', 'timeline', 'json', 'tree', 'checklist',
  'versus', 'log', 'chat', 'palette', 'support', 'git', 'specs', 'error',
] as const

export type VisualType = (typeof COMPACT_VISUALS)[number] | (typeof WIDE_VISUALS)[number]

/** Infografía animada que la IA compone para acompañar una noticia. */
export interface NewsVisual {
  type: VisualType
  title: string
  lines: VisualLine[]
  pairs: Array<{ label: string; value: string }>
  bars: Array<{ label: string; value: number; highlight: boolean }>
  steps: string[]
  /** Comparativa: los dos contendientes y sus filas */
  columns: string[]
  rows: Array<{ label: string; a: string; b: string }>
  stat?: { value: string; label: string }
}

export interface NewsItem {
  id: string
  title: string
  url: string
  source: string
  publishedAt: string
  category: NewsCategory
  score: number
  /** Entradilla del propio medio (RSS o metaetiquetas), en su idioma original. */
  description?: string
  /** Resumen en español, solo cuando hay curación con IA. */
  summary?: string
  /** Propuestas de infografía de la IA, de mejor a peor y de tipos distintos */
  visuals?: NewsVisual[]
  /** La que se muestra: la primera propuesta cuyo tipo no se haya usado ya en la portada */
  visual?: NewsVisual
  repo?: RepoInfo
  /** Hilo de comentarios (Hacker News, Lobsters). */
  discussionUrl?: string
  points?: number
}

export interface SourceStatus {
  name: string
  ok: boolean
  count: number
  via?: string
}

export interface HomeData {
  generatedAt: string
  videos: Video[]
  shorts: ShortClip[]
  posts: Post[]
  news: NewsItem[]
  curatedWithAI: boolean
  sources: SourceStatus[]
}
