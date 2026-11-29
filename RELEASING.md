# Releases

`@doscientos/files-core` y `@doscientos/files-supabase` son dos paquetes preparados para publicarse que comparten un repositorio y una versión. El core no instala Supabase. El adaptador usa el core local durante desarrollo y declara una dependencia semver normal en el paquete publicado.

## Primera publicación

1. Desde el commit de `main` con CI verde, ejecuta `pnpm release:check`. Prepara los dos tarballs con `pnpm --dir packages/files-core pack` y `pnpm --dir packages/files-supabase pack`, usando un directorio fuera del repositorio.
2. Con una sesión de npm autorizada para `@doscientos` y 2FA, publica primero el tarball de core con `npm publish ARCHIVO.tgz --access public`. Verifica que npm muestre la versión antes de publicar el tarball del adaptador. No uses `npm publish` sobre el directorio del adaptador: es el tarball de `pnpm pack` el que sustituye el protocolo `workspace:`.
3. Solo cuando npm muestre las dos versiones, etiqueta ese mismo commit como `v0.1.0`.
4. Despliega la acción compartida `doscientos-es/actions/npm-auto-release/workspace` y sustituye `workspace-release-v1` en el workflow por el SHA inmutable del commit desplegado. La referencia provisional no existe hasta que se publique la acción.
5. Configura [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) para cada paquete: organización GitHub `doscientos-es`, repo `files`, workflow `release.yml`, entorno `npm-production` y permiso de publicación. Crea el entorno en GitHub restringido a `main` y confirma que el bot puede enviar el commit de versión y la etiqueta.
6. Activa la variable del repositorio `NPM_WORKSPACE_RELEASE=enabled` solo cuando ambas configuraciones estén listas y se autorice publicar. La antigua variable `NPM_TRUSTED_PUBLISHING` ya no activa este workflow. No guardes tokens npm en el repositorio.

## Siguientes versiones

Al integrar cambios en los paquetes en `main`, el workflow prepara una release común. Lee desde la última etiqueta verificada en npm, recoge `feat`, `fix` y `perf` por paquete con `@doscientos/changelog` y conserva las notas bajo `## Unreleased`. Los demás tipos no provocan una release. Para un salto mayor o menor, indica el mismo nuevo número en ambos manifiestos.

El workflow valida el candidato y envía los dos manifiestos, los dos changelogs y la etiqueta en una sola actualización Git. Una segunda ejecución sobre ese commit exacto valida los tarballs y publica core antes que el adaptador con OIDC y procedencia.

Si npm falla a mitad, reintenta con **Run workflow** mientras `main` siga en el commit preparado. Solo publica los paquetes ausentes. Si `main` avanzó, no rebobines la rama ni muevas la etiqueta: concilia primero Git y npm. Una etiqueta preparada no confirma que una versión esté publicada.
