import type { FileSource } from './types.js'
export type FileValidationOptions = { maxSize?: number; allowedTypes?: readonly string[]; allowedExtensions?: readonly string[] }
export type FileValidationResult = { valid: true } | { valid: false; errors: readonly string[] }
function sourceSize(source: FileSource): number | undefined {
  if (source instanceof Blob) return source.size
  if (source instanceof ArrayBuffer) return source.byteLength
  if (source instanceof Uint8Array) return source.byteLength
  return undefined
}
export function validateFile(file: { name?: string; type?: string; size?: number; body?: FileSource }, options: FileValidationOptions = {}): FileValidationResult {
  const errors: string[] = []
  const size = file.size ?? (file.body ? sourceSize(file.body) : undefined)
  if (options.maxSize !== undefined && size !== undefined && size > options.maxSize) errors.push('File exceeds the maximum size of ' + options.maxSize + ' bytes')
  if (options.allowedTypes?.length && file.type && !options.allowedTypes.includes(file.type)) errors.push('File type ' + file.type + ' is not allowed')
  if (options.allowedExtensions?.length && file.name) {
    const extension = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase() : ''
    if (!options.allowedExtensions.map((item) => item.toLowerCase()).includes(extension)) errors.push('File extension ' + (extension || '(none)') + ' is not allowed')
  }
  return errors.length ? { valid: false, errors } : { valid: true }
}
