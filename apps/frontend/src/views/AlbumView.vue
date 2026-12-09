<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
// 路由：通知/搜索通过 ?photo=id 深链定位到具体照片
import { useRoute, useRouter } from 'vue-router'
// ElMessage：轻提示；ElMessageBox：删除前二次确认
import { ElMessage, ElMessageBox } from 'element-plus'
// UploadFile：el-upload 回调参数类型
import type { UploadFile } from 'element-plus'
// 登录状态：控制上传/编辑/删除是否可用
import { useUserStore } from '@/stores/user'
// 相册数据
import { useAlbumStore } from '@/stores/album'
// 图片压缩：压缩成 Blob 后上传服务端
import { compressImageToBlob } from '@/utils/image'
// 接口错误：展示服务端返回的具体原因
import { ApiRequestError } from '@/api/http'
import type { AlbumPhoto } from '@/types'
// 公共页面外框与标题；照片网格与灯箱和用户中心共用
import PageShell from '@/components/layout/PageShell.vue'
import PhotoGrid from '@/components/album/PhotoGrid.vue'
import PhotoLightbox from '@/components/album/PhotoLightbox.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import SkeletonGrid from '@/components/common/SkeletonGrid.vue'

const user = useUserStore()
const album = useAlbumStore()
const route = useRoute()
const router = useRouter()

// 相册列表由服务端分页：每页 24 张，滚动到底部附近或点击按钮继续加载
const loadFailed = ref(false)
const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' })
const retryLoad = async () => {
  loadFailed.value = false
  try {
    await album.load(true)
  } catch {
    loadFailed.value = true
  }
}

// 灯箱预览：当前打开的照片
const lightboxVisible = ref(false)
const lightboxId = ref<number | null>(null)

// 打开灯箱
const openLightbox = (photo: AlbumPhoto) => {
  lightboxId.value = photo.id
  lightboxVisible.value = true
}

// 深链定位：读取 ?photo=id，目标不在已加载分页时按 id 拉取后打开灯箱
const openDeepLinkedPhoto = async () => {
  const raw = route.query.photo
  if (typeof raw !== 'string' || !raw) return
  const id = Number(raw)
  if (!Number.isInteger(id) || id <= 0) return
  try {
    const photo = await album.ensurePhoto(id)
    openLightbox(photo)
  } catch {
    ElMessage.warning('照片不存在或已被删除')
    void router.replace({ path: '/album' })
  }
}

// 同一页面内再次点击通知深链时重新定位
watch(
  () => route.query.photo,
  (value) => {
    if (value) void openDeepLinkedPhoto()
  },
)

// 关闭灯箱时清掉 query，避免刷新后再次自动弹出
watch(lightboxVisible, (visible) => {
  if (!visible && route.query.photo) {
    void router.replace({ path: '/album' })
  }
})

onMounted(async () => {
  try {
    await album.load()
  } catch {
    loadFailed.value = true
  }

  const result = await album.migrateLegacy().catch(() => null)
  if (result?.migrated) {
    ElMessage.success(`已迁移 ${result.migrated} 张本地照片到云端`)
  } else if (result?.failed) {
    ElMessage.warning(`有 ${result.failed} 张本地照片迁移失败，下次进入会重试`)
  }

  await openDeepLinkedPhoto()
})

// 编辑描述弹窗
const editVisible = ref(false)
const editingId = ref<number | null>(null)
const editingDescription = ref('')

// 上传队列：多选时串行压缩上传，进度条跟随当前文件
const uploadQueue: File[] = []
const uploading = ref(false)
const uploadProgress = ref(0)
let pumping = false

const pump = async () => {
  if (pumping) return
  pumping = true
  uploading.value = true
  let uploaded = 0
  try {
    while (uploadQueue.length) {
      const raw = uploadQueue.shift()
      if (!raw) break
      const blob = await compressImageToBlob(raw, { maxEdge: 1600, quality: 0.82 })
      if (blob.size > 5 * 1024 * 1024) {
        ElMessage.warning(`「${raw.name}」压缩后仍然过大，已跳过`)
        continue
      }
      // 列表缩略图：最长边 640px，明显降低相册首屏流量
      const thumb = await compressImageToBlob(raw, { maxEdge: 640, quality: 0.7 })
      // 默认用文件名（去掉扩展名）作为描述；上传者由服务端记录
      await album.addPhoto(
        blob,
        raw.name.replace(/\.[^.]+$/, ''),
        'photo.webp',
        (percent) => {
          uploadProgress.value = percent
        },
        thumb,
      )
      scrollToTop()
      uploaded += 1
    }
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '照片上传失败，请稍后重试')
  } finally {
    if (uploaded > 0) ElMessage.success(`已上传 ${uploaded} 张照片`)
    uploading.value = false
    uploadProgress.value = 0
    pumping = false
  }
}

// 选择图片后：校验类型和大小后进入上传队列
const handleFileChange = (uploadFile: UploadFile) => {
  const raw = uploadFile.raw
  if (!raw) return
  if (!raw.type.startsWith('image/')) {
    ElMessage.warning('只能上传图片文件')
    return
  }
  // 原图限制 15MB，压缩后通常只有几百 KB
  if (raw.size > 15 * 1024 * 1024) {
    ElMessage.warning('图片大小不能超过 15MB')
    return
  }
  uploadQueue.push(raw)
  void pump()
}

// 从灯箱打开编辑：先收起预览，避免弹窗叠在一起
const openEdit = (photo: AlbumPhoto) => {
  if (!album.canManagePhoto(photo)) {
    ElMessage.warning('只能编辑自己上传的照片')
    return
  }
  lightboxVisible.value = false
  editingId.value = photo.id
  editingDescription.value = photo.description
  editVisible.value = true
}

// 保存描述
const saveDescription = async () => {
  if (editingId.value === null) return
  try {
    await album.updateDescription(editingId.value, editingDescription.value.trim())
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '保存失败，请稍后重试')
    return
  }
  editVisible.value = false
  ElMessage.success('描述已更新')
}

// 删除前确认，确认后从 store 移除；灯箱会根据剩余数量自动调整
const removePhoto = async (photo: AlbumPhoto) => {
  if (!album.canManagePhoto(photo)) {
    ElMessage.warning('只能删除自己上传的照片')
    return
  }
  try {
    await ElMessageBox.confirm(
      `确定删除「${photo.description || '这张照片'}」吗？删除后不可恢复`,
      '提示',
      {
        type: 'warning',
        confirmButtonText: '删除',
        cancelButtonText: '取消',
      },
    )
  } catch {
    // 取消删除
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

// 下载照片：先把地址转成 Blob，再触发浏览器下载，DataURL 和网络图片都适用
const downloadPhoto = async (photo: AlbumPhoto) => {
  // 用描述当文件名，替换掉系统不允许的字符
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
</script>

<template>
  <PageShell title="相册" subtitle="记录瞬间，点开照片可查看大图">
    <!-- 工具行右侧：照片总数 + 上传入口 -->
    <template #actions>
      <span class="text-sm text-ink-400 tabular-nums">共 {{ album.total }} 张</span>
      <el-upload
        v-if="user.isLoggedIn"
        action="#"
        :auto-upload="false"
        :show-file-list="false"
        multiple
        accept="image/*"
        class="inline-flex"
        :on-change="handleFileChange"
      >
        <el-button type="primary" :loading="uploading">
          {{ uploading ? `上传中 ${uploadProgress}%` : '上传照片' }}
        </el-button>
      </el-upload>
      <el-button v-else type="primary" tag="RouterLink" to="/login">登录后上传</el-button>
    </template>

    <!-- 上传进度条：跟随队列 -->
    <el-progress
      v-if="uploading && uploadProgress > 0"
      :percentage="uploadProgress"
      :show-text="false"
      :stroke-width="5"
      class="mt-5 w-56"
    />

    <!-- 加载中 / 加载失败：统一骨架与可重试空态 -->
    <SkeletonGrid
      v-if="album.loading && !album.photos.length"
      class="mt-8"
      variant="tile"
      :count="12"
    />
    <EmptyState
      v-else-if="loadFailed"
      class="mt-8"
      icon="Picture"
      text="照片加载失败，请检查网络后重试"
      retryable
      @retry="retryLoad"
    />

    <!-- 相册公开浏览：未登录也能查看照片，上传/编辑/删除需登录 -->
    <PhotoGrid
      v-else-if="album.photos.length"
      class="mt-8"
      :photos="album.photos"
      @open="openLightbox"
      @edit="openEdit"
      @remove="removePhoto"
      @download="downloadPhoto"
    />

    <!-- 空相册：独立空态，不再用虚线占位格 -->
    <EmptyState v-else class="mt-8" icon="Picture" text="还没有照片，上传第一张吧">
      <el-upload
        v-if="user.isLoggedIn"
        action="#"
        :auto-upload="false"
        :show-file-list="false"
        multiple
        accept="image/*"
        class="inline-flex"
        :on-change="handleFileChange"
      >
        <el-button type="primary">上传照片</el-button>
      </el-upload>
      <RouterLink v-else to="/login">
        <el-button type="primary">登录后上传</el-button>
      </RouterLink>
    </EmptyState>

    <!-- 服务端分页：还有下一页时显示加载入口 -->
    <div v-if="album.hasMore" class="mt-8 flex justify-center">
      <el-button :loading="album.loadingMore" @click="album.loadMore()">
        {{ album.loadingMore ? '加载中…' : '加载更多照片' }}
      </el-button>
    </div>

    <!-- 大图预览 -->
    <PhotoLightbox
      v-model="lightboxVisible"
      :photos="album.photos"
      :initial-id="lightboxId"
      @edit="openEdit"
      @remove="removePhoto"
      @download="downloadPhoto"
    />

    <!-- 编辑描述弹窗 -->
    <el-dialog v-model="editVisible" title="编辑描述" width="420px">
      <el-input
        v-model="editingDescription"
        type="textarea"
        :rows="3"
        maxlength="60"
        show-word-limit
        placeholder="给这张照片写点描述…"
      />
      <template #footer>
        <el-button @click="editVisible = false">取消</el-button>
        <el-button type="primary" @click="saveDescription">保存</el-button>
      </template>
    </el-dialog>
  </PageShell>
</template>
