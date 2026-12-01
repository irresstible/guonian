<script setup lang="ts">
// computed：展示名/我的祝福；reactive：资料表单；ref：分段导航与弹窗；onMounted：拉取祝福
import { computed, onMounted, reactive, ref, watch } from 'vue'
// ElMessage 轻提示；ElMessageBox 删除前二次确认
import { ElMessage, ElMessageBox } from 'element-plus'
// UploadFile：el-upload 回调参数类型
import type { UploadFile } from 'element-plus'
import { useUserStore } from '@/stores/user'
import { useWishStore } from '@/stores/wish'
import { useAlbumStore } from '@/stores/album'
import { useChatStore } from '@/stores/chat'
// 图片压缩：头像缩到 256px、相册照片限制最长边 1600px 后上传服务端
import { compressImageToBlob } from '@/utils/image'
// 接口错误：展示后端返回的具体原因（如文件过大、格式不支持）
import { ApiRequestError } from '@/api/http'
// 登录设备：查看并退出其他已登录设备
import {
  fetchAuthSessions,
  revokeAuthSession,
  revokeOtherAuthSessions,
} from '@/api/auth'
import type { AuthSession } from '@/api/auth'
// 我的回复：用户中心「我的回复」分段
import { fetchMyReplies } from '@/api/wish'
import type { MyReplyDto } from '@/api/wish'
import type { AlbumPhoto, Wish } from '@/types'
// 公共组件：页面外框（工具行标题）、祝福卡片、照片网格与灯箱
import PageShell from '@/components/layout/PageShell.vue'
import WishCard from '@/components/wish/WishCard.vue'
import PhotoGrid from '@/components/album/PhotoGrid.vue'
import PhotoLightbox from '@/components/album/PhotoLightbox.vue'

const user = useUserStore()
const wishStore = useWishStore()
const album = useAlbumStore()
const chat = useChatStore()

// 进入用户中心拉取「我的」数据：我的祝福、我的回复、好友；登录后迁移旧版本地照片
onMounted(async () => {
  wishStore.loadMine(true).catch(() => ElMessage.error('祝福加载失败，请稍后重试'))
  loadMyReplies()
  loadSessions()
  chat.load().catch(() => undefined)
  try {
    await album.loadMine(true)
  } catch {
    ElMessage.error('照片加载失败，请稍后重试')
  }

  const result = await album.migrateLegacy().catch(() => null)
  if (result?.migrated) {
    ElMessage.success(`已迁移 ${result.migrated} 张本地照片到云端`)
  } else if (result?.failed) {
    ElMessage.warning(`有 ${result.failed} 张本地照片迁移失败，下次进入会重试`)
  }
})

// 我的回复：独立接口，展示回复内容与原祝福摘要
const myReplies = ref<MyReplyDto[]>([])
const loadMyReplies = async () => {
  try {
    const { replies } = await fetchMyReplies()
    myReplies.value = replies
  } catch {
    // 未登录或网络异常时保持空列表，不打断页面其他区块
  }
}

// 服务端 ISO 时间转本地日期
const formatDate = (iso: string): string => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('zh-CN')
}

// 默认展示「我的祝福」，与主流个人主页一致
const activeTab = ref('wish')

const displayName = computed(() => user.profile.nickname || user.account || '未登录')
const initial = computed(() => displayName.value.slice(0, 1))
// 只展示当前账号发布的祝福：来自独立接口，不受许愿墙分页影响
const myWishes = computed(() => wishStore.myWishes)
// 我的相册：只看本人上传的照片
const myPhotos = computed(() => album.myPhotos)

// 分段导航：数量实时跟随数据变化
const segments = computed(() => [
  { key: 'wish', label: `我的祝福（${myWishes.value.length}）` },
  { key: 'album', label: `我的相册（${myPhotos.value.length}）` },
  { key: 'reply', label: `我的回复（${myReplies.value.length}）` },
  { key: 'friend', label: `我的好友（${chat.friends.length}）` },
  { key: 'profile', label: '资料设置' },
])

// ---------- 个人资料 ----------
const profileForm = reactive({
  nickname: user.profile.nickname,
  signature: user.profile.signature,
  avatar: user.profile.avatar,
})

// 登录账号变化时同步表单，避免登录后仍显示空资料
watch(
  () => user.account,
  () => {
    profileForm.nickname = user.profile.nickname
    profileForm.signature = user.profile.signature
    profileForm.avatar = user.profile.avatar
  },
)

// ---------- 头像裁剪 ----------
const avatarCropVisible = ref(false)
const avatarSource = ref('')
const avatarZoom = ref(1)
const avatarSaving = ref(false)

// 选择头像后先进入裁剪预览，确认后再上传
const handleAvatarChange = (uploadFile: UploadFile) => {
  const raw = uploadFile.raw
  if (!raw) return
  if (!raw.type.startsWith('image/')) {
    ElMessage.warning('只能上传图片文件')
    return
  }
  if (raw.size > 5 * 1024 * 1024) {
    ElMessage.warning('头像大小不能超过 5MB')
    return
  }
  avatarSource.value = URL.createObjectURL(raw)
  avatarZoom.value = 1
  avatarCropVisible.value = true
}

// 关闭弹窗时释放预览地址，避免内存泄漏
const resetAvatarCrop = () => {
  if (avatarSource.value) URL.revokeObjectURL(avatarSource.value)
  avatarSource.value = ''
  avatarZoom.value = 1
}

// 按圆形预览中心裁剪成 256px 正方形，优先输出 WebP
const confirmAvatarCrop = async () => {
  if (!avatarSource.value) return
  avatarSaving.value = true
  try {
    const image = new Image()
    image.src = avatarSource.value
    await image.decode()

    // 缩放倍数越大，裁剪的源区域越小；中心对齐与预览一致
    const side = Math.min(image.naturalWidth, image.naturalHeight) / avatarZoom.value
    const sx = (image.naturalWidth - side) / 2
    const sy = (image.naturalHeight - side) / 2

    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 256
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建画布')
    ctx.drawImage(image, sx, sy, side, side, 0, 0, 256, 256)

    const mime = canvas.toDataURL('image/webp').startsWith('data:image/webp')
      ? 'image/webp'
      : 'image/jpeg'
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (item) => (item ? resolve(item) : reject(new Error('头像处理失败'))),
        mime,
        0.85,
      )
    })

    await user.uploadAvatar(blob)
    profileForm.avatar = user.profile.avatar
    avatarCropVisible.value = false
    ElMessage.success('头像已更新')
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '头像上传失败，请稍后重试')
  } finally {
    avatarSaving.value = false
  }
}

const saveProfile = async () => {
  const nickname = profileForm.nickname.trim()
  if (!nickname) {
    ElMessage.warning('昵称不能为空')
    return
  }
  try {
    await user.saveProfile({ nickname, signature: profileForm.signature.trim() })
    // 回填服务端裁剪后的结果，保持表单与展示一致
    profileForm.nickname = user.profile.nickname
    profileForm.signature = user.profile.signature
    ElMessage.success('资料已保存')
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '保存失败，请稍后重试')
  }
}

// ---------- 我的祝福 ----------
const newWish = ref('')
const wishEditVisible = ref(false)
const editingWishId = ref<number | null>(null)
const editingWishContent = ref('')

const addWish = async () => {
  const text = newWish.value.trim()
  if (!text) {
    ElMessage.warning('请先写下你的祝福')
    return
  }
  try {
    await wishStore.addWish(text)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '祝福发布失败，请稍后重试')
    return
  }
  newWish.value = ''
  ElMessage.success('祝福已发布')
}

const openWishEdit = (wish: Wish) => {
  editingWishId.value = wish.id
  editingWishContent.value = wish.content
  wishEditVisible.value = true
}

const saveWish = async () => {
  if (editingWishId.value === null) return
  if (!editingWishContent.value.trim()) {
    ElMessage.warning('祝福内容不能为空')
    return
  }
  try {
    await wishStore.updateWish(editingWishId.value, editingWishContent.value)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '保存失败，请稍后重试')
    return
  }
  wishEditVisible.value = false
  ElMessage.success('祝福已更新')
}

const removeWish = async (wish: Wish) => {
  const summary = wish.content.length > 20 ? `${wish.content.slice(0, 20)}…` : wish.content
  try {
    await ElMessageBox.confirm(`确定删除「${summary}」吗？删除后不可恢复`, '提示', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  try {
    await wishStore.removeWish(wish.id)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '删除失败，请稍后重试')
    return
  }
  ElMessage.success('已删除')
}

// ---------- 我的相册 ----------
const lightboxVisible = ref(false)
const lightboxId = ref<number | null>(null)
const photoEditVisible = ref(false)
const editingPhotoId = ref<number | null>(null)
const editingDescription = ref('')

const handlePhotoChange = async (uploadFile: UploadFile) => {
  const raw = uploadFile.raw
  if (!raw) return
  if (!raw.type.startsWith('image/')) {
    ElMessage.warning('只能上传图片文件')
    return
  }
  if (raw.size > 15 * 1024 * 1024) {
    ElMessage.warning('图片大小不能超过 15MB')
    return
  }
  try {
    // 压缩成 JPEG Blob 后上传，最长边 1600px，体积远小于原图
    const blob = await compressImageToBlob(raw, { maxEdge: 1600, quality: 0.82 })
    if (blob.size > 5 * 1024 * 1024) {
      ElMessage.warning('图片压缩后仍然过大，请换一张')
      return
    }
    // 默认用文件名（去掉扩展名）作为描述；服务端记录上传者，用于后续编辑/删除
    const thumb = await compressImageToBlob(raw, { maxEdge: 640, quality: 0.7 })
    await album.addPhoto(blob, raw.name.replace(/\.[^.]+$/, ''), 'photo.jpg', undefined, thumb)
    ElMessage.success('上传成功')
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '照片上传失败，请稍后重试')
  }
}

const openLightbox = (photo: AlbumPhoto) => {
  lightboxId.value = photo.id
  lightboxVisible.value = true
}

const openPhotoEdit = (photo: AlbumPhoto) => {
  if (!album.canManagePhoto(photo)) {
    ElMessage.warning('只能编辑自己上传的照片')
    return
  }
  lightboxVisible.value = false
  editingPhotoId.value = photo.id
  editingDescription.value = photo.description
  photoEditVisible.value = true
}

const savePhotoDescription = async () => {
  if (editingPhotoId.value === null) return
  try {
    await album.updateDescription(editingPhotoId.value, editingDescription.value.trim())
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '保存失败，请稍后重试')
    return
  }
  photoEditVisible.value = false
  ElMessage.success('描述已更新')
}

const removePhoto = async (photo: AlbumPhoto) => {
  if (!album.canManagePhoto(photo)) {
    ElMessage.warning('只能删除自己上传的照片')
    return
  }
  try {
    await ElMessageBox.confirm(
      `确定删除「${photo.description || '这张照片'}」吗？删除后不可恢复`,
      '提示',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await album.removePhoto(photo.id)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '删除失败，请稍后重试')
    return
  }
  ElMessage.success('已删除')
}

const downloadPhoto = async (photo: AlbumPhoto) => {
  const name = (photo.description || '我的照片').replace(/[\\/:*?"<>|]/g, '-')
  try {
    const blob = await (await fetch(photo.url)).blob()
    const ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = href
    link.download = `${name}.${ext}`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(href)
    ElMessage.success('已开始下载')
  } catch {
    ElMessage.error('下载失败，请稍后重试')
  }
}

// ---------- 退出登录 ----------
const logout = () => {
  user.logout()
  ElMessage.success('已退出登录')
}

// ---------- 修改密码 ----------
const passwordForm = reactive({ current: '', next: '', confirm: '' })
const changingPassword = ref(false)

// 三项都填且两次新密码一致才可提交
const canChangePassword = computed(
  () =>
    passwordForm.current.length >= 6 &&
    passwordForm.next.length >= 6 &&
    passwordForm.next === passwordForm.confirm,
)

const submitPasswordChange = async () => {
  if (changingPassword.value) return
  if (passwordForm.next !== passwordForm.confirm) {
    ElMessage.warning('两次输入的新密码不一致')
    return
  }
  if (passwordForm.next === passwordForm.current) {
    ElMessage.warning('新密码不能与当前密码相同')
    return
  }
  changingPassword.value = true
  try {
    await user.changePassword(passwordForm.current, passwordForm.next)
    ElMessage.success('密码已修改，其他已登录设备已退出')
    passwordForm.current = ''
    passwordForm.next = ''
    passwordForm.confirm = ''
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '修改失败，请稍后重试')
  } finally {
    changingPassword.value = false
  }
}

// ---------- 登录设备 ----------
const sessions = ref<AuthSession[]>([])
const sessionsLoading = ref(false)

const loadSessions = async () => {
  if (!user.isLoggedIn) {
    sessions.value = []
    return
  }
  sessionsLoading.value = true
  try {
    const { sessions: list } = await fetchAuthSessions()
    sessions.value = list
  } catch {
    // 设备列表属于附加信息，失败时保持当前展示，不打断其他设置
  } finally {
    sessionsLoading.value = false
  }
}

// 从 UA 粗略识别平台与浏览器，够用且不依赖后端解析
const describePlatform = (ua: string): string => {
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS'
  if (/Android/.test(ua)) return 'Android'
  if (/Windows/.test(ua)) return 'Windows'
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS'
  if (/Linux/.test(ua)) return 'Linux'
  return ''
}

const describeBrowser = (ua: string): string => {
  if (!ua) return '未知设备'
  if (/Edg\//.test(ua)) return 'Edge'
  if (/Firefox\//.test(ua)) return 'Firefox'
  if (/Chrome\//.test(ua)) return 'Chrome'
  if (/Safari\//.test(ua)) return 'Safari'
  if (/curl|okhttp|python/i.test(ua)) return '命令行客户端'
  return '浏览器'
}

const sessionLabel = (session: AuthSession): string => {
  const platform = describePlatform(session.userAgent)
  const browser = describeBrowser(session.userAgent)
  return platform ? `${platform} · ${browser}` : browser
}

const revokeSession = async (session: AuthSession) => {
  try {
    await ElMessageBox.confirm('确定让该设备退出登录吗？', '提示', {
      type: 'warning',
      confirmButtonText: '退出',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  try {
    await revokeAuthSession(session.id)
    sessions.value = sessions.value.filter((item) => item.id !== session.id)
    ElMessage.success('该设备已退出登录')
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '操作失败，请稍后重试')
  }
}

const revokeOthers = async () => {
  try {
    await ElMessageBox.confirm('确定退出除当前设备外的所有登录设备吗？', '提示', {
      type: 'warning',
      confirmButtonText: '全部退出',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  try {
    const { revoked } = await revokeOtherAuthSessions()
    sessions.value = sessions.value.filter((item) => item.current)
    ElMessage.success(revoked ? `已退出 ${revoked} 台设备` : '没有其他登录设备')
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '操作失败，请稍后重试')
  }
}

// 打开资料设置时刷新设备列表，保证展示最新的登录状态
watch(activeTab, (tab) => {
  if (tab === 'profile') void loadSessions()
})

// ---------- 注销账户 ----------
const deleteDialogVisible = ref(false)
const deletePassword = ref('')
const deleteConfirm = ref('')
const deleting = ref(false)

const openDeleteAccount = () => {
  deletePassword.value = ''
  deleteConfirm.value = ''
  deleteDialogVisible.value = true
}

const confirmDeleteAccount = async () => {
  if (!deletePassword.value) {
    ElMessage.warning('请输入当前密码')
    return
  }
  if (deleteConfirm.value.trim() !== user.account) {
    ElMessage.warning('请输入完整账号以确认注销')
    return
  }

  deleting.value = true
  try {
    await user.deleteAccount(deletePassword.value, deleteConfirm.value.trim())
    deleteDialogVisible.value = false
    ElMessage.success('账号已注销，正在返回首页')
    // 整页刷新，确保祝福、相册、聊天等本地缓存一并清空
    setTimeout(() => {
      window.location.href = '/'
    }, 800)
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '注销失败，请稍后重试')
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <PageShell title="用户中心" subtitle="管理资料、祝福、相册与好友">
    <!-- 双栏：左个人卡 + 右内容区 -->
    <div class="mt-6 grid items-start gap-6 lg:grid-cols-[280px_1fr]">
      <!-- 个人卡 -->
      <aside class="rounded-2xl border border-line bg-surface p-5">
        <div class="flex items-center gap-4">
          <el-avatar :size="64" :src="profileForm.avatar || undefined" :alt="displayName">
            {{ initial }}
          </el-avatar>
          <div class="min-w-0">
            <p class="truncate text-lg font-semibold text-ink-900">{{ displayName }}</p>
            <p class="text-xs text-ink-400">@{{ user.account }}</p>
          </div>
        </div>
        <p class="mt-3 text-sm leading-relaxed text-ink-500">
          {{ user.profile.signature || '还没有个性签名' }}
        </p>

        <!-- 数据概览：点击跳到对应分段 -->
        <div class="mt-4 grid grid-cols-3 divide-x divide-line rounded-xl bg-canvas py-3">
          <button type="button" class="cursor-pointer px-2 text-center" @click="activeTab = 'wish'">
            <p class="text-lg font-semibold text-ink-900 tabular-nums">{{ myWishes.length }}</p>
            <p class="text-xs text-ink-500">我的祝福</p>
          </button>
          <button
            type="button"
            class="cursor-pointer px-2 text-center"
            @click="activeTab = 'album'"
          >
            <p class="text-lg font-semibold text-ink-900 tabular-nums">{{ myPhotos.length }}</p>
            <p class="text-xs text-ink-500">我的照片</p>
          </button>
          <button
            type="button"
            class="cursor-pointer px-2 text-center"
            @click="activeTab = 'friend'"
          >
            <p class="text-lg font-semibold text-ink-900 tabular-nums">{{ chat.friends.length }}</p>
            <p class="text-xs text-ink-500">聊天好友</p>
          </button>
        </div>

        <div class="mt-4 flex gap-2">
          <el-button size="small" class="flex-1" @click="activeTab = 'profile'">
            编辑资料
          </el-button>
          <el-button size="small" class="flex-1" @click="logout">退出登录</el-button>
        </div>
      </aside>

      <!-- 内容区 -->
      <section class="min-w-0 rounded-2xl border border-line bg-surface p-5 md:p-6">
        <!-- 分段导航：横向分段控件，替代 el-tabs -->
        <div class="flex gap-1 overflow-x-auto rounded-xl bg-canvas p-1">
          <button
            v-for="seg in segments"
            :key="seg.key"
            type="button"
            class="shrink-0 cursor-pointer rounded-lg px-3.5 py-1.5 text-sm transition"
            :class="
              activeTab === seg.key
                ? 'bg-surface font-medium text-ink-900 shadow-sm'
                : 'text-ink-500 hover:text-ink-700'
            "
            :aria-current="activeTab === seg.key ? 'true' : undefined"
            @click="activeTab = seg.key"
          >
            {{ seg.label }}
          </button>
        </div>

        <!-- 我的祝福 -->
        <div v-show="activeTab === 'wish'" class="mt-5">
          <div class="flex gap-2">
            <el-input
              v-model="newWish"
              maxlength="120"
              show-word-limit
              placeholder="写一条新的祝福…"
              @keyup.enter="addWish"
            />
            <el-button type="primary" @click="addWish">发布</el-button>
          </div>

          <div v-if="myWishes.length" class="mt-5 grid gap-4 sm:grid-cols-2">
            <WishCard
              v-for="wish in myWishes"
              :key="wish.id"
              :wish="wish"
              :account="user.account"
              can-manage
              editable
              @edit="openWishEdit"
              @remove="removeWish"
            />
          </div>
          <p v-else class="mt-10 text-center text-sm text-ink-400">
            你还没有发布祝福，写一条试试吧
          </p>
        </div>

        <!-- 我的相册 -->
        <div v-show="activeTab === 'album'" class="mt-5">
          <div class="mb-4 flex justify-end">
            <el-upload
              action="#"
              :auto-upload="false"
              :show-file-list="false"
              multiple
              accept="image/*"
              class="inline-flex"
              :on-change="handlePhotoChange"
            >
              <el-button type="primary" size="small">上传照片</el-button>
            </el-upload>
          </div>
          <PhotoGrid
            :photos="myPhotos"
            @open="openLightbox"
            @edit="openPhotoEdit"
            @remove="removePhoto"
            @download="downloadPhoto"
          />
          <p v-if="!myPhotos.length" class="mt-6 text-center text-sm text-ink-400">
            还没有照片，点「上传照片」添加第一张
          </p>
        </div>

        <!-- 我的回复 -->
        <div v-show="activeTab === 'reply'" class="mt-5">
          <div v-if="myReplies.length" class="space-y-3">
            <article
              v-for="reply in myReplies"
              :key="reply.id"
              class="rounded-xl border border-line bg-canvas p-4"
            >
              <div class="flex items-center justify-between gap-3 text-xs text-ink-400">
                <span class="truncate">回复了《{{ reply.wishContent }}》</span>
                <span class="shrink-0">{{ formatDate(reply.createdAt) }}</span>
              </div>
              <p class="mt-2 text-sm leading-relaxed text-ink-800">{{ reply.content }}</p>
              <RouterLink
                :to="`/wish?wish=${reply.wishId}`"
                class="mt-2 inline-block text-xs text-accent-strong no-underline hover:underline"
              >
                查看原祝福
              </RouterLink>
            </article>
          </div>
          <p v-else class="mt-10 text-center text-sm text-ink-400">你还没有回复过别人的祝福</p>
        </div>

        <!-- 我的好友 -->
        <div v-show="activeTab === 'friend'" class="mt-5">
          <ul v-if="chat.friends.length" class="space-y-3">
            <li
              v-for="friend in chat.friends"
              :key="friend.id"
              class="flex items-center gap-3 rounded-xl border border-line bg-surface p-4"
            >
              <el-avatar :size="40">{{ friend.name.slice(0, 1) }}</el-avatar>
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium text-ink-800">{{ friend.name }}</p>
                <p class="truncate text-xs text-ink-400">
                  {{ chat.lastMessage(friend.id)?.content || '还没有聊天记录' }}
                </p>
              </div>
              <el-badge
                v-if="chat.unreadByFriend(friend.id)"
                :value="chat.unreadByFriend(friend.id)"
                :max="99"
              />
              <RouterLink
                to="/chat"
                class="text-xs text-accent-strong no-underline hover:underline"
              >
                去聊天
              </RouterLink>
            </li>
          </ul>
          <p v-else class="mt-10 text-center text-sm text-ink-400">还没有好友，去聊天室添加吧</p>
        </div>

        <!-- 资料设置 -->
        <div v-show="activeTab === 'profile'" class="mt-5">
          <div class="flex flex-col gap-6 sm:flex-row sm:items-start">
            <el-upload
              action="#"
              :auto-upload="false"
              :show-file-list="false"
              accept="image/*"
              :on-change="handleAvatarChange"
            >
              <el-avatar
                :size="80"
                :src="profileForm.avatar || undefined"
                alt="头像预览"
                class="cursor-pointer"
              >
                {{ initial }}
              </el-avatar>
              <p class="mt-2 w-20 text-center text-xs text-ink-400">点击更换头像</p>
            </el-upload>

            <div class="flex-1 space-y-4">
              <div>
                <label class="mb-2 block text-sm text-ink-600">账号</label>
                <el-input :model-value="user.account" disabled />
              </div>
              <div>
                <label class="mb-2 block text-sm text-ink-600">昵称</label>
                <el-input
                  v-model="profileForm.nickname"
                  maxlength="12"
                  show-word-limit
                  placeholder="给自己起个昵称"
                />
              </div>
              <div>
                <label class="mb-2 block text-sm text-ink-600">个性签名</label>
                <el-input
                  v-model="profileForm.signature"
                  type="textarea"
                  :rows="3"
                  maxlength="60"
                  show-word-limit
                  placeholder="写一句介绍自己的话…"
                />
              </div>
              <div class="flex justify-end">
                <el-button type="primary" @click="saveProfile">保存资料</el-button>
              </div>
            </div>
          </div>

          <!-- 账号安全：修改密码；成功后其他设备将被退出，当前设备保持登录 -->
          <div class="mt-8 rounded-xl border border-line bg-canvas p-4">
            <p class="text-sm font-semibold text-ink-900">修改密码</p>
            <p class="mt-1 text-xs leading-relaxed text-ink-500">
              修改成功后，其他已登录设备会被退出登录，当前设备保持登录状态。
            </p>
            <div class="mt-4 grid gap-3 sm:max-w-sm">
              <div>
                <label class="mb-1.5 block text-xs text-ink-600" for="pwd-current">当前密码</label>
                <el-input
                  id="pwd-current"
                  v-model="passwordForm.current"
                  type="password"
                  show-password
                  placeholder="请输入当前密码"
                />
              </div>
              <div>
                <label class="mb-1.5 block text-xs text-ink-600" for="pwd-next"
                  >新密码（6-20 位）</label
                >
                <el-input
                  id="pwd-next"
                  v-model="passwordForm.next"
                  type="password"
                  show-password
                  placeholder="请输入新密码"
                />
              </div>
              <div>
                <label class="mb-1.5 block text-xs text-ink-600" for="pwd-confirm"
                  >确认新密码</label
                >
                <el-input
                  id="pwd-confirm"
                  v-model="passwordForm.confirm"
                  type="password"
                  show-password
                  placeholder="请再次输入新密码"
                />
                <p
                  v-if="passwordForm.confirm && passwordForm.next !== passwordForm.confirm"
                  class="mt-1 text-xs text-red-600"
                  role="alert"
                >
                  两次输入的新密码不一致
                </p>
              </div>
              <div class="flex justify-end">
                <el-button
                  type="primary"
                  :loading="changingPassword"
                  :disabled="!canChangePassword"
                  @click="submitPasswordChange"
                >
                  修改密码
                </el-button>
              </div>
            </div>
          </div>

          <!-- 登录设备：查看当前账号的登录设备，可退出不认识的设备 -->
          <div class="mt-4 rounded-xl border border-line bg-canvas p-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="min-w-0">
                <p class="text-sm font-semibold text-ink-900">登录设备</p>
                <p class="mt-1 text-xs leading-relaxed text-ink-500">
                  查看该账号的登录设备；退出不认识的设备可以保护账号安全。
                </p>
              </div>
              <div class="flex gap-2">
                <el-button size="small" :loading="sessionsLoading" @click="loadSessions">
                  刷新
                </el-button>
                <el-button
                  size="small"
                  type="danger"
                  plain
                  :disabled="!sessions.some((item) => !item.current)"
                  @click="revokeOthers"
                >
                  退出其他设备
                </el-button>
              </div>
            </div>

            <ul class="mt-3 space-y-2">
              <li
                v-for="session in sessions"
                :key="session.id"
                class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2"
              >
                <div class="min-w-0">
                  <p class="truncate text-sm text-ink-800">
                    {{ sessionLabel(session) }}
                    <span
                      v-if="session.current"
                      class="ml-2 rounded-full bg-accent/10 px-2 py-0.5 text-[11px] text-accent-strong"
                    >
                      当前设备
                    </span>
                  </p>
                  <p class="mt-0.5 text-xs text-ink-400">
                    {{ session.ipAddress || '未知 IP' }} · 最近使用
                    {{ formatDate(session.lastUsedAt) }}
                  </p>
                </div>
                <el-button
                  v-if="!session.current"
                  size="small"
                  type="danger"
                  plain
                  @click="revokeSession(session)"
                >
                  退出
                </el-button>
              </li>
              <li v-if="!sessions.length" class="text-xs text-ink-400">
                {{ sessionsLoading ? '加载中…' : '暂无其他登录设备' }}
              </li>
            </ul>
          </div>

          <!-- 危险操作：注销后数据不可恢复 -->
          <div class="mt-4 rounded-xl border border-red-200 bg-red-50/60 p-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="min-w-0">
                <p class="text-sm font-semibold text-red-700">注销账户</p>
                <p class="mt-1 text-xs leading-relaxed text-ink-500">
                  永久删除账号资料、祝福、照片、好友与聊天记录，以及他人对你内容的回复和评论，无法恢复。
                </p>
              </div>
              <el-button type="danger" plain @click="openDeleteAccount">注销账户</el-button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- 编辑祝福 -->
    <el-dialog v-model="wishEditVisible" title="编辑祝福" width="440px">
      <el-input
        v-model="editingWishContent"
        type="textarea"
        :rows="3"
        maxlength="120"
        show-word-limit
      />
      <template #footer>
        <el-button @click="wishEditVisible = false">取消</el-button>
        <el-button type="primary" @click="saveWish">保存</el-button>
      </template>
    </el-dialog>

    <!-- 编辑照片描述 -->
    <el-dialog v-model="photoEditVisible" title="编辑描述" width="420px">
      <el-input
        v-model="editingDescription"
        type="textarea"
        :rows="3"
        maxlength="60"
        show-word-limit
        placeholder="给这张照片写点描述…"
      />
      <template #footer>
        <el-button @click="photoEditVisible = false">取消</el-button>
        <el-button type="primary" @click="savePhotoDescription">保存</el-button>
      </template>
    </el-dialog>

    <!-- 头像裁剪预览：圆形取景，滑块缩放 -->
    <el-dialog v-model="avatarCropVisible" title="调整头像" width="360px" @closed="resetAvatarCrop">
      <div class="flex flex-col items-center gap-4">
        <div class="h-60 w-60 overflow-hidden rounded-full border border-line bg-canvas">
          <img
            v-if="avatarSource"
            :src="avatarSource"
            alt="头像裁剪预览"
            class="h-full w-full object-cover"
            :style="{ transform: `scale(${avatarZoom})` }"
          />
        </div>
        <el-slider v-model="avatarZoom" :min="1" :max="3" :step="0.05" class="w-full" />
        <p class="text-center text-xs text-ink-400">拖动滑块缩放，圆形区域内的内容会作为头像</p>
      </div>
      <template #footer>
        <el-button @click="avatarCropVisible = false">取消</el-button>
        <el-button type="primary" :loading="avatarSaving" @click="confirmAvatarCrop">
          保存头像
        </el-button>
      </template>
    </el-dialog>

    <!-- 注销账户：密码与完整账号双重确认 -->
    <el-dialog
      v-model="deleteDialogVisible"
      title="注销账户"
      width="440px"
      :close-on-click-modal="false"
    >
      <div class="space-y-4">
        <div
          class="rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs leading-relaxed text-red-700"
        >
          注销后将永久删除当前账号的全部数据，包括他人对你祝福、照片的回复和评论，且无法恢复。请确认已备份需要保留的内容。
        </div>
        <div>
          <label class="mb-1 block text-sm text-ink-600">当前密码</label>
          <el-input
            v-model="deletePassword"
            type="password"
            show-password
            placeholder="请输入当前密码"
          />
        </div>
        <div>
          <label class="mb-1 block text-sm text-ink-600">确认账号</label>
          <el-input v-model="deleteConfirm" :placeholder="'请输入 ' + user.account" />
          <p class="mt-1 text-xs text-ink-400">需与完整账号一致才能继续</p>
        </div>
      </div>
      <template #footer>
        <el-button @click="deleteDialogVisible = false">取消</el-button>
        <el-button
          type="danger"
          :loading="deleting"
          :disabled="!deletePassword || deleteConfirm.trim() !== user.account"
          @click="confirmDeleteAccount"
        >
          确认注销
        </el-button>
      </template>
    </el-dialog>

    <!-- 大图预览 -->
    <PhotoLightbox
      v-model="lightboxVisible"
      :photos="myPhotos"
      :initial-id="lightboxId"
      @edit="openPhotoEdit"
      @remove="removePhoto"
      @download="downloadPhoto"
    />
  </PageShell>
</template>
