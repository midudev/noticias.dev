import { expect, mock, test } from 'bun:test'

const refreshHomeData = mock(async () => {})
mock.module('@astrojs/cloudflare/entrypoints/server', () => ({
  default: {
    fetch: async (request) => new Response(null, {
      headers: request.headers.has('Cookie') ? { 'Set-Cookie': 'example=1' } : {},
    }),
  },
}))
mock.module('../src/lib/data.ts', () => ({ refreshHomeData }))
const { default: worker } = await import('../src/worker.ts')

test('el dominio raíz conserva la ruta y los parámetros al redirigir a www', async () => {
  const request = new Request('https://noticias.dev/rss/feed.xml?origen=lector')
  const response = await worker.fetch(request)
  expect(response.status).toBe(308)
  expect(response.headers.get('Location')).toBe('https://www.noticias.dev/rss/feed.xml?origen=lector')
})

test('la portada pública es indexable y el alias técnico queda fuera de los buscadores', async () => {
  const home = await worker.fetch(new Request('https://www.noticias.dev/'))
  expect(home.headers.has('X-Robots-Tag')).toBe(false)
  expect(home.headers.get('X-Content-Type-Options')).toBe('nosniff')
  expect(home.headers.get('Cache-Control')).toContain('public')
  const alias = await worker.fetch(new Request('https://noticias-dev.midudev.workers.dev/'))
  expect(alias.headers.get('X-Robots-Tag')).toBe('noindex')
})

test('el RSS limita los métodos y evita almacenar respuestas con cookies', async () => {
  const url = 'https://www.noticias.dev/rss/feed.xml'
  const response = await worker.fetch(new Request(url, { method: 'POST' }))
  expect(response.status).toBe(405)
  expect(response.headers.get('Allow')).toBe('GET, HEAD')
  const personal = await worker.fetch(new Request(url, { headers: { Cookie: 'example=1' } }))
  expect(personal.headers.has('Cache-Control')).toBe(false)
})

test('la tarea programada actualiza la edición', async () => {
  await worker.scheduled()
  expect(refreshHomeData).toHaveBeenCalledTimes(1)
})
