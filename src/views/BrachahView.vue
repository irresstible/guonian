<script setup lang="ts">
// computed：展示名/筛选项；nextTick：发布后滚动定位；onMounted：进入页面拉取列表
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
// ElMessage：发布/删除的轻提示；ElMessageBox：删除前二次确认
import { ElMessage, ElMessageBox } from 'element-plus'
// 动图入口使用图片图标
import { Picture } from '@element-plus/icons-vue'
// 分享链接通过 ?wish=id 定位到具体祝福
import { useRoute } from 'vue-router'
// 祝福数据放全局 store，用户中心里增删改后这里实时同步
import { useWishStore, WISH_PAGE_SIZE } from '@/stores/wish'
import type { Wish } from '@/types'
import type { WishSort } from '@/api/wish'
// 接口错误：把服务端校验/权限提示原样展示
import { ApiRequestError } from '@/api/http'
// 登录账号：发布祝福时作为作者，不再手填昵称
import { useUserStore } from '@/stores/user'
// 公共组件：页面外框（含标题）、空状态、祝福卡片
import PageShell from '@/components/PageShell.vue'
import EmptyState from '@/components/EmptyState.vue'
import WishCard from '@/components/WishCard.vue'
import WishDanmaku from '@/components/WishDanmaku.vue'
import EmojiPicker from '@/components/EmojiPicker.vue'
import FriendMentionPicker from '@/components/FriendMentionPicker.vue'

const wishStore = useWishStore()
const user = useUserStore()
const route = useRoute()

// 进入页面拉取服务端祝福列表（游客也可读），登录后同时拉取我的祝福
onMounted(async () => {
  await wishStore.load().catch(() => ElMessage.error('祝福加载失败，请稍后重试'))
  if (user.isLoggedIn) wishStore.loadMine().catch(() => undefined)
  knownTopId.value = wishStore.wishes[0]?.id ?? 0
  focusSharedWish()
})

// 分享链接：?wish=id 时滚动并高亮对应祝福；目标不在当前页时自动翻页查找
const focusSharedWish = async () => {
  const raw = route.query.wish
  const id = Number(Array.isArray(raw) ? raw[0] : raw)
  if (!Number.isInteger(id) || id <= 0) return
  filter.value = 'latest'
  highlightId.value = id
  await nextTick()

  const findWishEl = () =>
    listRef.value?.querySelector<HTMLElement>(`[data-wish-id="${id}"]`) ?? null
  let el = findWishEl()
  // 最多翻 8 页，避免异常数据导致死循环
  for (let i = 0; i < 8 && !el && wishStore.page < totalPages.value; i += 1) {
    await wishStore.loadPage(wishStore.page + 1).catch(() => undefined)
    await nextTick()
    el = findWishEl()
  }
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  window.setTimeout(() => {
    if (highlightId.value === id) highlightId.value = null
  }, 2400)
}

// 发布者展示名：优先昵称，其次账号
const displayName = computed(() => user.profile.nickname || user.account)
const initial = computed(() => displayName.value.slice(0, 1) || '新')

// 发布表单与筛选
const content = ref('')
// 匿名发布：服务端不会保存昵称与头像快照
const anonymous = ref(false)
const filter = ref<'latest' | 'mine'>('latest')
const keyword = ref('')
// 祝福列表容器：发布成功后滚动到这里
const listRef = ref<HTMLElement>()
// 刚发布的祝福 id：短暂高亮，帮助用户定位
const highlightId = ref<number | null>(null)

// 记录当前列表顶部 id：实时新增祝福时据此判断是否需要滚动展示
const knownTopId = ref(0)

// 实时新祝福：停留在列表顶部时自动滚动到新条目并高亮，避免只看到内容突然刷新
watch(
  () => wishStore.wishes[0]?.id ?? 0,
  async (id) => {
    const previous = knownTopId.value
    knownTopId.value = Math.max(knownTopId.value, id)
    if (!previous || !id || id <= previous) return
    // 自己刚发布时已由 publishWish 处理，避免重复滚动
    if (highlightId.value !== null) return
    if (filter.value !== 'latest' || keyword.value.trim()) return
    if (window.scrollY > 240) return
    highlightId.value = id
    await nextTick()
    listRef.value
      ?.querySelector<HTMLElement>(`[data-wish-id="${id}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => {
      if (highlightId.value === id) highlightId.value = null
    }, 1800)
  },
)

// 动图附件：本地预览，发布成功后清空
const imageFile = ref<File | null>(null)
const imagePreview = ref('')
const imageInput = ref<HTMLInputElement>()

// 支持的动图类型与大小上限（与后端保持一致）
const IMAGE_TYPES = ['image/gif', 'image/webp', 'image/png', 'image/jpeg']
const MAX_IMAGE_BYTES = 2 * 1024 * 1024

const clearImage = () => {
  if (imagePreview.value) URL.revokeObjectURL(imagePreview.value)
  imageFile.value = null
  imagePreview.value = ''
  if (imageInput.value) imageInput.value.value = ''
}

const openImagePicker = () => imageInput.value?.click()

const onPickImage = (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  if (!IMAGE_TYPES.includes(file.type)) {
    ElMessage.warning('请选择 GIF、WebP、PNG 或 JPG 图片')
    input.value = ''
    return
  }
  if (file.size > MAX_IMAGE_BYTES) {
    ElMessage.warning('动图需在 2MB 以内')
    input.value = ''
    return
  }
  clearImage()
  imageFile.value = file
  imagePreview.value = URL.createObjectURL(file)
}

onBeforeUnmount(clearImage)

// 当前账号发布的祝福：来自独立接口，不受公开列表分页影响
const myWishes = computed(() => wishStore.myWishes)

// 页签：数量实时跟随数据变化
const tabs = computed(() => [
  { key: 'latest' as const, label: `全部（${wishStore.total}）` },
  { key: 'mine' as const, label: `我的（${myWishes.value.length}）` },
])

// 分页：总页数随祝福总数变化
const totalPages = computed(() => Math.max(1, Math.ceil(wishStore.total / WISH_PAGE_SIZE)))

// 切换页码：拉取对应页后回到列表顶部
const goToPage = async (target: number) => {
  try {
    await wishStore.loadPage(target)
    await nextTick()
    listRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  } catch {
    ElMessage.error('分页加载失败，请稍后重试')
  }
}

// 排序方式：最新按发布时间，最热按回复数
const sortOptions: { key: WishSort; label: string }[] = [
  { key: 'latest', label: '最新' },
  { key: 'hot', label: '最热' },
]

const changeSort = async (next: WishSort) => {
  try {
    await wishStore.setSort(next)
  } catch {
    ElMessage.error('排序切换失败，请稍后重试')
  }
}

// 列表筛选：我的 + 关键词搜索
const filteredWishes = computed(() => {
  let list = filter.value === 'mine' ? myWishes.value : wishStore.wishes
  const kw = keyword.value.trim()
  if (kw) list = list.filter((wish) => wish.content.includes(kw) || wish.name.includes(kw))
  return list
})

const emptyText = computed(() => {
  if (filter.value === 'mine' && !user.isLoggedIn) return '登录后查看你发布的祝福'
  if (keyword.value.trim()) return '没有找到相关祝福'
  if (filter.value === 'mine') return '你还没有发布祝福，写下第一条吧'
  return '还没有祝福，写下第一条吧'
})

// 插入表情：追加到输入内容末尾，超过字数上限则忽略
const appendEmoji = (emoji: string) => {
  if (content.value.length + emoji.length > 120) return
  content.value += emoji
}

// 插入 @好友：已存在同一 @ 时跳过，避免接龙里重复出现同一个人
const appendMention = (mention: string) => {
  if (content.value.includes(mention)) return
  if (content.value.length + mention.length > 120) return
  content.value += mention
}

// 发布祝福：登录后才能发，作者直接取当前账号
const publishWish = async () => {
  const text = content.value.trim()
  if (!text && !imageFile.value) {
    ElMessage.warning('请写下祝福或选择一张动图')
    return
  }
  if (!user.isLoggedIn) {
    ElMessage.warning('登录后才能发布祝福')
    return
  }
  const wish = await wishStore
    .addWish(text, imageFile.value, anonymous.value)
    .catch((error: unknown) => {
      ElMessage.error(error instanceof ApiRequestError ? error.message : '祝福发布失败，请稍后重试')
      return null
    })
  if (!wish) return
  content.value = ''
  anonymous.value = false
  clearImage()
  // 发完回到「最新」并清空搜索，确保能看到刚发布的内容
  filter.value = 'latest'
  keyword.value = ''
  highlightId.value = wish.id
  ElMessage.success('祝福已发布')

  // 发布后回到第一页，确保能看到刚发布的内容
  await wishStore.load(true).catch(() => undefined)

  // 等新卡片渲染后滚动到列表顶部，并短暂高亮
  await nextTick()
  listRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  window.setTimeout(() => {
    if (highlightId.value === wish.id) highlightId.value = null
  }, 1600)
}

// 是否是本人发布的祝福：优先用服务端返回的 mine，兼容旧数据回退到账号比对
const isMine = (wish: Wish) => wish.mine ?? (!!wish.owner && wish.owner === user.account)

// 本人可管理；登录用户都可回复（包括自己的祝福，方便接龙）
const canManage = (wish: Wish) => user.isLoggedIn && isMine(wish)
const canReply = () => user.isLoggedIn

// 删除自己发布的祝福
const removeWish = async (wish: Wish) => {
  const summary = wish.content.length > 20 ? `${wish.content.slice(0, 20)}…` : wish.content
  try {
    await ElMessageBox.confirm(`确定删除这条祝福吗？\n「${summary}」删除后不可恢复`, '提示', {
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
  // 删空当前页时回到上一页
  if (filter.value === 'latest' && wishStore.page > 1 && !wishStore.wishes.length) {
    await goToPage(wishStore.page - 1)
  }
}
</script>

<template>
  <PageShell title="祝福墙" subtitle="写下你的新年心愿，也看看大家的祝福">
    <!-- 标题栏右侧：祝福条数 -->
    <template #actions>
      <span
        class="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs text-ink-500 ring-1 ring-black/5"
      >
        <span class="h-1.5 w-1.5 rounded-full bg-brand-500"></span>
        已有 {{ wishStore.total }} 条祝福
      </span>
    </template>

    <!-- 发布区：头像 + 输入框 + 发布按钮，参考主流社区发布框 -->
    <section class="mt-6 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5">
      <div class="flex items-start gap-3">
        <el-avatar :size="40" :src="user.profile.avatar || undefined" :alt="displayName">
          {{ initial }}
        </el-avatar>
        <div class="min-w-0 flex-1">
          <el-input
            v-model="content"
            type="textarea"
            :rows="3"
            maxlength="120"
            show-word-limit
            placeholder="写下你的新年祝福…"
            @keydown.ctrl.enter.prevent="publishWish"
          />
          <!-- 动图预览：发布前可移除 -->
          <div v-if="imagePreview" class="relative mt-3 inline-block">
            <img
              :src="imagePreview"
              alt="动图预览"
              class="max-h-40 rounded-xl ring-1 ring-black/5"
            />
            <button
              type="button"
              class="absolute -top-2 -right-2 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-black/60 text-xs text-white transition hover:bg-black/75"
              aria-label="移除动图"
              @click="clearImage"
            >
              ×
            </button>
          </div>
          <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p class="text-xs text-ink-400">
              <template v-if="user.isLoggedIn">
                将以「{{ anonymous ? '匿名祝福' : displayName }}」的身份发布 · Ctrl + Enter 快速发布
              </template>
              <template v-else>
                <RouterLink to="/login" class="text-brand-600">登录</RouterLink>
                后即可发布祝福
              </template>
            </p>
            <div class="flex items-center gap-2">
              <el-checkbox v-model="anonymous" size="small">匿名</el-checkbox>
              <input
                ref="imageInput"
                type="file"
                accept="image/gif,image/webp,image/png,image/jpeg"
                class="hidden"
                @change="onPickImage"
              />
              <button
                type="button"
                class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-500 transition hover:bg-black/5"
                title="添加动图"
                aria-label="添加动图"
                @click="openImagePicker"
              >
                <el-icon :size="18"><Picture /></el-icon>
              </button>
              <FriendMentionPicker @select="appendMention" />
              <EmojiPicker @select="appendEmoji" />
              <el-button type="primary" round @click="publishWish">发布祝福</el-button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 祝福弹幕：轮询新祝福，实时飘过 -->
    <WishDanmaku class="mt-4" />

    <!-- 筛选与搜索 -->
    <section class="mt-8">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <div class="flex items-center gap-1 rounded-full bg-white p-1 ring-1 ring-black/5">
            <button
              v-for="tab in tabs"
              :key="tab.key"
              type="button"
              class="cursor-pointer rounded-full px-3.5 py-1.5 text-sm transition"
              :class="
                filter === tab.key ? 'bg-brand-600 text-white' : 'text-ink-600 hover:text-brand-600'
              "
              @click="filter = tab.key"
            >
              {{ tab.label }}
            </button>
          </div>

          <!-- 排序：仅「全部」时可选最新 / 最热 -->
          <div
            v-if="filter === 'latest'"
            class="flex items-center gap-1 rounded-full bg-white p-1 ring-1 ring-black/5"
          >
            <button
              v-for="option in sortOptions"
              :key="option.key"
              type="button"
              class="cursor-pointer rounded-full px-3.5 py-1.5 text-sm transition"
              :class="
                wishStore.sort === option.key
                  ? 'bg-gold-100 text-gold-700'
                  : 'text-ink-600 hover:text-gold-600'
              "
              @click="changeSort(option.key)"
            >
              {{ option.label }}
            </button>
          </div>
        </div>
        <el-input
          v-model="keyword"
          placeholder="搜索本页祝福或昵称"
          clearable
          class="w-full sm:w-64"
        />
      </div>

      <p class="mt-3 text-xs text-ink-400">
        {{
          filter === 'mine'
            ? '只显示你发布的祝福'
            : wishStore.sort === 'hot'
              ? '按回复与表情互动的热度排列'
              : '最新发布的排在最前'
        }}
      </p>

      <!-- 首屏骨架屏：避免白屏跳动 -->
      <div
        v-if="wishStore.loading && !filteredWishes.length"
        class="mt-4 columns-1 gap-4 sm:columns-2 lg:columns-3"
      >
        <div
          v-for="i in 6"
          :key="i"
          class="mb-4 break-inside-avoid rounded-2xl bg-white p-5 ring-1 ring-black/5"
        >
          <el-skeleton animated :rows="3" />
        </div>
      </div>

      <!-- 瀑布流：统一白卡，靠内容长短形成错落感 -->
      <ul
        v-else-if="filteredWishes.length"
        ref="listRef"
        class="mt-4 columns-1 gap-4 sm:columns-2 lg:columns-3"
      >
        <WishCard
          v-for="wish in filteredWishes"
          :key="wish.id"
          :wish="wish"
          :data-wish-id="wish.id"
          :can-manage="canManage(wish)"
          :can-reply="canReply()"
          :account="user.account"
          :highlighted="highlightId === wish.id"
          class="mb-4"
          @remove="removeWish"
        />
      </ul>

      <!-- 空状态：区分未登录、搜索无结果和没有数据 -->
      <EmptyState v-else class="mt-4" icon="ChatLineSquare" :text="emptyText" />

      <!-- 分页：只在「全部」页签展示，每页 WISH_PAGE_SIZE 条 -->
      <div v-if="filter === 'latest' && wishStore.total" class="mt-6 flex justify-center">
        <el-pagination
          background
          layout="prev, pager, next"
          :total="wishStore.total"
          :page-size="WISH_PAGE_SIZE"
          :current-page="wishStore.page"
          :pager-count="5"
          hide-on-single-page
          @current-change="goToPage"
        />
      </div>
    </section>
  </PageShell>
</template>
