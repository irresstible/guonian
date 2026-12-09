// 全局异常过滤器：任何异常统一转成 { ok:false, error:{code,message,details} }（与原 onError 语义一致）。
// 已知 ApiError 走原样映射；Nest 自身 BadRequestException（如 JSON 解析失败）与
// multer/SyntaxError 映射为 VALIDATION_ERROR；未知异常只记日志，对外不暴露堆栈。
import {
  type ArgumentsHost,
  BadRequestException,
  Catch,
  type ExceptionFilter,
  HttpException,
  NotFoundException,
} from '@nestjs/common'
import type { Request, Response } from 'express'
import type { MulterError } from 'multer'
import { ApiError, errorResponse } from './errors'

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>()

    if (exception instanceof ApiError) return errorResponse(res, exception)

    // Nest 对未匹配路由抛 NotFoundException：映射回原契约的 JSON 404 结构
    if (exception instanceof NotFoundException) {
      const req = host.switchToHttp().getRequest<Request>()
      return errorResponse(
        res,
        new ApiError(404, 'NOT_FOUND', `接口不存在：${req.method} ${req.originalUrl}`),
      )
    }

    // express.json / bodyParser 对非法 JSON 抛出的错误（Nest 包装为 BadRequestException）
    // 消息统一为原契约文案，与 Express 版保持一致
    if (exception instanceof BadRequestException) {
      return errorResponse(res, new ApiError(400, 'VALIDATION_ERROR', '请求体必须是合法的 JSON'))
    }

    // multipart 上传大小/字段错误
    const multerErr = exception as Partial<MulterError>
    if (multerErr?.name === 'MulterError' || typeof multerErr?.code === 'string') {
      const message =
        multerErr.code === 'LIMIT_FILE_SIZE' ? '上传文件大小超出限制' : '上传格式不正确'
      return errorResponse(res, new ApiError(400, 'VALIDATION_ERROR', message))
    }

    // 保险：直接冒出的 JSON 解析 SyntaxError
    if (exception instanceof SyntaxError && 'body' in (exception as object)) {
      return errorResponse(res, new ApiError(400, 'VALIDATION_ERROR', '请求体必须是合法的 JSON'))
    }

    console.error('[unhandled]', exception)
    return errorResponse(res, new ApiError(500, 'INTERNAL', '服务器内部错误'))
  }
}
