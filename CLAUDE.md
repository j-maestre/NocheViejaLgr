# Instrucciones para Claude (Mercado Negro)

Casino de fichas para la Nochevieja 2026 de un grupo de amigos en una casa rural.
La partida va del **29 dic 16:00** al **31 dic 23:00** (hora de España) y se juega
**en directo** con la web publicada: cualquier cambio que se suba lo ven todos los
móviles a los pocos minutos. El README explica qué hace la app y su estructura.

## Cómo trabajar

- **Responde siempre en español**, con frases cortas y sin tecnicismos: el usuario
  suele escribir desde el móvil.
- **No publiques nada sin que te lo pida** («súbelo», «publícalo», «haz el merge»).
- Durante la partida, **cambios mínimos y quirúrgicos**: arregla el fallo y nada
  más. Nada de refactorizar, renombrar o «mejorar» de paso.
- **Nunca toques la partida real** (Firestore, proyecto `nocheviejalgr`, partida
  `nochevieja-2026`): ni escribas en ella ni la borres. Si un arreglo necesita
  corregir datos, explica al usuario qué tocar desde la Banca de la app
  (anular movimientos, ajustar fichas, «Abrir ya»…).
- No guardes contraseñas, tokens ni claves en el repositorio. La contraseña de la
  Banca solo está como huella SHA-256 (`bankPassHash` en `js/config.js`).

## La app

- Web estática **sin compilación** (HTML + CSS + JS «vanilla»), publicada con
  **GitHub Pages desde `main`**: https://j-maestre.github.io/NocheViejaLgr/
- Datos en tiempo real con **Firebase Firestore** (`js/store.js`); notificaciones
  push con Cloud Functions (`functions/`, plan Blaze; no se despliegan desde aquí).
- `js/app.js` es el núcleo y expone la API compartida `MN`. Cada `js/mod-*.js` es un
  módulo que se registra en `window.MNModules` con `init`, `render`, `onState`, `tick`…
- Los saldos no se guardan: salen de sumar los movimientos (`txs`).
- PWA con service worker (`sw.js`, caché `mn-vN`).

## Probar

- `python3 -m http.server 8765` en la raíz y abre `http://localhost:8765/?local`.
  **`?local` usa una partida de pruebas en localStorage**, separada de la real.
  `?local&yo=Nombre` hace de ese jugador. Sin `?local` se conecta a la partida
  real: no la uses para probar.
- No hay tests ni Node en el flujo habitual. Comprueba que no hay errores en la
  consola del navegador y prueba a mano lo que hayas tocado.

## Publicar (solo cuando el usuario lo pida)

1. `python3 tools/bump-version.py`: sube la versión (caché del service worker y
   `?v=N` de index.html) para que los móviles descarguen los archivos nuevos.
   **Hazlo siempre que cambie cualquier archivo de la web.**
2. Commit con mensaje en español que diga qué cambia.
3. Sube a `main` (o a una rama + pull request para que el usuario haga el merge
   desde el móvil). GitHub Pages publica en 1–2 minutos.
4. Comprueba que la web sirve la versión nueva:
   `curl -s "https://j-maestre.github.io/NocheViejaLgr/sw.js?nc=$RANDOM" | grep -o "mn-v[0-9]*"`
5. Recuerda al usuario que cada uno cierre la app del todo y la vuelva a abrir
   para que coja la versión nueva.
