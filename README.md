# noticias.dev

Portada de noticias de programación e IA que se actualiza sola. Mezcla Hacker News, Lobsters, blogs oficiales y el contenido de [midudev](https://midu.dev) (vídeos, shorts, reels y posts) en un único ranking, donde lo de midu entra con ventaja.

La portada y el RSS se sirven desde Cloudflare Workers con Astro. Una tarea programada actualiza la edición en Workers KV cada 30 minutos. Si falla, se conserva la última edición válida.

## De dónde sale cada cosa

| Sección | Fuente | Configuración |
| --- | --- | --- |
| Vídeos y shorts | Canales `@midudev` y `@midulive` | `YOUTUBE_API_KEY` opcional. Sin ella se usa el RSS del canal y, si YouTube falla, su página pública. |
| Reels | Instagram API de `@midu.dev` | `INSTAGRAM_ACCESS_TOKEN` (token de larga duración de cuenta profesional, caduca a los 60 días). Sin él no hay reels. |
| Posts | Bluesky `@midu.dev` (API pública) | Nada. |
| Noticias | Hacker News, Lobsters y blogs oficiales (OpenAI, DeepMind, React, TypeScript, Node.js, GitHub, Chrome…) | Nada. |
| Fichas de repos | [ungh.cc](https://ungh.cc) (proxy cacheado de GitHub) y el feed Atom de commits | Nada: no usa la API de GitHub, así que no hay límite de 60 peticiones por hora. |
| Curación | Vercel AI Gateway (`anthropic/claude-haiku-5.5` por defecto) | Se activa con una clave explícita de AI Gateway. Puede generar costes. Sin estas opciones se usa la selección local. |

### Cómo se decide qué noticias salen

1. Se juntan las candidatas de las últimas 48 h (Hacker News y Lobsters) y 4 días (blogs), puntuadas por votos, peso de la fuente y antigüedad.
2. Se fusionan duplicados por URL y por titulares parecidos.
3. Si midu ya ha contado un tema (mismos enlaces o mismos nombres propios en sus vídeos, shorts, reels o posts), su contenido ocupa ese hueco y la noticia externa no se repite.
4. Si hay IA disponible, elige las 15 más importantes y detecta lo que midu ya ha contado aunque esté dicho de otra forma. Si falla, se queda la ordenación del paso 1.
   Después redacta cada noticia con su entradilla como contexto: titular siempre en español, una frase informativa (con algún guiño ocasional, nunca en temas serios) y, cuando encaja, hasta tres propuestas de infografía animada de tipos distintos. Hay 19 tipos (terminal, diff, logs, traza de error, JSON, árbol de ficheros, git log, paleta de comandos, chat, checklist, ficha técnica, compatibilidad por navegador, comparativa, línea de tiempo, diagrama de pasos, gráfico de barras, tendencia, medidor y cifra destacada) y se dibujan con CSS en `src/components/visuals/`. Al componer la portada, cada noticia recibe la primera propuesta cuyo tipo no se haya usado ya, así que ningún tipo se repite. La IA solo escribe el contenido, nunca código, y los tipos con cifras o fechas solo se usan con datos que aparecen en la noticia. La redacción se guarda por URL en Workers KV durante 3 días, así que solo se paga por las noticias nuevas y no cambia entre refrescos. Si cambias las instrucciones, sube `COPY_VERSION` en `src/lib/curate.ts`.

Al pasar el ratón por un vídeo de YouTube aparece al instante su miniatura animada (precargada al entrar en pantalla) y, en cuanto YouTube retira sus controles, el vídeo real sin sonido (`src/scripts/video-preview.ts`). No se activa en móvil, con movimiento reducido ni con ahorro de datos.
5. La portada (`src/lib/front.ts`) junta noticias, vídeos y posts en un ranking: un vídeo de midu de hoy suele abrir la portada y va perdiendo peso con las horas.

## Desarrollo

```sh
bun install
cp .env.example .dev.vars   # todas las claves son opcionales
bun run dev
```

- `bun run build`: genera la salida de Cloudflare en .cloudflare/output.
- `bun run check`: genera los tipos de Cloudflare y comprueba la aplicación.

Las fuentes viven en `src/lib/sources/`, la curación en `src/lib/curate.ts` y la portada en `src/pages/index.astro`.

## Publicación en Cloudflare

Workers Builds sigue la rama `main`. Ejecuta `bun run build` y después `bunx cf deploy --prebuilt`. Para publicar manualmente desde la raíz, usa `bun run deploy`. La configuración de `vercel.json` desactiva los despliegues automáticos antiguos.

El Worker ejecuta el refresco cada 30 minutos. La edición compartida está en la clave `home:v1` del espacio KV enlazado como `NEWS_CACHE`. Si una ejecución no encuentra noticias, mantiene la última edición válida. Una petición puede recuperarla si ha pasado más de una hora sin actualizarse. Las miniaturas y los artículos se enlazan desde las fuentes originales.

Para validar un cambio ejecuta `bun test`, `bun run check`, `bun run build` y `bunx cf deploy --prebuilt --dry-run`. Comprueba `/` y `/rss/feed.xml` en el Worker. El subdominio de pruebas incluye `X-Robots-Tag: noindex` para que los buscadores usen el dominio público.

Los dominios personalizados del Worker son `noticias.dev` y `www.noticias.dev`. El primero redirige con 308 al segundo y conserva la ruta y los parámetros. El dominio público requiere que el registrador delegue la zona a los dos servidores asignados por Cloudflare. Después de un cambio de DNS, verifica que `https://noticias.dev/rss/feed.xml` redirige a la misma ruta bajo `www` y que la portada canónica no envía `noindex`.
