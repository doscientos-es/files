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
  ObjectVersion,
  ObjectVersioning,
  PreviewOptions,
  RemoveInput,
  UploadInput,
  UploadOptions,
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
  readonly objectVersions: ObjectVersioning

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
    this.objectVersions = new SupabaseObjectVersioning(() => this.bucket, this.options.bucket, this.options)
  }
  private get bucket() {
    return this.client.storage.from(this.options.bucket)
  }

  async upload(input: UploadInput, uploadOptions: UploadOptions = {}): Promise<UploadResult> {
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
      if (uploadOptions.signal?.aborted) {
        throw new FileStorageError('aborted', 'upload', 'File upload was aborted.')
      }
      if (uploadOptions.onProgress || uploadOptions.signal) {
        if (typeof XMLHttpRequest === 'undefined') {
          throw new FileStorageError(
            'unsupported_operation',
            'upload',
            'Progress and cancellation require XMLHttpRequest support.',
          )
        }
        const { data, error } = await this.bucket.createSignedUploadUrl(input.path, {
          upsert: input.upsert ?? false,
        })
        if (error) throw error
        if (!data) throw new Error('Supabase did not return a signed upload URL.')
        await uploadToSignedUrl(data.signedUrl, input, uploadOptions)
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
      }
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

  async getDownloadUrl(path: string, options: DownloadUrlOptions = {}): Promise<FileUrl> {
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

type VersionedBucket = {
  listV2(input: Record<string, unknown>): Promise<{ data: unknown[] | null; error: unknown }>
  download(path: string, options?: Record<string, unknown>): Promise<{ data: Blob | null; error: unknown }>
  createSignedUrl(
    path: string,
    expiresIn: number,
    options?: Record<string, unknown>,
  ): Promise<{ data: { signedUrl: string } | null; error: unknown }>
  move(
    source: string,
    destination: string,
    options?: Record<string, unknown>,
  ): Promise<{ data: { path?: string } | null; error: unknown }>
  remove(inputs: readonly (string | { path: string; versionId: string })[]): Promise<{
    data: unknown[] | null
    error: unknown
  }>
}

class SupabaseObjectVersioning implements ObjectVersioning {
  readonly supported = true as const

  constructor(
    private readonly getBucket: () => unknown,
    private readonly bucketName: string,
    private readonly options: SupabaseFileStorageOptions,
  ) {}

  private get bucket(): VersionedBucket {
    return this.getBucket() as VersionedBucket
  }

  async listVersions(path: string): Promise<readonly ObjectVersion[]> {
    assertPath(path)
    try {
      const { data, error } = await this.bucket.listV2({
        prefix: path,
        exactMatch: true,
        noncurrentVersions: 'include',
        deleteMarkers: 'include',
      })
      if (error) throw error
      return (data ?? []).map((entry) => toObjectVersion(entry, path, this.bucketName))
    } catch (error) {
      throw asFileStorageError(error, 'list_object_versions')
    }
  }

  async downloadVersion(path: string, versionId: string): Promise<DownloadResult> {
    assertPath(path)
    assertVersionId(versionId)
    try {
      const { data, error } = await this.bucket.download(path, { versionId })
      if (error) throw error
      if (!data) throw new Error('Supabase did not return the requested object version.')
      return { body: data, contentType: data.type || null, name: path.split('/').at(-1) ?? null }
    } catch (error) {
      throw asFileStorageError(error, 'download_object_version')
    }
  }

  async getDownloadUrlForVersion(
    path: string,
    versionId: string,
    options: DownloadUrlOptions = {},
  ): Promise<FileUrl> {
    assertPath(path)
    assertVersionId(versionId)
    const expiresIn = options.expiresIn ?? this.options.defaultSignedUrlExpiry ?? 3600
    if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new FileStorageError(
        'invalid_options',
        'get_object_version_url',
        'Signed URL expiry must be a positive number of seconds.',
      )
    }
    try {
      const { data, error } = await this.bucket.createSignedUrl(path, expiresIn, {
        versionId,
        ...(options.download === undefined ? {} : { download: options.download }),
      })
      if (error) throw error
      if (!data) throw new Error('Supabase did not return a signed URL.')
      return { url: data.signedUrl, expiresAt: new Date(Date.now() + expiresIn * 1000) }
    } catch (error) {
      throw asFileStorageError(error, 'get_object_version_url')
    }
  }

  async restoreVersion(path: string, versionId: string): Promise<UploadResult> {
    assertPath(path)
    assertVersionId(versionId)
    try {
      const { data, error } = await this.bucket.move(path, path, { sourceVersionId: versionId })
      if (error) throw error
      return {
        path: data?.path ?? path,
        file: fileFromPath(data?.path ?? path, this.bucketName),
      }
    } catch (error) {
      throw asFileStorageError(error, 'restore_object_version')
    }
  }

  async deleteVersion(path: string, versionId: string): Promise<void> {
    assertPath(path)
    assertVersionId(versionId)
    try {
      const { error } = await this.bucket.remove([{ path, versionId }])
      if (error) throw error
    } catch (error) {
      throw asFileStorageError(error, 'delete_object_version')
    }
  }
}

function assertVersionId(versionId: string): void {
  if (!versionId.trim()) {
    throw new FileStorageError('invalid_options', 'object_version', 'A version ID is required.')
  }
}

function toObjectVersion(entry: unknown, fallbackPath: string, bucket: string): ObjectVersion {
  const value = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {}
  const path = typeof value.name === 'string' ? value.name : fallbackPath
  const versionId = typeof value.version === 'string' ? value.version : ''
  if (!versionId) throw new Error('Supabase returned an object without a version ID.')
  return {
    ...fileFromPath(path, bucket, stringMetadata(value.metadata)),
    versionId,
    isCurrent: value.archived_at == null,
    archivedAt: typeof value.archived_at === 'string' ? new Date(value.archived_at) : null,
    isDeleteMarker: value.is_delete_marker === true,
    isVersioned: value.is_versioned !== false,
  }
}

function uploadToSignedUrl(url: string, input: UploadInput, options: UploadOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    let settled = false
    const cleanup = () => options.signal?.removeEventListener('abort', abort)
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      cleanup()
      if (error) reject(error)
      else resolve()
    }
    const abort = () => {
      request.abort()
      finish(new FileStorageError('aborted', 'upload', 'File upload was aborted.'))
    }

    request.open('PUT', url)
    request.upload.onprogress = (event) => {
      if (!options.onProgress) return
      const totalBytes = event.lengthComputable && event.total > 0 ? event.total : null
      try {
        options.onProgress({
          loadedBytes: event.loaded,
          totalBytes,
          percentage:
            totalBytes === null
              ? null
              : Math.min(100, Math.floor((event.loaded / totalBytes) * 100)),
        })
      } catch {
        // A consumer's progress callback must not interrupt the storage request.
      }
    }
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) finish()
      else finish(new Error(`Supabase Storage upload failed with status ${request.status}.`))
    }
    request.onerror = () => finish(new Error('Supabase Storage upload request failed.'))
    request.onabort = () =>
      finish(new FileStorageError('aborted', 'upload', 'File upload was aborted.'))

    if (input.body instanceof Blob) {
      const formData = new FormData()
      formData.append('cacheControl', input.cacheControl ?? '3600')
      if (input.metadata) formData.append('metadata', JSON.stringify(input.metadata))
      formData.append('', input.body)
      if (input.upsert) request.setRequestHeader('x-upsert', 'true')
      options.signal?.addEventListener('abort', abort, { once: true })
      if (options.signal?.aborted) abort()
      else request.send(formData)
      return
    }

    request.setRequestHeader('cache-control', `max-age=${input.cacheControl ?? '3600'}`)
    request.setRequestHeader('content-type', input.contentType ?? 'application/octet-stream')
    if (input.upsert) request.setRequestHeader('x-upsert', 'true')
    if (input.metadata) {
      const bytes = new TextEncoder().encode(JSON.stringify(input.metadata))
      let binary = ''
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
      }
      request.setRequestHeader('x-metadata', btoa(binary))
    }
    options.signal?.addEventListener('abort', abort, { once: true })
    if (options.signal?.aborted) abort()
    else request.send(input.body as XMLHttpRequestBodyInit)
  })
}

export function createSupabaseFileStorage(
  client: SupabaseClient,
  options: SupabaseFileStorageOptions,
): FileStorage {
  return new SupabaseFileStorage(client, options)
}
