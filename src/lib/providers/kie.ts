/**
 * Kie.ai GPT Image 2 provider.
 *
 * Market tasks are asynchronous:
 *   POST /api/v1/jobs/createTask
 *   GET  /api/v1/jobs/recordInfo?taskId=...
 *
 * Image-to-image requires public input_urls. Local ClipForge images arrive as
 * data URIs and are uploaded once through Kie's base64 upload service.
 */
import { BaseProvider, ProviderError } from './base'
import type {
  ProviderConfig,
  ImageOptions,
  ImageResult,
  VideoResult,
  TaskStatus,
  Model,
  MediaType,
} from './types'

interface KieEnvelope {
  code?: number
  msg?: string
  message?: string
  data?: Record<string, unknown>
  [key: string]: unknown
}

export function toKieAspectRatio(width?: number, height?: number): string {
  const w = width ?? 1
  const h = height ?? 1
  const ratio = w / h
  if (ratio >= 2) return '16:9'
  if (ratio >= 1.15) return '4:3'
  if (ratio <= 0.7) return '9:16'
  if (ratio <= 0.9) return '3:4'
  return '1:1'
}

export function collectKieResultUrls(value: unknown): string[] {
  const urls: string[] = []
  const visit = (item: unknown) => {
    if (typeof item === 'string') {
      const text = item.trim()
      if (text.startsWith('{') || text.startsWith('[')) {
        try {
          visit(JSON.parse(text))
          return
        } catch {}
      }
      if (/^https?:\/\//i.test(text)) urls.push(text)
      return
    }
    if (Array.isArray(item)) {
      item.forEach(visit)
      return
    }
    if (!item || typeof item !== 'object') return
    const record = item as Record<string, unknown>
    for (const [key, nested] of Object.entries(record)) {
      if ([
        'resultUrls',
        'urls',
        'imageUrls',
        'images',
        'outputMediaUrls',
        'mediaUrl',
        'url',
        'imageUrl',
      ].includes(key)) {
        visit(nested)
      } else if (nested && typeof nested === 'object') {
        visit(nested)
      }
    }
  }
  visit(value)
  return [...new Set(urls)]
}

export class KieProvider extends BaseProvider {
  readonly name = 'kie'
  readonly displayName = 'Kie.ai'
  private readonly uploadBaseUrl: string
  private readonly uploadCache = new Map<string, Promise<string>>()

  constructor(config: ProviderConfig) {
    super({
      ...config,
      baseUrl: (config.baseUrl || 'https://api.kie.ai').replace(/\/$/, ''),
      timeout: config.timeout ?? 60000,
    })
    this.uploadBaseUrl = String(
      config.extra?.uploadBaseUrl || 'https://kieai.redpandaai.co'
    ).replace(/\/$/, '')
  }

  async generateImage(options: ImageOptions): Promise<ImageResult> {
    const model = options.modelId || (
      options.mode === 'image-to-image'
        ? 'gpt-image-2-image-to-image'
        : 'gpt-image-2-text-to-image'
    )
    const isImageToImage = options.mode === 'image-to-image' || Boolean(options.referenceImageUrl)
    if (isImageToImage && !options.referenceImageUrl) {
      throw new ProviderError('KIE 图生图缺少参考图片', 'BAD_REFERENCE', this.name)
    }

    const inputUrls = isImageToImage
      ? [await this.ensurePublicImage(options.referenceImageUrl!)]
      : []
    const aspectRatio = String(
      options.extra?.aspect_ratio || toKieAspectRatio(options.width, options.height)
    )
    const resolution = String(options.extra?.resolution || '1K')
    const input = {
      prompt: options.prompt,
      ...(inputUrls.length ? { input_urls: inputUrls } : {}),
      aspect_ratio: aspectRatio,
      resolution,
    }
    const created = await this.request<KieEnvelope>('/api/v1/jobs/createTask', {
      method: 'POST',
      body: { model, input },
      timeout: 60000,
    })
    this.assertBusinessSuccess(created, '创建 KIE 生图任务失败')
    const taskId = String(
      created.data?.taskId ||
      created.data?.task_id ||
      created.taskId ||
      created.task_id ||
      ''
    )
    if (!taskId) {
      throw new ProviderError('KIE 响应缺少 taskId', 'NO_TASK_ID', this.name)
    }

    const finalStatus = await this.pollTaskStatus(taskId, {
      interval: 3000,
      maxAttempts: 200,
    })
    const result = this.requireResult(finalStatus.result)
    result.modelId = model
    return result as ImageResult
  }

  async generateVideo(): Promise<VideoResult> {
    throw new ProviderError('KIE Provider 当前只接入 GPT Image 2 生图', 'NOT_SUPPORTED', this.name)
  }

  async getTaskStatus(taskId: string): Promise<TaskStatus> {
    const response = await this.request<KieEnvelope>(
      `/api/v1/jobs/recordInfo?taskId=${encodeURIComponent(taskId)}`,
      { timeout: 30000 }
    )
    this.assertBusinessSuccess(response, '查询 KIE 生图任务失败')
    const data = response.data ?? {}
    const rawState = String(data.state || data.status || '').toLowerCase()
    const status =
      rawState === 'success'
        ? 'completed'
        : rawState === 'fail' || rawState === 'failed'
          ? 'failed'
          : 'processing'
    const error = String(
      data.failMsg ||
      data.errorMessage ||
      data.error ||
      response.msg ||
      ''
    ) || undefined
    const base: TaskStatus = {
      taskId,
      status,
      progress: status === 'completed' ? 100 : undefined,
      error,
      extra: { rawState },
    }
    if (status === 'completed') {
      const imageUrls = [
        ...collectKieResultUrls(data.resultJson),
        ...collectKieResultUrls(data.response),
        ...collectKieResultUrls({
          resultUrls: data.resultUrls,
          outputMediaUrls: data.outputMediaUrls,
          imageUrls: data.imageUrls,
        }),
      ]
      const uniqueUrls = [...new Set(imageUrls)]
      if (uniqueUrls.length > 0) {
        base.result = {
          taskId,
          imageUrls: uniqueUrls,
          modelId: '',
        }
      }
    }
    return base
  }

  async listModels(mediaType?: MediaType): Promise<Model[]> {
    if (mediaType === 'video') return []
    return [
      {
        id: 'gpt-image-2-image-to-image',
        name: 'GPT Image 2 图生图',
        description: 'Kie.ai GPT Image 2，支持参考图、商品保真和平台视觉改造',
        modes: ['image-to-image'],
        mediaType: 'image',
        provider: this.name,
      },
      {
        id: 'gpt-image-2-text-to-image',
        name: 'GPT Image 2 文生图',
        description: 'Kie.ai GPT Image 2 文生图',
        modes: ['text-to-image'],
        mediaType: 'image',
        provider: this.name,
      },
    ]
  }

  private assertBusinessSuccess(response: KieEnvelope, context: string): void {
    if (response.code == null || response.code === 200 || response.code === 0) return
    throw new ProviderError(
      `${context}: ${response.msg || response.message || `code ${response.code}`}`,
      'KIE_API_ERROR',
      this.name
    )
  }

  private ensurePublicImage(reference: string): Promise<string> {
    if (/^https?:\/\//i.test(reference)) return Promise.resolve(reference)
    if (!reference.startsWith('data:')) {
      throw new ProviderError('KIE 参考图必须是公开 URL 或 data URI', 'BAD_REFERENCE', this.name)
    }
    const cached = this.uploadCache.get(reference)
    if (cached) return cached
    const pending = this.uploadDataUri(reference)
    this.uploadCache.set(reference, pending)
    return pending
  }

  private async uploadDataUri(reference: string): Promise<string> {
    const mime = reference.slice(5, reference.indexOf(';')) || 'image/png'
    const extension = mime.includes('jpeg') || mime.includes('jpg')
      ? 'jpg'
      : mime.includes('webp')
        ? 'webp'
        : 'png'
    const response = await this.postUpload({
      base64Data: reference,
      uploadPath: 'clipforge/article-reference',
      fileName: `product-reference.${extension}`,
    })
    const url = String(
      response.data?.downloadUrl ||
      response.data?.fileUrl ||
      response.data?.url ||
      response.downloadUrl ||
      response.fileUrl ||
      response.url ||
      ''
    )
    if (!url) {
      throw new ProviderError('KIE 参考图上传成功但没有返回 URL', 'NO_UPLOAD_URL', this.name)
    }
    return url
  }

  private async postUpload(body: Record<string, unknown>): Promise<KieEnvelope> {
    let lastError: unknown
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 60000)
      try {
        const response = await fetch(`${this.uploadBaseUrl}/api/file-base64-upload`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.config.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        })
        const text = await response.text()
        const parsed = (text ? JSON.parse(text) : {}) as KieEnvelope
        if (!response.ok) {
          throw new ProviderError(
            `KIE 参考图上传失败: HTTP ${response.status} ${parsed.msg || parsed.message || ''}`,
            'UPLOAD_FAILED',
            this.name,
            response.status
          )
        }
        this.assertBusinessSuccess(parsed, 'KIE 参考图上传失败')
        return parsed
      } catch (error) {
        lastError = error
        if (error instanceof ProviderError && error.statusCode && error.statusCode < 500) throw error
        if (attempt < 2) await this.sleep(500 * Math.pow(2, attempt))
      } finally {
        clearTimeout(timer)
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new ProviderError('KIE 参考图上传失败', 'UPLOAD_FAILED', this.name)
  }
}
