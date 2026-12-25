import { bindings, defineConfig, triggers } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'noticias-dev',
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-12-10',
    compatibilityFlags: ['nodejs_compat'],
    workersDev: true,
    domains: ['noticias.dev', 'www.noticias.dev'],
    observability: { enabled: true },
    env: {
      NEWS_CACHE: bindings.kv({ id: '83941553654d4e3ebb1b84cd0af08ae9' }),
    },
    triggers: [triggers.scheduled({ schedule: '*/30 * * * *' })],
  },
})
