# @doscientos/files-supabase

Supabase Storage adapter for @doscientos/files-core.

Supports individual and bulk uploads, downloads, deletion, listing, public URLs, signed URLs and image previews using Supabase transformations.

The adapter does not replace RLS or application authorization. For private files, check identity, tenant and permission on the server before creating signed URLs. downloadMany returns individual results; ZIP creation belongs in a specific server-side operation.

Para validar o publicar el paquete, consulta [el procedimiento de release](https://github.com/doscientos-es/files-supabase/blob/main/RELEASING.md).
