// 业务数据类型集中定义：api 层与 stores 共用，避免各写一份导致不一致

// 祝福下的一条回复
export interface WishReply {
  id: number
  name: string
  content: string
  time: string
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
  // 图片地址：演示图是打包后的 URL，用户上传的是 DataURL
  url: string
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
}

// 消息表情回应
export interface ChatReaction {
  emoji: string
  count: number
  mine: boolean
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
  // 表情回应：双方都能添加
  reactions?: ChatReaction[]
}

// 好友申请：全局共享，发送后需对方同意才会成为好友
export interface FriendRequest {
  id: number
  // 发起方账号与展示名
  from: string
  fromName: string
  // 接收方账号
  to: string
  time: string
}

// 用户个人资料
export interface UserProfile {
  nickname: string
  signature: string
  // DataURL；空字符串表示未设置头像
  avatar: string
}
