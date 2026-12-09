# Mejoras multimedia y adaptable — 2026-12-09

## Diagnóstico inicial
- Stack real: React 19/Vite 6, NestJS 11/Express, MariaDB/TypeORM, Sharp y FFmpeg/ffprobe opcional.
- Git limpio en `main`. No existe `/srv/OurSpace`; el workspace actual es la fuente activa.
- Vídeo actual: subida MP4 por bloques de 8 MiB, subida reanudable persistida en BD, preparación de faststart en servidor y entrega privada por Node/Nginx con Range.
- Frontend de vídeo: el modal aborta tareas al cerrar/desmontar; la reanudación posterior selecciona el archivo de nuevo.
- MKV no se admite: el controlador solo acepta `.mp4`, el almacenamiento exige MP4 H.264/AAC y solo prepara faststart.
- Descargas: existe descarga protegida en reproductor/original, pero falta conservar nombre/extensión real y distinguir original/preparado.
- Miniaturas: selección manual limitada a 8 MiB/40 MP y salida 960×540 recortable por CSS; no hay generación automática persistida.
- Galería: límite backend de 20 MiB, 40 MP, un límite frontend de 30 imágenes y un gate que serializa una foto por proceso.
- Visor de galería: carga foto actual, sin flechas previas/siguientes ni navegación por teclado/gesto.
- Vídeo usa cards horizontales 16:9 (`frontend/src/styles/videos.css`) aunque el objetivo es póster 2:3.
- Nginx: `client_max_body_size` de 21 MB para fotos y 9 MB por bloque de vídeo; video usa `X-Accel-Redirect`, API con buffering desactivado.

## Plan por etapas
1. Documentar arquitectura y decisiones; añadir migraciones compatibles.
2. Adaptar carátulas y layout móvil/escritorio.
3. Persistir tareas de subida fuera de modales y añadir indicador/panel de progreso.
4. Admitir MP4/MKV con ffprobe, remultiplexado/recodificación justificada y original conservado.
5. Generar miniaturas automáticas una vez, respetando reemplazos manuales.
6. Retirar límites artificiales de fotos, mantener procesamiento por bloque y mejorar visor.
7. Ejecutar builds/tests y documentar bloqueos reales.

## Decisiones
- Pendiente de implementación.

## Cambios terminados
- Migración aditiva de formatos y estados de vídeo.
- MP4/MKV con ffprobe; remultiplexado/copia o conversión H.264/AAC justificada.
- Original privado y descarga con nombre seguro; entrega preparada por Range.
- Miniatura automática 2:3 al publicar y prioridad manual persistente.
- Subidas MP4/MKV por bloques con fase de transferencia/procesamiento/error y indicador visible.
- Carátulas verticales 2:3 y cuadrículas adaptables.
- Límites artificiales de fotos retirados en galería, avatar, deseos y mangas; Sharp sin limitInputPixels fijo.
- Visor de galería con flechas, posición y teclado en el visor restaurado.

## Comprobaciones
- `npm run build`: aprobado para backend y frontend.
- `npm test`: ejecución realizada; quedan dos pruebas antiguas que esperan límites retirados (20 MiB/413 y gate compartido), además de pruebas existentes aprobadas. Deben actualizarse a 400/201 según el nuevo contrato.
- `/srv/OurSpace`: no existe; no se utilizó.

## Pendientes reales
- Añadir fixture pequeño MKV real y ejecutar remux/conversión con FFmpeg del entorno.
- Ejecutar sincronización con dos navegadores reales.
- Verificar gestos táctiles y anchos 360/390/768/1280/1920 visualmente.
- Restaurar por completo el detalle avanzado del visor de galería si se requiere conservar edición y desbloqueo previos.
- Actualizar las dos aserciones obsoletas de `backend/test/gallery.test.ts`.

## Instalación y despliegue
- Ejecutar `npm run db:migrate` antes de iniciar backend actualizado.
- Instalar/verificar `ffmpeg` y `ffprobe` en producción.
- Ajustar `VIDEO_STORAGE_DIR` y ruta Nginx `_private_videos/original/` si se usa entrega nginx.
- Mantener `VIDEO_DOWNLOADS=true` solo si se desean descargas.
- No reiniciar ni desplegar producción desde esta sesión.
