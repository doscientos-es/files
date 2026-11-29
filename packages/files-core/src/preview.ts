import type { FileUrl, PreviewOptions } from './types.js'

export type { PreviewOptions } from './types.js'

export type PreviewProvider = {
  getPreviewUrl(path: string, options?: PreviewOptions): Promise<FileUrl>
}
