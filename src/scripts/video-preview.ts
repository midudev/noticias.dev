/**
 * Vista previa de los vídeos de YouTube al pasar el ratón, como en la propia web de YouTube:
 * 1. Al instante, la miniatura animada (un WebP corto que se precarga cuando el vídeo entra en pantalla).
 * 2. En paralelo, el reproductor real sin sonido, que sustituye a la miniatura cuando ya está reproduciendo
 *    y YouTube ha retirado sus controles de inicio.
 * Solo con ratón, sin movimiento reducido y sin ahorro de datos.
 */
const HOVER_INTENT = 60
/**
 * Al empezar, YouTube superpone título, controles y logo y no los oculta hasta unos 4 s sin mover el ratón
 * sobre el reproductor. Mientras tanto se ve la miniatura animada, que empieza a moverse al instante.
 */
const OVERLAY_GRACE = 4000
const FALLBACK_REVEAL = 6500
const YOUTUBE_ORIGIN = 'https://www.youtube-nocookie.com'

const canPreview =
  matchMedia('(hover: hover) and (pointer: fine)').matches &&
  !matchMedia('(prefers-reduced-motion: reduce)').matches &&
  !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData

function embedUrl(id: string) {
  const params = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    controls: '0',
    playsinline: '1',
    // Sin loop/playlist: el modo lista añade controles de anterior y siguiente durante segundos
    rel: '0',
    disablekb: '1',
    iv_load_policy: '3',
    enablejsapi: '1',
    origin: location.origin,
  })
  return `${YOUTUBE_ORIGIN}/embed/${id}?${params}`
}

/** El reproductor avisa por postMessage de su estado; 1 significa que ya está reproduciendo */
function isPlayingMessage(data: unknown) {
  try {
    const message = typeof data === 'string' ? JSON.parse(data) : data
    return message?.event === 'onStateChange' ? message.info === 1 : message?.info?.playerState === 1
  } catch {
    return false
  }
}

if (canPreview) {
  const medias = document.querySelectorAll<HTMLElement>('[data-preview]')

  // Precarga de las miniaturas animadas de los vídeos visibles: así el hover es inmediato
  const prefetch = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      const animated = (entry.target as HTMLElement).dataset.previewAnimated
      if (animated) new Image().src = animated
      prefetch.unobserve(entry.target)
    }
  })

  medias.forEach((media) => {
    prefetch.observe(media)
    const target = media.closest<HTMLElement>('.tile, .short') ?? media
    let timer: ReturnType<typeof setTimeout> | undefined
    let layers: HTMLElement[] = []
    let cleanup: (() => void) | undefined

    const stop = () => {
      clearTimeout(timer)
      cleanup?.()
      layers.forEach((layer) => layer.remove())
      layers = []
    }

    const start = () => {
      const id = media.dataset.preview!

      const progress = document.createElement('span')
      progress.className = 'preview-progress'
      layers.push(progress)

      const animated = media.dataset.previewAnimated
      if (animated) {
        const image = new Image()
        image.className = 'preview-animated'
        image.alt = ''
        image.src = animated
        image.decode().then(() => image.classList.add('is-ready'), () => {})
        layers.push(image)
      }

      const frame = document.createElement('iframe')
      frame.src = embedUrl(id)
      frame.allow = 'autoplay; encrypted-media'
      frame.tabIndex = -1
      frame.title = 'Vista previa'
      frame.setAttribute('aria-hidden', 'true')
      frame.className = 'preview-frame'
      layers.push(frame)

      let revealTimer: ReturnType<typeof setTimeout> | undefined
      const reveal = () => {
        frame.classList.add('is-ready')
        progress.remove()
      }
      const onMessage = (event: MessageEvent) => {
        if (event.source !== frame.contentWindow || !isPlayingMessage(event.data) || revealTimer) return
        // Sin miniatura animada no hay nada que enseñar mientras tanto: mejor el vídeo cuanto antes
        revealTimer = setTimeout(reveal, animated ? OVERLAY_GRACE : 600)
      }
      window.addEventListener('message', onMessage)
      const fallback = setTimeout(reveal, FALLBACK_REVEAL)
      frame.addEventListener(
        'load',
        () => frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id, channel: 'widget' }), YOUTUBE_ORIGIN),
        { once: true },
      )
      cleanup = () => {
        window.removeEventListener('message', onMessage)
        clearTimeout(fallback)
        clearTimeout(revealTimer)
      }

      for (const layer of layers) media.appendChild(layer)
    }

    target.addEventListener('pointerenter', () => {
      timer = setTimeout(start, HOVER_INTENT)
    })
    target.addEventListener('pointerleave', stop)
    // Al hacer clic en el vídeo de apertura se sustituye por el reproductor con sonido
    media.addEventListener('click', stop)
  })
}
