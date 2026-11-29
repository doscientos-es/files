# Trabajar en Files

- Pon contratos y utilidades independientes del proveedor en `packages/files-core`.
- Mantén las operaciones de Supabase Storage en `packages/files-supabase`. Conserva las políticas de Storage del proyecto consumidor como control de autorización.
- Las pantallas y componentes React van en `doscientos-es/ui`, no en este repositorio.
- Ejecuta `pnpm release:check` antes de abrir un PR. No necesitas un proyecto Supabase ni publicar npm para probar un cambio.
- Consulta [RELEASING.md](RELEASING.md) para el versionado y no pongas tokens npm en el repositorio.
