import { FileStorageError, validateFile } from '@doscientos/files-core'
import type {
  BulkResult,
  BulkOptions,
  DownloadResult,
  DownloadUrlOptions,
  FileObject,
  FileStorage,
  FileUrl,
  FileValidationOptions,
  ListOptions,
  PreviewOptions,
  RemoveInput,
  UploadInput,
  UploadResult,
} from '@doscientos/files-core'
import type { SupabaseClient } from '@supabase/supabase-js'

import { runBulk } from './bulk'
import { fileFromPath, stringMetadata } from './file-metadata'
import { asFileStorageError, assertPath } from './storage-errors'

export type SupabaseFileStorageOptions = {
  bucket: string
  defaultSignedUrlExpiry?: number
  validation?: FileValidationOptions
}

export class SupabaseFileStorage implements FileStorage {
  constructor(
    private readonly client: SupabaseClient,
    private readonly options: SupabaseFileStorageOptions,
  ) {
    if (!options.bucket.trim()) throw new TypeError('A non-empty Storage bucket is required.')
    if (
      options.defaultSignedUrlExpiry !== undefined &&
      (!Number.isFinite(options.defaultSignedUrlExpiry) || options.defaultSignedUrlExpiry <= 0)
    ) {
      throw new FileStorageError(
        'invalid_options',
        'create_storage',
        'Signed URL expiry must be a positive number of seconds.',
      )
    }
  }
  private get bucket() {
    return this.client.storage.from(this.options.bucket)
  }

  async upload(input: UploadInput): Promise<UploadResult> {
    assertPath(input.path)
    if (this.options.validation) {
      const result = validateFile(
        { name: input.path.split('/').at(-1), type: input.contentType, body: input.body },
        this.options.validation,
      )
      if (!result.valid) {
        throw new FileStorageError('invalid_file', 'upload', result.errors.join('; '), undefined, {
          issues: result.issues,
        })
      }
    }
    try {
      const { data, error } = await this.bucket.upload(input.path, input.body, {
        contentType: input.contentType,
        cacheControl: input.cacheControl,
        upsert: input.upsert ?? false,
        metadata: input.metadata,
      })
      if (error) throw error
      return {
        file: fileFromPath(
          data.path,
          this.options.bucket,
          input.metadata || input.contentType
            ? {
                ...input.metadata,
                ...(input.contentType ? { contentType: input.contentType } : {}),
              }
            : undefined,
        ),
        path: data.path,
      }
    } catch (error) {
      throw asFileStorageError(error, 'upload')
    }
  }

  async uploadMany(
    inputs: readonly UploadInput[],
    options: BulkOptions = {},
  ): Promise<BulkResult<UploadResult>> {
    return runBulk(inputs, options.concurrency, 'upload_many', 'upload', (input) =>
      this.upload(input),
    )
  }

  async getDownloadUrl(
    path: string,
    options: DownloadUrlOptions = {},
  ): Promise<FileUrl> {
    assertPath(path)
    const expiresIn = options.expiresIn ?? this.options.defaultSignedUrlExpiry ?? 3600
    if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new FileStorageError(
        'invalid_options',
        'get_download_url',
        'Signed URL expiry must be a positive number of seconds.',
      )
    }
    try {
      const { data, error } = await this.bucket.createSignedUrl(
        path,
        expiresIn,
        options.download === undefined ? undefined : { download: options.download },
      )
      if (error) throw error
      return { url: data.signedUrl, expiresAt: new Date(Date.now() + expiresIn * 1000) }
    } catch (error) {
      throw asFileStorageError(error, 'get_download_url')
    }
  }

  async getDownloadUrls(
    paths: readonly string[],
    options: DownloadUrlOptions & BulkOptions = {},
  ): Promise<BulkResult<FileUrl>> {
    const { concurrency, ...urlOptions } = options
    return runBulk(paths, concurrency, 'get_download_urls', 'get_download_url', (path) =>
      this.getDownloadUrl(path, urlOptions),
    )
  }

  async getPreviewUrl(path: string, options: PreviewOptions = {}): Promise<FileUrl> {
    assertPath(path)
    const expiresIn = options.expiresIn ?? this.options.defaultSignedUrlExpiry ?? 3600
    if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new FileStorageError(
        'invalid_options',
        'get_preview_url',
        'Signed URL expiry must be a positive number of seconds.',
      )
    }
    const transform =
      options.width || options.height || options.quality || options.resize
        ? {
            width: options.width,
            height: options.height,
            quality: options.quality,
            resize: options.resize,
          }
        : undefined
    try {
      const { data, error } = await this.bucket.createSignedUrl(path, expiresIn, {
        download: options.download,
        transform,
      })
      if (error) throw error
      return { url: data.signedUrl, expiresAt: new Date(Date.now() + expiresIn * 1000) }
    } catch (error) {
      throw asFileStorageError(error, 'get_preview_url')
    }
  }

  async download(path: string): Promise<DownloadResult> {
    assertPath(path)
    try {
      const { data, error } = await this.bucket.download(path)
      if (error) throw error
      return { body: data, contentType: data.type || null, name: path.split('/').at(-1) ?? null }
    } catch (error) {
      throw asFileStorageError(error, 'download')
    }
  }

  async downloadMany(
    paths: readonly string[],
    options: BulkOptions = {},
  ): Promise<BulkResult<DownloadResult>> {
    return runBulk(paths, options.concurrency, 'download_many', 'download', (path) =>
      this.download(path),
    )
  }

  async remove(input: RemoveInput): Promise<void> {
    const path = typeof input === 'string' ? input : input.path
    assertPath(path)
    try {
      const { error } = await this.bucket.remove([path])
      if (error) throw error
    } catch (error) {
      throw asFileStorageError(error, 'remove')
    }
  }

  async removeMany(inputs: readonly RemoveInput[]): Promise<BulkResult<string>> {
    const paths = inputs.map((input) => (typeof input === 'string' ? input : input.path))
    const invalidPaths = new Map<number, FileStorageError>()
    paths.forEach((path, index) => {
      try {
        assertPath(path)
      } catch (error) {
        invalidPaths.set(index, asFileStorageError(error, 'remove'))
      }
    })
    const validIndexes = paths.map((_, index) => index).filter((index) => !invalidPaths.has(index))
    if (!validIndexes.length) {
      return {
        succeeded: [],
        failed: paths.map((path, index) => ({ input: path, error: invalidPaths.get(index)! })),
      }
    }
    try {
      const validPaths = validIndexes.map((index) => paths[index]!)
      const { data, error } = await this.bucket.remove(validPaths)
      if (error) throw error
      return {
        succeeded: data?.map((item) => item.name) ?? validPaths,
        failed: [...invalidPaths].map(([index, fileError]) => ({
          input: paths[index],
          error: fileError,
        })),
      }
    } catch (error) {
      const normalized = asFileStorageError(error, 'remove')
      return {
        succeeded: [],
        failed: paths.map((path, index) => ({
          input: path,
          error: invalidPaths.get(index) ?? normalized,
        })),
      }
    }
  }

  async list(options: ListOptions = {}): Promise<readonly FileObject[]> {
    if (options.prefix) assertPath(options.prefix)
    try {
      const { data, error } = await this.bucket.list(options.prefix, {
        limit: options.limit,
        offset: options.offset,
        search: options.search,
      })
      if (error) throw error
      return data.map((item) => ({
        path: options.prefix ? options.prefix + '/' + item.name : item.name,
        name: item.name,
        contentType: item.metadata?.mimetype ?? 'application/octet-stream',
        size: item.metadata?.size,
        bucket: this.options.bucket,
        createdAt: item.created_at ? new Date(item.created_at) : null,
        updatedAt: item.updated_at ? new Date(item.updated_at) : null,
        metadata: stringMetadata(item.metadata),
      }))
    } catch (error) {
      throw asFileStorageError(error, 'list')
    }
  }

  getPublicUrl(path: string): FileUrl {
    assertPath(path)
    const { data } = this.bucket.getPublicUrl(path)
    return { url: data.publicUrl }
  }
}

export function createSupabaseFileStorage(
  client: SupabaseClient,
  options: SupabaseFileStorageOptions,
): FileStorage {
  return new SupabaseFileStorage(client, options)
}
