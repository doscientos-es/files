# Doscientos Files

Un workspace, dos paquetes:

| Paquete                                                 | Para qué sirve                                                                                        |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| [`@doscientos/files-core`](packages/files-core)         | Contratos y utilidades de archivos, sin dependencia de Supabase ni de React.                          |
| [`@doscientos/files-supabase`](packages/files-supabase) | Adaptador de los contratos a Supabase Storage, incluyendo recuperación opcional de versiones físicas. |

El repositorio no contiene interfaz. Los componentes visuales reutilizables viven en [doscientos-es/ui](https://github.com/doscientos-es/ui).

Las revisiones de negocio deben conservar rutas físicas inmutables y un registro
de revisiones en la aplicación. El versionado nativo de Supabase Storage es una
capa adicional de recuperación para sobrescrituras y borrados accidentales.

## Desarrollo

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm release:check
```

La CI prueba ambos paquetes como workspace. No requiere credenciales, un proyecto Supabase ni una versión ya publicada en npm. Para publicar, consulta [RELEASING.md](RELEASING.md).

## Licencia

[Software propietario](./LICENSE). Que el código sea público no concede permiso
para usarlo. Solicita autorización previa por escrito a [dev@doscientos.es](mailto:dev@doscientos.es).
