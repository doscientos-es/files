import { assertSafeFilePath, FileStorageError } from '@doscientos/files-core'

export function asFileStorageError(error: unknown, operation: string): FileStorageError {
  if (error instanceof FileStorageError) return error
  return new FileStorageError(
    'provider_error',
    operation,
    `Storage ${operation.replaceAll('_', ' ')} failed.`,
    { cause: error },
  )
}

export function assertPath(path: string): void {
  try {
    assertSafeFilePath(path)
  } catch (error) {
    throw asFileStorageError(error, 'validate_path')
  }
}
