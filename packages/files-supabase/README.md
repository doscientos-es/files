# @doscientos/files-supabase

Supabase Storage adapter for @doscientos/files-core.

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

Para validar o publicar el paquete, consulta [el procedimiento de release](https://github.com/doscientos-es/files-supabase/blob/main/RELEASING.md).
