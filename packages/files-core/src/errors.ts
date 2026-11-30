export type FileStorageErrorCode =
  | 'invalid_file'
  | 'invalid_options'
  | 'invalid_path'
  | 'aborted'
  | 'unsupported_operation'
  | 'provider_error'

export class FileStorageError extends Error {
  readonly name = 'FileStorageError'

  constructor(
    readonly code: FileStorageErrorCode,
    readonly operation: string,
    message: string,
    options?: ErrorOptions,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message, options)
  }
}
