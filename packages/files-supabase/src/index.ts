import type { SupabaseClient } from '@supabase/supabase-js'
import type { BulkResult, DownloadResult, FileObject, FileStorage, FileUrl, ListOptions, PreviewOptions, RemoveInput, UploadInput, UploadResult } from '@doscientos/files-core'

export type SupabaseFileStorageOptions = { bucket: string; defaultSignedUrlExpiry?: number }
function asError(error: unknown): Error { return error instanceof Error ? error : new Error(String(error)) }
function stringMetadata(metadata: unknown): Record<string, string> | undefined {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return undefined
  const entries = Object.entries(metadata).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  return entries.length ? Object.fromEntries(entries) : undefined
}
function fileFromPath(path: string, bucket: string, metadata?: Record<string, string>): FileObject {
  const name = path.split('/').at(-1) ?? path
  return { path, name, contentType: metadata?.contentType ?? 'application/octet-stream', bucket, metadata }
}

export class SupabaseFileStorage implements FileStorage {
  constructor(private readonly client: SupabaseClient, private readonly options: SupabaseFileStorageOptions) {}
  private get bucket() { return this.client.storage.from(this.options.bucket) }

  async upload(input: UploadInput): Promise<UploadResult> {
    const { data, error } = await this.bucket.upload(input.path, input.body, { contentType: input.contentType, cacheControl: input.cacheControl, upsert: input.upsert ?? false, metadata: input.metadata })
    if (error) throw error
    return { file: fileFromPath(data.path, this.options.bucket, input.metadata || input.contentType ? { ...input.metadata, ...(input.contentType ? { contentType: input.contentType } : {}) } : undefined), path: data.path }
  }

  async uploadMany(inputs: readonly UploadInput[]): Promise<BulkResult<UploadResult>> {
    const results = await Promise.allSettled(inputs.map((input) => this.upload(input)))
    return results.reduce<BulkResult<UploadResult>>((result, item, index) => {
      if (item.status === 'fulfilled') result.succeeded.push(item.value)
      else result.failed.push({ input: inputs[index], error: asError(item.reason) })
      return result
    }, { succeeded: [], failed: [] })
  }

  async getDownloadUrl(path: string, options: { expiresIn?: number; download?: boolean | string } = {}): Promise<FileUrl> {
    const expiresIn = options.expiresIn ?? this.options.defaultSignedUrlExpiry ?? 3600
    const { data, error } = await this.bucket.createSignedUrl(path, expiresIn, options.download === undefined ? undefined : { download: options.download })
    if (error) throw error
    return { url: data.signedUrl, expiresAt: new Date(Date.now() + expiresIn * 1000) }
  }

  async getDownloadUrls(paths: readonly string[], options = {}): Promise<BulkResult<FileUrl>> {
    const results = await Promise.allSettled(paths.map((path) => this.getDownloadUrl(path, options)))
    return results.reduce<BulkResult<FileUrl>>((result, item, index) => {
      if (item.status === 'fulfilled') result.succeeded.push(item.value)
      else result.failed.push({ input: paths[index], error: asError(item.reason) })
      return result
    }, { succeeded: [], failed: [] })
  }

  async getPreviewUrl(path: string, options: PreviewOptions = {}): Promise<FileUrl> {
    const expiresIn = options.expiresIn ?? this.options.defaultSignedUrlExpiry ?? 3600
    const transform = options.width || options.height || options.quality || options.resize ? { width: options.width, height: options.height, quality: options.quality, resize: options.resize } : undefined
    const { data, error } = await this.bucket.createSignedUrl(path, expiresIn, { download: options.download, transform })
    if (error) throw error
    return { url: data.signedUrl, expiresAt: new Date(Date.now() + expiresIn * 1000) }
  }

  async download(path: string): Promise<DownloadResult> {
    const { data, error } = await this.bucket.download(path)
    if (error) throw error
    return { body: data, contentType: data.type || null, name: path.split('/').at(-1) ?? null }
  }

  async downloadMany(paths: readonly string[]): Promise<BulkResult<DownloadResult>> {
    const results = await Promise.allSettled(paths.map((path) => this.download(path)))
    return results.reduce<BulkResult<DownloadResult>>((result, item, index) => {
      if (item.status === 'fulfilled') result.succeeded.push(item.value)
      else result.failed.push({ input: paths[index], error: asError(item.reason) })
      return result
    }, { succeeded: [], failed: [] })
  }

  async remove(input: RemoveInput): Promise<void> {
    const path = typeof input === 'string' ? input : input.path
    const { error } = await this.bucket.remove([path])
    if (error) throw error
  }

  async removeMany(inputs: readonly RemoveInput[]): Promise<BulkResult<string>> {
    const paths = inputs.map((input) => typeof input === 'string' ? input : input.path)
    const { data, error } = await this.bucket.remove(paths)
    if (error) return { succeeded: [], failed: paths.map((path) => ({ input: path, error })) }
    return { succeeded: data?.map((item) => item.name) ?? paths, failed: [] }
  }

  async list(options: ListOptions = {}): Promise<readonly FileObject[]> {
    const { data, error } = await this.bucket.list(options.prefix, { limit: options.limit, offset: options.offset, search: options.search })
    if (error) throw error
    return data.map((item) => ({ path: options.prefix ? options.prefix + '/' + item.name : item.name, name: item.name, contentType: item.metadata?.mimetype ?? 'application/octet-stream', size: item.metadata?.size, bucket: this.options.bucket, createdAt: item.created_at ? new Date(item.created_at) : null, updatedAt: item.updated_at ? new Date(item.updated_at) : null, metadata: stringMetadata(item.metadata) }))
  }

  getPublicUrl(path: string): FileUrl {
    const { data } = this.bucket.getPublicUrl(path)
    return { url: data.publicUrl }
  }
}

export function createSupabaseFileStorage(client: SupabaseClient, options: SupabaseFileStorageOptions): FileStorage {
  return new SupabaseFileStorage(client, options)
}
