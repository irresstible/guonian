// 图片压缩工具：统一缩放到最长边限制，降低上传体积与存储占用
export interface CompressOptions {
  // 最长边像素，超出则等比缩小
  maxEdge?: number
  // JPEG 质量，0-1
  quality?: number
  // JPEG 不支持透明，先铺底色避免透明区域变黑
  background?: string
}

type CanvasOptions = Omit<CompressOptions, 'quality'>

// 把图片文件绘制到缩放后的画布上
const renderToCanvas = (
  file: File,
  { maxEdge = 1600, background = '#fff' }: CanvasOptions = {},
): Promise<HTMLCanvasElement> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()

    img.onload = () => {
      URL.revokeObjectURL(url)
      const scale = Math.min(1, maxEdge / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)

      const ctx = canvas.getContext('2d')
      if (!ctx) {
        reject(new Error('画布不可用'))
        return
      }

      ctx.fillStyle = background
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      resolve(canvas)
    }

    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('图片解码失败'))
    }

    img.src = url
  })

// 输出 DataURL：本地相册等场景使用
export const compressImage = async (
  file: File,
  { quality = 0.82, ...options }: CompressOptions = {},
): Promise<string> => {
  const canvas = await renderToCanvas(file, options)
  return canvas.toDataURL('image/jpeg', quality)
}

// 检测浏览器能否输出 WebP：能则优先使用，同画质体积通常比 JPEG 小 25%-35%
const supportsWebp = (canvas: HTMLCanvasElement): boolean =>
  canvas.toDataURL('image/webp').startsWith('data:image/webp')

// 输出 Blob：上传到服务端时使用，避免 base64 膨胀
export const compressImageToBlob = async (
  file: File,
  { quality = 0.82, ...options }: CompressOptions = {},
): Promise<Blob> => {
  const canvas = await renderToCanvas(file, options)
  const mime = supportsWebp(canvas) ? 'image/webp' : 'image/jpeg'
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('图片压缩失败'))),
      mime,
      quality,
    )
  })
}
