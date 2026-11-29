# Doscientos Files

Un workspace, dos paquetes:

| Paquete | Para qué sirve |
| --- | --- |
| [`@doscientos/files-core`](packages/files-core) | Contratos y utilidades de archivos, sin dependencia de Supabase ni de React. |
| [`@doscientos/files-supabase`](packages/files-supabase) | Adaptador de los contratos a Supabase Storage. |

El repositorio no contiene interfaz. Los componentes visuales reutilizables viven en [doscientos-es/ui](https://github.com/doscientos-es/ui).

## Desarrollo

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm release:check
```

La CI prueba ambos paquetes como workspace. No requiere credenciales, un proyecto Supabase ni una versión ya publicada en npm. Para publicar, consulta [RELEASING.md](RELEASING.md).
