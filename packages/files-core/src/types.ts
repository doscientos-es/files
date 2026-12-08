export type FileSource = Blob | ArrayBuffer | Uint8Array
export type FileVisibility = 'public' | 'private'
export type FileObject = {
  id?: string
  path: string
  name: string
  contentType: string
  size?: number
  bucket?: string
  etag?: string | null
  checksum?: string | null
  metadata?: Readonly<Record<string, string>>
  createdAt?: Date | null
  updatedAt?: Date | null
  /** Provider object version, when the storage backend supports it. */
  versionId?: string | null
  /** True when this object is the current provider version. */
  isCurrent?: boolean
}
export type UploadInput = {
  path: string
  body: FileSource
  contentType?: string
  cacheControl?: string
  upsert?: boolean
  metadata?: Readonly<Record<string, string>>
}
export type UploadProgress = {
  loadedBytes: number
  totalBytes: number | null
  percentage: number | null
}
export type UploadOptions = {
  signal?: AbortSignal
  onProgress?: (progress: UploadProgress) => void
}
export type UploadResult = { file: FileObject; path: string }
export type DownloadUrlOptions = { expiresIn?: number; download?: boolean | string }
export type VersionedFileRef = { path: string; versionId: string }
export type PreviewOptions = DownloadUrlOptions & {
  width?: number
  height?: number
  quality?: number
  resize?: 'cover' | 'contain' | 'fill'
}
export type FileUrl = { url: string; expiresAt?: Date | null }
export type DownloadResult = {
  body: Blob | ArrayBuffer | Uint8Array
  contentType?: string | null
  name?: string | null
}
export type ListOptions = { prefix?: string; limit?: number; offset?: number; search?: string }
export type BulkOptions = {
  /** Maximum concurrent operations. Defaults to a conservative limit of 4. */ concurrency?: number
}
export type RemoveInput = string | { path: string }
export type BulkResult<T> = { succeeded: T[]; failed: Array<{ input: unknown; error: Error }> }
export interface FileStorage {
  /** Optional provider-native recovery for overwritten or deleted objects. */
  readonly objectVersions?: ObjectVersioning
  upload(input: UploadInput, options?: UploadOptions): Promise<UploadResult>
  uploadMany(
    inputs: readonly UploadInput[],
    options?: BulkOptions,
  ): Promise<BulkResult<UploadResult>>
  getDownloadUrl(path: string, options?: DownloadUrlOptions): Promise<FileUrl>
  getDownloadUrls(
    paths: readonly string[],
    options?: DownloadUrlOptions & BulkOptions,
  ): Promise<BulkResult<FileUrl>>
  getPreviewUrl(path: string, options?: PreviewOptions): Promise<FileUrl>
  download(path: string): Promise<DownloadResult>
  downloadMany(paths: readonly string[], options?: BulkOptions): Promise<BulkResult<DownloadResult>>
  remove(input: RemoveInput): Promise<void>
  removeMany(inputs: readonly RemoveInput[]): Promise<BulkResult<string>>
  list(options?: ListOptions): Promise<readonly FileObject[]>
  getPublicUrl(path: string): FileUrl
}

export type ObjectVersion = FileObject & {
  versionId: string
  archivedAt?: Date | null
  isDeleteMarker?: boolean
  isVersioned?: boolean
}

export interface ObjectVersioning {
  readonly supported: true
  listVersions(path: string): Promise<readonly ObjectVersion[]>
  downloadVersion(path: string, versionId: string): Promise<DownloadResult>
  getDownloadUrlForVersion(
    path: string,
    versionId: string,
    options?: DownloadUrlOptions,
  ): Promise<FileUrl>
  /** Recover an object in place. The provider may permanently consume the source version ID. */
  recoverVersion(path: string, versionId: string): Promise<UploadResult>
  deleteVersion(path: string, versionId: string): Promise<void>
}
export type DocumentVersion = {
  id: string
  documentId: string
  version: number
  file: FileObject
  status: 'draft' | 'ready' | 'archived' | 'failed'
  createdBy?: string | null
  createdAt?: Date | null
  metadata?: Readonly<Record<string, unknown>>
  changeSummary?: string | null
  sourceVersionId?: string | null
}
export type DocumentRecord = {
  id: string
  name: string
  entityType: string
  entityId: string
  currentVersionId?: string | null
  versions?: readonly DocumentVersion[]
  metadata?: Readonly<Record<string, unknown>>
}
export type CreateDocumentVersionInput = {
  documentId: string
  file: FileObject
  version?: number
  status?: DocumentVersion['status']
  createdBy?: string | null
  metadata?: Readonly<Record<string, unknown>>
  changeSummary?: string | null
  sourceVersionId?: string | null
}

export type RestoreDocumentVersionInput = {
  documentId: string
  versionId: string
  expectedCurrentVersionId?: string | null
  changeSummary?: string | null
  createdBy?: string | null
}
export interface DocumentVersionStore {
  listVersions(documentId: string): Promise<readonly DocumentVersion[]>
  getCurrentVersion(documentId: string): Promise<DocumentVersion | null>
  createVersion(input: CreateDocumentVersionInput): Promise<DocumentVersion>
  setCurrentVersion(documentId: string, versionId: string): Promise<void>
  /** Creates a new current business revision without removing or changing the source revision. */
  restoreVersion?(input: RestoreDocumentVersionInput): Promise<DocumentVersion>
}
