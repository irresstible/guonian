// 全局搜索接口：公开祝福与照片
import { apiRequest } from './http'

export interface WishSearchResult {
  id: number
  content: string
  authorName: string
  createdAt: string
  replyCount: number
  hasImage: boolean
}

export interface PhotoSearchResult {
  id: number
  description: string
  ownerName: string
  createdAt: string
  url: string
  thumbUrl: string
}

export interface SearchResult {
  ok: true
  wishes: WishSearchResult[]
  photos: PhotoSearchResult[]
}

export const searchAll = (keyword: string): Promise<SearchResult> =>
  apiRequest<SearchResult>(`/search?q=${encodeURIComponent(keyword)}`)
