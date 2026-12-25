import { expect, test } from 'bun:test'
import { getEdition } from '../src/lib/edition.ts'

const edition = (age = 0) => ({
  generatedAt: new Date(Date.now() - age).toISOString(),
  videos: [{ id: 'vídeo' }],
  posts: [],
  shorts: [],
  news: [{ title: 'Artículo' }],
})

function memory(initial = null) {
  let value = initial
  return {
    read: async () => value,
    save: async (data) => { value = data },
  }
}

test('la portada y el RSS usan la misma edición sin duplicar la carga', async () => {
  const store = memory()
  const current = await getEdition(store, async () => edition())
  const cached = await getEdition(store, async () => { throw new Error('no debe refrescar') })
  expect(cached).toBe(current)
})

test('el cron sustituye una edición reciente y conserva los vídeos si falla YouTube', async () => {
  const store = memory(edition())
  const next = { ...edition(), videos: [], news: [{ title: 'Nuevo' }] }
  await getEdition(store, async () => next, true)
  expect((await store.read()).news[0].title).toBe('Nuevo')
  expect((await store.read()).videos[0].id).toBe('vídeo')
})

test('un refresco sin noticias mantiene la edición anterior y notifica el fallo al cron', async () => {
  const older = edition(2 * 60 * 60 * 1000)
  const store = memory(older)
  const empty = async () => ({ ...edition(), news: [] })
  await expect(getEdition(store, empty, true)).rejects.toThrow()
  expect(await getEdition(store, empty)).toBe(older)
  expect(await store.read()).toBe(older)
})

test('una visita recupera la portada si falta una ejecución programada', async () => {
  const store = memory(edition(2 * 60 * 60 * 1000))
  const next = edition()
  expect(await getEdition(store, async () => next)).toBe(next)
})
