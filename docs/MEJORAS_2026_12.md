# Auditoría multimedia del 9 de diciembre de 2026

## Alcance

La revisión partió del commit `f184e1b` y de los cambios locales posteriores. El proyecto usa React 19 y Vite con NestJS, Express y MariaDB mediante TypeORM. Se conservó la subida reanudable por bloques, la entrega privada y el protocolo existente de Ver juntos. Las comprobaciones locales usaron archivos sintéticos.

## Decisiones y regresiones corregidas

- Las carpetas usan portadas 2:3 en el listado y en la cabecera. Las miniaturas de video usan 16:9. Las imágenes existentes se recortan con CSS y siguen asociadas a sus registros.
- El borrador guarda el objeto `File` en la pestaña. La transferencia sigue al minimizar o cambiar de vista. La preparación tiene estados consultables y se ejecuta de una en una. Un reinicio marca como interrumpidos los procesos que quedaron a mitad y permite reintentar desde los bytes confirmados.
- FFprobe comprueba el contenedor. Se conservan los paquetes de las pistas compatibles y se convierten las restantes. El MP4 preparado y el original se almacenan por separado. La generación de miniaturas intenta evitar fotogramas oscuros y conserva las elecciones manuales.
- Las descargas usan los nombres originales cuando fueron registrados, y una descarga de carpeta devuelve un ZIP64 sin compresión. Un MP4 histórico solo se sirve como original cuando coincide con el hash guardado. Si falta un archivo, la API falla antes de empezar el ZIP.
- La galería recibe cada original en disco temporal privado, conserva los bytes y produce dos WebP. El lote sigue ante un error individual. El visor cruza páginas y recupera la edición, favoritos y detalles de las fotos que se habían perdido en los cambios previos.
- El visor reutiliza los metadatos de la página de galería y solo pide el detalle cuando abre una foto ajena a esa página. En la biblioteca, las miniaturas se generan al publicar o mediante un proceso de mantenimiento para videos existentes.

## Verificación

- `npm run build` comprueba TypeScript y genera los artefactos de ambos workspaces.
- `npm test` ejecuta las pruebas con NestJS y una base SQL.js de pruebas. Resultado final de 132 pruebas aprobadas. Se añadieron regresiones para originales históricos, Matroska con pistas AAC y Opus, descargas originales, ZIP64, miniaturas automáticas y manuales y un JPEG sintético de más de 20 MiB y 40 megapíxeles.
- Las pruebas en Chromium con NestJS y una instancia desechable de MariaDB cubrieron borrador, cierre accidental, navegación con un bloque en curso, MKV con MIME vacío, cancelación de un bloque en curso, geometría y desbordamiento de los diálogos a 360/390/768/1280 px y descargas con comparación de bytes. Dos sesiones probaron audio, reproducción, pausa, saltos, incorporación tardía y reconexión. La galería completó un lote con una foto corrupta y cruzó páginas con botones, teclado y un gesto táctil simulado.
- Quedan por comprobar Nginx, TLS, permisos y volúmenes del servidor real, además de navegadores móviles físicos y los medios de la instalación.

Los pasos de actualización están en [ACTUALIZAR.md](ACTUALIZAR.md). Los detalles de los flujos se encuentran en [VIDEOS.md](VIDEOS.md) y [GALERIA.md](GALERIA.md).

## Revisión de la interfaz de Videos

El backend usa resolución NodeNext y se comprobó con los compiladores TypeScript 5.9 y 6. La revisión de estilos mantuvo el recorte WebP y ajustó el buscador, las cabeceras, las filas, los controles táctiles, los enlaces de descarga y la legibilidad del reproductor.
