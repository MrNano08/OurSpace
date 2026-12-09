# AGENTS.md

## Estado y alcance
- Repositorio: aplicación privada `nuestro-espacio`, React/Vite + NestJS + MariaDB/TypeORM.
- Trabaja desde la raíz del workspace. Conserva cambios ajenos y no uses `/srv/OurSpace` (no existe en este entorno).
- Las rutas reales se sirven bajo `/api`; Vite hace proxy a NestJS; Nginx sirve SPA y archivos internos privados.

## Comandos comprobados
- `npm ci`
- `npm run build`
- `npm test`
- `npm run dev`
- `npm run db:migrate`

El backend compila a `backend/dist`; las pruebas ejecutan `node --test dist/test/*.test.js`.

## Convenciones
- Backend en `backend/src`, frontend en `frontend/src`, migraciones en `backend/src/database/migrations`.
- Valida entradas con Zod en controladores. Usa UUID y sesiones existentes; no expongas rutas físicas.
- Archivos privados fuera de `frontend/dist`. Entrega con permisos explícitos y streaming/Range.
- No interpolar nombres o rutas en comandos FFmpeg/ffprobe: usar argumentos separados.
- Conserva originales; genera derivados en rutas separadas.
- Evita reescrituras generales y actualizaciones no relacionadas.

## Multimedia
- Vídeos: `backend/src/videos/storage.ts` inspecciona y prepara archivos; `videos.service.ts` coordina subidas y publicación; `frontend/src/components/videos/` contiene carga y reproductor.
- FFmpeg/ffprobe deben estar disponibles para MKV y miniaturas. Las operaciones deben ejecutarse fuera del ciclo de vistas/modal.
- Concurrencia multimedia limitada y temporal limpio. No convertir MP4 compatibles indiscriminadamente.
- Requiere migraciones antes de habilitar nuevos campos persistidos.

## Imágenes y galería
- `backend/src/gallery/storage.ts` usa Sharp; conserva originales y genera `medium.webp`/`thumb.webp`.
- `backend/src/gallery/gallery.controller.ts` valida permisos y entrega variantes privadas.
- Procesar imágenes una a una. Elimina límites artificiales de cantidad, tamaño y píxeles solo donde sea seguro.
- Nginx debe reflejar los límites físicos reales; no añadir topes arbitrarios sin documentarlos.

## Precauciones
- No ejecutar migraciones ni `db:seed` contra datos reales sin respaldo y autorización.
- No reiniciar/deployar producción desde esta sesión.
- No copiar medios privados a servicios externos.
- Actualizar `docs/` al cerrar etapas y revisar el diff antes de entregar.

## Referencias
- `docs/VIDEOS.md`
- `docs/GALERIA.md`
- `docs/VER_JUNTOS.md`
- `docs/ACTUALIZAR.md`
- `deploy/nginx.conf`
