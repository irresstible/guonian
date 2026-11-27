<script setup lang="ts">
// computed：展示名/我的祝福；reactive：资料表单；ref：页签与弹窗；onMounted：拉取祝福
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
import type { AlbumPhoto, Wish } from '@/types'
// 公共组件：页面外框（含标题）、祝福卡片、照片网格与灯箱
import PageShell from '@/components/PageShell.vue'
import WishCard from '@/components/WishCard.vue'
import PhotoGrid from '@/components/PhotoGrid.vue'
import PhotoLightbox from '@/components/PhotoLightbox.vue'

const user = useUserStore()
const wishStore = useWishStore()
const album = useAlbumStore()
const chat = useChatStore()

// 进入用户中心同样拉取一次祝福与照片，保证「我的」数据是最新；登录后迁移旧版本地照片
onMounted(async () => {
  wishStore.load().catch(() => ElMessage.error('祝福加载失败，请稍后重试'))
  try {
    await album.load()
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

// 默认展示「我的祝福」，与主流个人主页一致
const activeTab = ref('wish')

const displayName = computed(() => user.profile.nickname || user.account || '未登录')
const initial = computed(() => displayName.value.slice(0, 1))
// 只展示当前账号发布的祝福
const myWishes = computed(() => wishStore.wishes.filter((wish) => wish.owner === user.account))
// 我的相册：只看本人上传的照片
const myPhotos = computed(() =>
  album.photos.filter((photo) => photo.owner === user.account),
)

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

const handleAvatarChange = async (uploadFile: UploadFile) => {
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
  try {
    // 压缩成 JPEG Blob 后再上传，减少 R2 存储与传输体积
    const blob = await compressImageToBlob(raw, { maxEdge: 256, quality: 0.85 })
    await user.uploadAvatar(blob)
    profileForm.avatar = user.profile.avatar
    ElMessage.success('头像已更新')
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '头像上传失败，请稍后重试')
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
    await album.addPhoto(blob, raw.name.replace(/\.[^.]+$/, ''), 'photo.jpg')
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
  const name = (photo.description || '新年照片').replace(/[\\/:*?"<>|]/g, '-')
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
</script>

<template>
  <PageShell variant="gradient" title="用户中心" subtitle="管理你的资料、祝福与相册">
    <!-- 资料头图：封面 + 头像 + 昵称签名 + 统计 -->
    <section
      class="mt-6 overflow-hidden rounded-3xl border border-line bg-white/90 shadow-md shadow-gold-200/40"
    >
      <div class="h-28 bg-linear-to-r from-brand-600 via-brand-500 to-gold-400"></div>
      <div class="px-6 pb-6">
        <div class="-mt-10 flex flex-wrap items-end justify-between gap-4">
          <div class="flex min-w-0 items-end gap-4">
            <el-avatar
              :size="80"
              :src="profileForm.avatar || undefined"
              :alt="displayName"
              class="shrink-0 ring-4 ring-white"
            >
              {{ initial }}
            </el-avatar>
            <div class="min-w-0 pb-1">
              <p class="truncate text-lg font-semibold text-ink-900">{{ displayName }}</p>
              <p class="text-xs text-ink-400">@{{ user.account }}</p>
              <p class="mt-1 truncate text-sm text-ink-500">
                {{ user.profile.signature || '这个人很懒，还没写个性签名' }}
              </p>
            </div>
          </div>
          <div class="flex gap-2 pb-1">
            <el-button size="small" @click="activeTab = 'profile'">编辑资料</el-button>
            <el-button size="small" @click="logout">退出登录</el-button>
          </div>
        </div>

        <!-- 数据概览：点击跳到对应页签 -->
        <div class="mt-5 grid grid-cols-3 divide-x divide-line rounded-2xl bg-gold-50/70 py-3">
          <button type="button" class="cursor-pointer px-2 text-center" @click="activeTab = 'wish'">
            <p class="text-lg font-semibold text-brand-600">{{ myWishes.length }}</p>
            <p class="text-xs text-ink-500">我的祝福</p>
          </button>
          <button
            type="button"
            class="cursor-pointer px-2 text-center"
            @click="activeTab = 'album'"
          >
            <p class="text-lg font-semibold text-brand-600">{{ myPhotos.length }}</p>
            <p class="text-xs text-ink-500">我的照片</p>
          </button>
          <div class="px-2 text-center">
            <p class="text-lg font-semibold text-brand-600">{{ chat.friends.length }}</p>
            <p class="text-xs text-ink-500">聊天好友</p>
          </div>
        </div>
      </div>
    </section>

    <!-- 内容页签 -->
    <section
      class="mt-6 rounded-3xl border border-line bg-white/90 p-6 shadow-md shadow-gold-200/40"
    >
      <el-tabs v-model="activeTab">
        <!-- 我的祝福 -->
        <el-tab-pane label="我的祝福" name="wish">
          <div class="flex gap-2">
            <el-input
              v-model="newWish"
              maxlength="120"
              show-word-limit
              placeholder="写一条新的新年祝福…"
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
        </el-tab-pane>

        <!-- 我的相册 -->
        <el-tab-pane :label="`我的相册（${myPhotos.length}）`" name="album">
          <PhotoGrid
            :photos="myPhotos"
            @open="openLightbox"
            @edit="openPhotoEdit"
            @remove="removePhoto"
            @download="downloadPhoto"
          >
            <template #prepend>
              <el-upload
                action="#"
                :auto-upload="false"
                :show-file-list="false"
                multiple
                accept="image/*"
                class="block w-full"
                :on-change="handlePhotoChange"
              >
                <button
                  type="button"
                  class="flex aspect-square w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-gold-200 bg-gold-50/70 text-gold-600 transition hover:border-gold-400 hover:bg-gold-50"
                >
                  <el-icon :size="28"><Upload /></el-icon>
                  <span class="text-sm">上传照片</span>
                </button>
              </el-upload>
            </template>
          </PhotoGrid>
          <p v-if="!myPhotos.length" class="mt-6 text-center text-sm text-ink-400">
            还没有照片，点击「上传照片」添加第一张
          </p>
        </el-tab-pane>

        <!-- 资料设置 -->
        <el-tab-pane label="资料设置" name="profile">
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
                  placeholder="写一句新年寄语…"
                />
              </div>
              <div class="flex justify-end">
                <el-button type="primary" @click="saveProfile">保存资料</el-button>
              </div>
            </div>
          </div>
        </el-tab-pane>
      </el-tabs>
    </section>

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
