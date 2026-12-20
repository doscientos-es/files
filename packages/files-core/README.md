# @doscientos/files-core

Contratos provider-neutral para archivos y documentos de Doscientos. No depende de Supabase, React ni de un proveedor de almacenamiento.

Incluye FileStorage, operaciones bulk, URLs de descarga, descargas, borrado, listados, validación, rutas seguras y contratos base para documentos versionados. `upload` acepta opciones opcionales de progreso (`loadedBytes`, `totalBytes` y `percentage`) y cancelación mediante `AbortSignal`; el soporte depende del adapter.

Este paquete define contratos, pero no autoriza usuarios, aplica RLS ni persiste registros de negocio. Esas responsabilidades pertenecen a la aplicación y al adapter.

`validateFile` permite configurar límites por caso de uso (`maxSize`, tipos y extensiones permitidas, `requireSize`, `requireType` y `allowEmpty: false`). Cuando falla, devuelve `errors` legibles y `issues` con códigos estables, campo y parámetros para traducir o personalizar el feedback. Las opciones estrictas son explícitas para no cambiar el comportamiento de consumidores existentes. `buildFilePath` y `assertSafeFilePath` generan y comprueban rutas relativas; no sustituyen la autorización.

Las operaciones bulk aceptan `concurrency` para limitar el número de peticiones simultáneas; el adapter de Supabase usa 4 por defecto y mantiene resultados por archivo. Las opciones estrictas se pueden cambiar por operación sin afectar al resto del lote.

Para validar o publicar el paquete, consulta [el procedimiento de release](https://github.com/doscientos-es/files-core/blob/main/RELEASING.md).

## Licencia

[Software propietario](./LICENSE). Solicita autorización previa por escrito para usar el paquete a [dev@doscientos.es](mailto:dev@doscientos.es).
