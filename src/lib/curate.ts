import { getCache } from '@vercel/functions'
import { AI_GATEWAY_API_KEY, AI_MODEL } from 'astro:env/server'
import { createGateway, generateText, Output } from 'ai'
import { z } from 'zod'
import { withDescriptions } from '@/lib/sources/describe'
import { allTerms, canonicalRepo, keyTerms, normalizeUrl } from '@/lib/text'
import { COMPACT_VISUALS, WIDE_VISUALS, type NewsItem, type NewsVisual, type VisualLine, type VisualType } from '@/lib/types'

/** Algo que midu ha publicado: un vídeo, un short, un reel o un post. */
export interface MiduContent {
  kind: string
  text: string
  publishedAt?: string
  urls?: string[]
}

const MAX_NEWS = 15

/* ------------------------------------------------------------------ */
/* Heurística: ¿ya lo ha contado midu?                                 */
/* ------------------------------------------------------------------ */

export function createCoverageCheck(content: MiduContent[]) {
  const urls = new Set<string>()
  const repos = new Set<string>()
  for (const url of content.flatMap((c) => c.urls ?? [])) {
    urls.add(normalizeUrl(url))
    const repo = canonicalRepo(url)
    if (repo) repos.add(repo)
  }
  const vocabularies = content.map((c) => allTerms(c.text))

  return (item: NewsItem) => {
    if (urls.has(normalizeUrl(item.url))) return true
    const repo = canonicalRepo(item.url)
    if (repo && repos.has(repo)) return true

    // Dos nombres propios del titular en un mismo contenido de midu = mismo tema.
    // Con uno solo basta si lleva versión ("GPT-5.5"): una marca suelta no es suficiente.
    const terms = [...keyTerms(item.title)]
    if (terms.length === 0) return false
    return vocabularies.some((vocabulary) => {
      const matches = terms.filter((t) => vocabulary.has(t))
      return matches.length >= 2 || (terms.length === 1 && matches.length === 1 && /\d/.test(matches[0]))
    })
  }
}

/* ------------------------------------------------------------------ */
/* Curación con IA (Vercel AI Gateway)                                 */
/* ------------------------------------------------------------------ */

// Con API key se usa tal cual; en Vercel el token OIDC llega con cada petición
const gateway = createGateway(AI_GATEWAY_API_KEY ? { apiKey: AI_GATEWAY_API_KEY } : {})
const cache = getCache({ namespace: 'noticias' })
const COPY_TTL = 3 * 24 * 60 * 60
/** Súbelo al cambiar las instrucciones de redacción para que se regenere todo */
const COPY_VERSION = 'v6'

function hasGatewayCredentials() {
  return Boolean(AI_GATEWAY_API_KEY || (process.env.ENABLE_NEWS_AI === '1' && (process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL)))
}

/** Los votos sirven para elegir qué entra, pero no son datos de la noticia: al redactar no se pasan */
const describeCandidate = (n: NewsItem, { withPoints = true } = {}) =>
  [
    `- id=${n.id}`,
    `${n.source}${withPoints && n.points ? ` (${n.points} pts)` : ''}`,
    n.publishedAt.slice(0, 10),
    n.title,
    n.url,
    n.description ? `entradilla: ${n.description.slice(0, 240)}` : '',
  ]
    .filter(Boolean)
    .join(' | ')

/* 1. Selección: qué entra en portada y en qué orden ----------------- */

const selectionSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().describe('id exacto de la noticia candidata'),
        category: z.enum(['ia', 'dev']),
        importance: z.number().int().min(1).max(10),
      }),
    )
    .max(MAX_NEWS),
})

const SELECTION = `Eres el editor de noticias.dev, la portada de noticias de programación e inteligencia artificial
para desarrolladores hispanohablantes.

Recibes noticias candidatas de otros medios y lo que midudev ha publicado recientemente.
1. Descarta lo que midudev ya ha contado (mismo producto, lanzamiento o tema, aunque esté en otro idioma o con otras palabras). Las marcadas con ⚠ son sospechosas según una comprobación automática que a veces se equivoca: compruébalo tú.
2. Descarta lo que no sea de programación, desarrollo web, herramientas para devs o IA, y lo puramente promocional.
3. Si varias candidatas cuentan lo mismo, quédate solo con la de la fuente más original.
4. Elige como máximo ${MAX_NEWS} y ordénalas por importancia real para un dev: lanzamientos de modelos y herramientas, versiones mayores, cambios en plataformas, seguridad y debates relevantes van primero.`

async function selectWithAI(candidates: NewsItem[], content: MiduContent[]) {
  const midu = content
    .slice(0, 60)
    .map((c) => `- [${c.kind}${c.publishedAt ? ` ${c.publishedAt.slice(0, 10)}` : ''}] ${c.text.replace(/\s+/g, ' ').slice(0, 220)}`)
    .join('\n')

  const isCovered = createCoverageCheck(content)
  const news = candidates
    .map((n) => `${describeCandidate(n)}${isCovered(n) ? ' | ⚠ parece que midu ya lo ha contado' : ''}`)
    .join('\n')

  const { output } = await generateText({
    model: gateway(AI_MODEL),
    instructions: SELECTION,
    prompt: `Lo que midudev ha publicado recientemente:\n${midu}\n\nNoticias candidatas:\n${news}`,
    output: Output.object({ schema: selectionSchema }),
    abortSignal: AbortSignal.timeout(40_000),
  })

  const byId = new Map(candidates.map((c) => [c.id, c]))
  return output.items.flatMap((pick) => {
    const original = byId.get(pick.id)
    return original ? [{ ...original, category: pick.category, score: pick.importance }] : []
  })
}

/* 2. Redacción: titular en español, frase con gracia y animación ---- */

const visualSchema = z.object({
  type: z.enum([...COMPACT_VISUALS, ...WIDE_VISUALS]),
  title: z.string().describe('Título de la ventana: "zsh", un fichero, un endpoint, el nombre del gráfico...'),
  lines: z
    .array(
      z.object({
        kind: z.enum(['cmd', 'out', 'ok', 'err', 'add', 'del', 'ctx', 'info', 'warn', 'user', 'ai', 'item', 'done', 'dir', 'file']),
        text: z.string().describe('Máximo 46 caracteres'),
        depth: z.number().int().describe('Nivel de anidación, solo para tree; si no, 0'),
      }),
    )
    .describe('terminal, diff, log, error, chat, palette, tree, checklist y git'),
  pairs: z.array(z.object({ label: z.string(), value: z.string() })).describe('json, specs, support y timeline'),
  bars: z
    .array(z.object({ label: z.string(), value: z.number(), highlight: z.boolean() }))
    .describe('chart y trend'),
  steps: z.array(z.string()).describe('flow'),
  columns: z.array(z.string()).describe('versus: los dos contendientes'),
  rows: z.array(z.object({ label: z.string(), a: z.string(), b: z.string() })).describe('versus'),
  stat: z.object({ value: z.string(), label: z.string() }).nullable().describe('stat y gauge'),
})

const copySchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string().describe('Titular SIEMPRE en español, máximo 90 caracteres'),
      summary: z.string().describe('Una frase informativa en español, máximo 160 caracteres'),
      visuals: z.array(visualSchema).describe('De 1 a 3 propuestas de tipos distintos, de mejor a peor'),
    }),
  ),
})

const COPYWRITING = `Escribes las piezas de noticias.dev, la portada de noticias de programación e IA para developers.
Para cada noticia devuelves:

title: el titular traducido SIEMPRE al español de España. Nunca lo dejes en inglés, aunque el original lo esté.
  Mantén tal cual los nombres propios, de productos y de versiones. Si el original es solo un nombre
  ("DeepSeek-v4.1-Flash-1017", "Muse Spark Open"), escribe un titular que explique qué es:
  "DeepSeek publica V4.1 Flash", "Meta libera Muse Spark como modelo abierto". Sin clickbait.

summary: una sola frase clara que cuente qué ha pasado y por qué le importa a un developer.
  Lo primero es informar. Solo en algunas (más o menos una de cada cinco) puedes añadir un guiño ligero
  de developer al final, natural y nunca forzado. Nada de chistes en temas serios (despidos, fallecimientos,
  seguridad, privacidad, accidentes, política, salud). Sin emojis ni hashtags. No inventes datos: básate en el
  titular y la entradilla.

visuals: de 1 a 3 infografías animadas para la noticia, de tipos distintos y ordenadas de mejor a peor.
  La web elige la primera cuyo tipo no esté ya en la portada, así que propón alternativas variadas y
  originales. No abuses de terminal ni de flow: busca el tipo que mejor cuente esa noticia en concreto.
  Cada infografía habla solo de su noticia: nunca mezcles datos de otras ni uses votos o popularidad.

  Con datos REALES del titular o la entradilla (si no los hay, no uses estos tipos; nunca inventes cifras ni fechas):
  - stat: la cifra protagonista. stat.value corto ("37 años", "+40%", "2x") y stat.label que la explique.
  - gauge: un porcentaje real. stat.value con % ("73%") y stat.label.
  - chart: 2-5 barras comparando valores (bars).
  - trend: 4-10 valores ordenados en el tiempo (bars, label = periodo).
  - versus: comparación de dos cosas (columns = [A, B]) en 3-5 filas (rows).
  - specs: ficha técnica de 3-6 datos (pairs: label = dato, value = valor). Ideal para modelos y hardware.
  - timeline: 3-5 hitos con fecha (pairs: label = fecha corta, value = hito).
  - support: compatibilidad por navegador o plataforma (pairs: value = "sí", "no" o "parcial").
  - checklist: 3-6 novedades concretas que trae (lines kind done).

  Ilustrativos (pueden ser inventados pero creíbles y fieles al tema):
  - terminal: sesión de 5-7 líneas (lines cmd, out, ok, err). La primera es cmd.
  - diff: 5-8 líneas de un cambio de código o configuración (lines add, del, ctx).
  - json: respuesta de una API o config con 3-6 claves (pairs: label = clave, value = valor JSON).
  - tree: estructura de 5-9 ficheros o carpetas de un proyecto (lines dir, file, add para lo nuevo; depth).
  - log: 4-7 líneas de logs de un servidor o sistema (lines info, warn, err, ok). Ideal para incidentes.
  - error: un error con su traza, 4-6 líneas (lines err el mensaje, ctx las llamadas, warn la línea culpable).
  - chat: 2-4 mensajes entre una persona y una IA (lines user, ai).
  - palette: paleta de comandos de un editor: la búsqueda (lines cmd) y 3-5 resultados (lines item).
  - git: 3-6 commits con mensajes estilo conventional commits (lines item).
  - flow: 3-5 pasos de un proceso o arquitectura (steps).`

const clip = (text: string, max: number) => {
  const clean = text.replace(/\s+$/, '')
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

type RawVisual = z.infer<typeof visualSchema>

const LINE_RULES: Partial<Record<VisualType, { kinds: VisualLine['kind'][]; min: number; max: number }>> = {
  terminal: { kinds: ['cmd', 'out', 'ok', 'err'], min: 3, max: 7 },
  diff: { kinds: ['add', 'del', 'ctx'], min: 3, max: 8 },
  log: { kinds: ['info', 'warn', 'err', 'ok'], min: 3, max: 7 },
  error: { kinds: ['err', 'ctx', 'warn'], min: 3, max: 6 },
  chat: { kinds: ['user', 'ai'], min: 2, max: 4 },
  palette: { kinds: ['cmd', 'item'], min: 3, max: 6 },
  tree: { kinds: ['dir', 'file', 'add'], min: 4, max: 9 },
  checklist: { kinds: ['done', 'item'], min: 3, max: 6 },
  git: { kinds: ['item'], min: 3, max: 6 },
}

const SUPPORT = (value: string) =>
  /^(s[ií]|yes|✓|full|completo)/i.test(value) ? 'sí' : /^(parcial|partial|flag|~)/i.test(value) ? 'parcial' : 'no'

/** Recorta y valida lo que devuelve el modelo para que nunca rompa el diseño. */
function sanitizeVisual(visual: RawVisual): NewsVisual | undefined {
  const base: NewsVisual = {
    type: visual.type,
    title: clip(visual.title.trim(), 34),
    lines: [],
    pairs: [],
    bars: [],
    steps: [],
    columns: [],
    rows: [],
  }

  const rule = LINE_RULES[visual.type]
  if (rule) {
    const lines = visual.lines
      .filter((line) => rule.kinds.includes(line.kind) && line.text.trim())
      .slice(0, rule.max)
      .map((line) => ({
        kind: visual.type === 'checklist' ? ('done' as const) : line.kind,
        text: clip(line.text, 46),
        depth: Math.min(Math.max(Math.round(line.depth) || 0, 0), 4),
      }))
    if (lines.length < rule.min) return undefined
    if (visual.type === 'terminal' && lines[0].kind !== 'cmd') return undefined
    if (visual.type === 'palette' && lines[0].kind !== 'cmd') return undefined
    if (visual.type === 'chat' && !(lines.some((l) => l.kind === 'user') && lines.some((l) => l.kind === 'ai'))) return undefined
    return { ...base, lines }
  }

  switch (visual.type) {
    case 'stat':
    case 'gauge': {
      const value = visual.stat?.value.trim()
      const label = visual.stat?.label.trim()
      if (!value || !label || value.length > 12 || !/\d/.test(value)) return undefined
      if (visual.type === 'gauge') {
        const percent = Number(value.match(/(\d+(?:[.,]\d+)?)\s*%/)?.[1].replace(',', '.'))
        if (!(percent >= 0 && percent <= 100)) return undefined
      }
      return { ...base, stat: { value, label: clip(label, 56) } }
    }
    case 'chart':
    case 'trend': {
      const bars = visual.bars.filter((b) => Number.isFinite(b.value) && b.value >= 0).slice(0, visual.type === 'trend' ? 12 : 5)
      if (bars.length < (visual.type === 'trend' ? 4 : 2) || bars.every((b) => b.value === 0)) return undefined
      return { ...base, bars: bars.map((b) => ({ ...b, label: clip(b.label.trim(), 18) })) }
    }
    case 'flow': {
      const steps = visual.steps.map((step) => clip(step.trim(), 26)).filter(Boolean).slice(0, 5)
      return steps.length >= 3 ? { ...base, steps } : undefined
    }
    case 'versus': {
      const columns = visual.columns.map((c) => clip(c.trim(), 14)).slice(0, 2)
      const rows = visual.rows
        .filter((r) => r.label.trim())
        .slice(0, 5)
        .map((r) => ({ label: clip(r.label.trim(), 16), a: clip(r.a.trim(), 14), b: clip(r.b.trim(), 14) }))
      return columns.length === 2 && rows.length >= 3 ? { ...base, columns, rows } : undefined
    }
    case 'json':
    case 'specs':
    case 'support':
    case 'timeline': {
      const max = visual.type === 'json' || visual.type === 'specs' ? 6 : 5
      const pairs = visual.pairs
        .filter((p) => p.label.trim() && p.value.trim())
        .slice(0, max)
        .map((p) => ({
          label: clip(p.label.trim(), visual.type === 'timeline' ? 12 : 22),
          value: visual.type === 'support' ? SUPPORT(p.value.trim()) : clip(p.value.trim(), 30),
        }))
      return pairs.length >= 3 ? { ...base, pairs } : undefined
    }
    default:
      return undefined
  }
}

/** Valida las propuestas y descarta tipos repetidos dentro de la misma noticia */
function sanitizeVisuals(visuals: RawVisual[]): NewsVisual[] {
  const seen = new Set<VisualType>()
  return visuals.flatMap((raw) => {
    if (seen.has(raw.type)) return []
    const visual = sanitizeVisual(raw)
    if (!visual) return []
    seen.add(visual.type)
    return [visual]
  }).slice(0, 3)
}

interface Copy {
  title: string
  summary: string
  visuals: NewsVisual[]
}

const BATCH_SIZE = 5

/**
 * Cada noticia se redacta una sola vez y se guarda por URL: el titular y la animación
 * no cambian entre refrescos y la IA solo trabaja con lo que es nuevo.
 */
async function writeCopy(items: NewsItem[]): Promise<Map<string, Copy>> {
  const keyOf = (item: NewsItem) => `copy:${COPY_VERSION}:${normalizeUrl(item.url)}`
  const copies = new Map<string, Copy>()

  const cached = await Promise.all(items.map((item) => cache.get(keyOf(item)).catch(() => undefined)))
  items.forEach((item, i) => cached[i] && copies.set(item.id, cached[i] as Copy))

  const missing = items.filter((item) => !copies.has(item.id))
  if (missing.length === 0) return copies

  // En tandas pequeñas y en paralelo: con 3 propuestas de infografía por noticia la salida es larga
  const batches = Array.from({ length: Math.ceil(missing.length / BATCH_SIZE) }, (_, i) =>
    missing.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE),
  )

  await Promise.all(
    batches.map(async (batch) => {
      // Si una tanda falla, las demás siguen adelante
      const { output } = await generateText({
        model: gateway(AI_MODEL),
        instructions: COPYWRITING,
        prompt: `Noticias:\n${batch.map((item) => describeCandidate(item, { withPoints: false })).join('\n')}`,
        output: Output.object({ schema: copySchema }),
        abortSignal: AbortSignal.timeout(60_000),
      })

      const byId = new Map(batch.map((item) => [item.id, item]))
      await Promise.all(
        output.items.map(async (piece) => {
          const item = byId.get(piece.id)
          if (!item || !piece.title.trim()) return
          const copy: Copy = { title: piece.title.trim(), summary: piece.summary.trim(), visuals: sanitizeVisuals(piece.visuals) }
          copies.set(item.id, copy)
          await cache.set(keyOf(item), copy, { ttl: COPY_TTL, tags: ['copy'], name: 'news-copy' }).catch(() => {})
        }),
      )
    }).map((task) => task.catch((error) => console.warn('[curate] falló una tanda de redacción:', error instanceof Error ? error.name : 'Error'))),
  )
  return copies
}

export async function curateNews(candidates: NewsItem[], content: MiduContent[]) {
  const pool = candidates.slice(0, 40)

  if (hasGatewayCredentials()) {
    try {
      // La IA ve también las que la heurística cree repetidas, marcadas, y decide ella
      const picks = await selectWithAI(await withDescriptions(pool), content)
      if (picks.length > 0) {
        const copies = await writeCopy(picks).catch((error) => {
          console.warn('[curate] no se pudieron redactar las noticias:', error instanceof Error ? error.name : 'Error')
          return new Map<string, Copy>()
        })
        const news = picks.map((item) => {
          const copy = copies.get(item.id)
          return copy ? { ...item, ...copy } : item
        })
        return { news, curatedWithAI: true }
      }
    } catch (error) {
      console.warn('[curate] IA no disponible, uso la heurística:', error instanceof Error ? error.name : 'Error')
    }
  }

  const isCovered = createCoverageCheck(content)
  return { news: pool.filter((item) => !isCovered(item)).slice(0, MAX_NEWS), curatedWithAI: false }
}
