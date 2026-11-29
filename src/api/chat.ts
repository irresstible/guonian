// 聊天与好友接口：好友申请、会话消息、已读进度
import { apiRequest } from './http'

export interface ChatReactionDto {
  emoji: string
  count: number
  mine: boolean
}

export interface MessageDto {
  id: number
  senderId: number
  receiverId: number
  content: string
  createdAt: string
  reactions?: ChatReactionDto[]
}

export interface FriendOverviewDto {
  id: number
  account: string
  name: string
  unread: number
  lastMessage: MessageDto | null
}

export interface FriendProfileDto {
  id: number
  account: string
  name: string
  signature: string
  avatarUrl: string | null
  friendSince: string
  joinedAt: string
  wishCount: number
  photoCount: number
}

export interface FriendRequestDto {
  id: number
  from: string
  fromName: string
  to: string
  time: string
}

interface FriendsResponse {
  ok: true
  friends: FriendOverviewDto[]
}

export const fetchChatOverview = (): Promise<FriendsResponse> =>
  apiRequest<FriendsResponse>('/friends')

export const deleteFriend = (friendId: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/friends/${friendId}`, { method: 'DELETE' })

// 好友资料卡：仅好友关系可读取
export const fetchFriendProfile = (
  friendId: number,
): Promise<{ ok: true; profile: FriendProfileDto }> =>
  apiRequest<{ ok: true; profile: FriendProfileDto }>(`/friends/${friendId}/profile`)

export const fetchMessages = (
  friendId: number,
  since?: number,
): Promise<{ ok: true; messages: MessageDto[] }> =>
  apiRequest<{ ok: true; messages: MessageDto[] }>(
    `/friends/${friendId}/messages${since && since > 0 ? `?since=${since}` : ''}`,
  )

export const sendChatMessage = (
  friendId: number,
  content: string,
): Promise<{ ok: true; message: MessageDto }> =>
  apiRequest<{ ok: true; message: MessageDto }>(`/friends/${friendId}/messages`, {
    method: 'POST',
    body: { content },
  })

// 消息表情回应：再次请求即取消
export const toggleMessageReaction = (
  messageId: number,
  emoji: string,
): Promise<{ ok: true; reactions: ChatReactionDto[] }> =>
  apiRequest<{ ok: true; reactions: ChatReactionDto[] }>(`/messages/${messageId}/reactions`, {
    method: 'POST',
    body: { emoji },
  })

export const markChatRead = (friendId: number, lastMessageId: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/friends/${friendId}/read`, {
    method: 'POST',
    body: { lastMessageId },
  })

export const fetchFriendRequests = (): Promise<{ ok: true; requests: FriendRequestDto[] }> =>
  apiRequest<{ ok: true; requests: FriendRequestDto[] }>('/friend-requests')

export const sendFriendRequest = (account: string): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>('/friend-requests', { method: 'POST', body: { account } })

export const acceptFriendRequest = (
  id: number,
): Promise<{ ok: true; friend: { id: number; account: string; name: string } | null }> =>
  apiRequest<{ ok: true; friend: { id: number; account: string; name: string } | null }>(
    `/friend-requests/${id}/accept`,
    { method: 'POST' },
  )

export const rejectFriendRequest = (id: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/friend-requests/${id}/reject`, { method: 'POST' })
