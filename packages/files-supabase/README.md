# @doscientos/files-supabase

Supabase Storage adapter for @doscientos/files-core.

The adapter exposes optional provider-native object recovery through
`storage.objectVersions`. It maps Supabase Storage Object Versioning to
provider-neutral operations for listing, downloading, restoring and permanently
deleting a physical object version. This is a recovery layer: business document
revisions should still use immutable paths and an application-owned revision
store.

`objectVersions.recoverVersion(path, versionId)` is an operational recovery
action. Supabase moves the source version to the current path, creates a new
version ID, and permanently removes the source ID. Do not use this API for a
document timeline’s Restore action. For business revisions, copy the selected
bytes to a new immutable path and atomically append and set the new current
revision in the application's revision store. Both previous revisions should
remain downloadable.

Supports individual and bulk uploads, downloads, deletion, listing, public URLs, signed URLs and image previews using Supabase transformations.

The adapter does not replace RLS or application authorization. For private files, check identity, tenant and permission on the server before creating signed URLs. downloadMany returns individual results; ZIP creation belongs in a specific server-side operation.

Upload validation is opt-in and configured per adapter, so each use case can choose its own policy:

```ts
const storage = createSupabaseFileStorage(client, {
  bucket: 'private-documents',
  validation: { maxSize: 10_000_000, requireSize: true, requireType: true, allowEmpty: false },
})
```

Storage failures are surfaced as `FileStorageError` with a stable `code` and `operation`; validation errors also expose structured issues at `error.details.issues`. Bulk operations keep per-item failures and limit concurrent requests to 4 by default. Pass `{ concurrency }` to `uploadMany`, `downloadMany`, or `getDownloadUrls` to tune the limit. Keep database rollback/compensation and business authorization in the calling use case.

For browser uploads, pass `signal` and/or `onProgress` as the second argument to `upload`. The adapter then requests a signed upload URL and uses `XMLHttpRequest` to report byte progress and abort the transfer. Existing calls continue to use the Supabase SDK upload path. Cancellation stops the client transfer but cannot guarantee that a request which already reached Storage was not committed; adapters without XHR support reject these options with `unsupported_operation`.

Object versioning is a Supabase public-alpha feature. Enable it per bucket and
use `@supabase/supabase-js` 2.116.0 or later. Do not make application logic
depend on this capability: other adapters may not provide it.

Para validar o publicar el paquete, consulta [el procedimiento de release](https://github.com/doscientos-es/files-supabase/blob/main/RELEASING.md).

## Licencia

[Software propietario](./LICENSE). Solicita autorización previa por escrito para usar el paquete a [dev@doscientos.es](mailto:dev@doscientos.es).
