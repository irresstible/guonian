// 业务数据类型集中定义：api 层与 stores 共用，避免各写一份导致不一致

// 祝福下的一条回复
export interface WishReply {
  id: number
  name: string
  content: string
  time: string
  // 指向的楼层 id：null 表示根楼层；卡片据此构建多层折叠楼
  parentId: number | null
  // 回复者账号：用于判断能否撤回
  author?: string
  // 回复者头像：没有则回退到昵称首字
  avatar?: string
  // 回复附带的动图地址
  image?: string
}

// 一条祝福
export interface Wish {
  id: number
  name: string
  content: string
  time: string
  // 发布者账号：用于判断是否本人发布（历史数据可能没有该字段）
  owner?: string
  // 发布时的头像快照（DataURL），没有则回退到昵称首字
  avatar?: string
  // 祝福附带的动图地址
  image?: string
  // 是否匿名发布：匿名祝福不展示发布者
  isAnonymous?: boolean
  // 当前登录用户是否就是发布者
  mine?: boolean
  // 表情回应：表情 -> 累计数量
  reactionCounts?: Record<string, number>
  // 当前用户已回应的表情
  myReactions?: string[]
  // 该祝福下的回复，按时间正序
  replies: WishReply[]
}

// 一张相册照片
export interface AlbumPhoto {
  id: number
  // 图片地址：服务端返回的受控访问地址
  url: string
  // 列表缩略图：为空时使用原图
  thumbUrl?: string
  description: string
  createdAt: string
  // 上传者账号：只有本人能编辑/删除；历史数据和演示照片没有该字段
  owner?: string
  // 喜欢数与当前用户是否已喜欢
  likeCount?: number
  liked?: boolean
  // 评论：按时间正序
  comments?: PhotoComment[]
}

export interface PhotoComment {
  id: number
  name: string
  content: string
  time: string
  // 评论者账号：用于判断本人能否删除
  author?: string
  avatar?: string
}

// 好友
export interface Friend {
  id: number
  // 展示名：优先注册昵称
  name: string
  // 好友账号：新好友才有，用于和注册账号一一对应
  account?: string
  // 会话置顶：仅影响本人
  pinned?: boolean
  // 会话免打扰：仅影响本人
  muted?: boolean
  // 自己在该会话里最后读到哪条消息：用于会话内未读分割线
  lastReadId?: number
}

// 消息表情回应
export interface ChatReaction {
  emoji: string
  count: number
  mine: boolean
}

// 消息类型：文本 / 图片 / 贴纸
export type ChatMessageKind = 'text' | 'image' | 'sticker'

// 被引用消息的摘要
export interface ChatReplyPreview {
  id: number
  senderId: number
  content: string
  kind: ChatMessageKind
  revoked: boolean
  imageUrl?: string | null
}

// 一条聊天消息
export interface ChatMessage {
  id: number
  // me = 自己发的，friend = 好友发的；新消息以 author 判断归属，from 兼容旧数据
  from: 'me' | 'friend'
  // 发送者账号：切换账号后据此判断消息在左侧还是右侧
  author?: string
  content: string
  time: string
  // 消息日期（YYYY-MM-DD）：用于会话里的日期分隔线，旧消息可能没有
  date?: string
  // 发送时间戳（毫秒）：用于判断撤回时限
  at?: number
  // 表情回应：双方都能添加
  reactions?: ChatReaction[]
  // 消息类型，缺省按文本处理
  kind?: ChatMessageKind
  // 图片消息地址；撤回后为空
  imageUrl?: string | null
  // 是否已撤回
  revoked?: boolean
  // 引用回复：被引用消息的摘要
  replyTo?: ChatReplyPreview | null
  // @提及的用户 id
  mentions?: number[]
  // 自己发出的消息对方是否已读
  read?: boolean
  // 客户端幂等键：重试与实时回声去重用
  clientId?: string | null
  // 本地发送失败状态：仅存在于当前页面，服务端不会返回
  status?: 'failed'
}

// 用户个人资料
export interface UserProfile {
  nickname: string
  signature: string
  // DataURL；空字符串表示未设置头像
  avatar: string
}
