<script setup lang="ts">
// computed：展示名/筛选项；nextTick：发布后滚动定位；onMounted：进入页面拉取列表
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
// ElMessage：发布/删除的轻提示；ElMessageBox：删除前二次确认
import { ElMessage, ElMessageBox } from 'element-plus'
// Comment：弹幕开关图标
import { Comment, Picture } from '@element-plus/icons-vue'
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
// 公共组件：页面外框（工具行标题）、空状态、祝福卡片
import PageShell from '@/components/layout/PageShell.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import WishCard from '@/components/wish/WishCard.vue'
import WishDanmaku from '@/components/wish/WishDanmaku.vue'
import EmojiPicker from '@/components/common/EmojiPicker.vue'
import FriendMentionPicker from '@/components/common/FriendMentionPicker.vue'

const wishStore = useWishStore()
const user = useUserStore()
const route = useRoute()

// 进入页面拉取服务端祝福列表（游客也可读），登录后同时拉取我的祝福
// 加载失败：不打断输入，列表区展示可重试空态
const wishLoadFailed = ref(false)
const retryLoadWishes = async () => {
  wishLoadFailed.value = false
  await wishStore.load().catch(() => {
    wishLoadFailed.value = true
  })
}

onMounted(async () => {
  document.addEventListener('pointerdown', onDocPointerDown, true)
  await wishStore.load().catch(() => {
    wishLoadFailed.value = true
  })
  if (user.isLoggedIn) wishStore.loadMine().catch(() => undefined)
  knownTopId.value = wishStore.wishes[0]?.id ?? 0
  // 登录回跳（intent=publish）或刷新：恢复暂存草稿并展开发布器聚焦
  const savedDraft = window.sessionStorage.getItem(DRAFT_KEY)
  if (savedDraft && !content.value) content.value = savedDraft
  if (route.query.intent === 'publish') {
    composerOpen.value = true
    await nextTick()
    composerInputRef.value?.focus()
  }
  focusSharedWish()
})

// 已在祝福墙时点击通知里的新目标：路由 query 变化后重新定位
watch(
  () => route.query.wish,
  () => {
    focusSharedWish()
  },
)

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

// 草稿实时暂存：登录回跳后恢复，游客写的内容不丢（动图附件无法持久化）
const DRAFT_KEY = 'wish-draft'
watch(content, (value) => {
  if (value) window.sessionStorage.setItem(DRAFT_KEY, value)
  else window.sessionStorage.removeItem(DRAFT_KEY)
})
// 匿名发布：服务端不会保存昵称与头像快照
const anonymous = ref(false)
const filter = ref<'latest' | 'mine'>('latest')
const keyword = ref('')
// 发布器展开状态：聚焦后展开工具行；点击发布器以外区域且无内容时自动收起
const composerOpen = ref(false)
const composerBoxRef = ref<HTMLElement>()
// 发布器输入实例：登录回跳后自动聚焦
const composerInputRef = ref<{ focus: () => void } | null>(null)

// 点击外部收起：发布器自身与 teleported 的表情/@ 弹层（.el-popover）不算外部
const onDocPointerDown = (event: PointerEvent) => {
  const target = event.target as HTMLElement | null
  if (!target) return
  if (composerBoxRef.value?.contains(target)) return
  if (target.closest('.el-popover')) return
  if (!content.value.trim() && !imageFile.value) composerOpen.value = false
}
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

// 祝福弹幕：默认收起，用户可开启；选择记入 localStorage，下次进入保持
const DANMAKU_KEY = 'wish-danmaku'
const danmakuOn = ref(window.localStorage.getItem(DANMAKU_KEY) === '1')
const toggleDanmaku = () => {
  danmakuOn.value = !danmakuOn.value
  window.localStorage.setItem(DANMAKU_KEY, danmakuOn.value ? '1' : '0')
}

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

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown, true)
  clearImage()
})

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
  composerOpen.value = false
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
  <PageShell title="祝福墙" subtitle="写下你的心愿，也看看大家的祝福">
    <!-- 工具行右侧：祝福条数 + 弹幕开关 -->
    <template #actions>
      <span class="text-sm text-ink-400 tabular-nums">已有 {{ wishStore.total }} 条</span>
      <button
        type="button"
        class="flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs transition"
        :class="
          danmakuOn
            ? 'border-accent bg-accent-soft text-accent-strong'
            : 'border-line bg-surface text-ink-500 hover:border-ink-300'
        "
        :aria-pressed="danmakuOn"
        @click="toggleDanmaku"
      >
        <el-icon :size="14"><Comment /></el-icon>
        弹幕 {{ danmakuOn ? '开' : '关' }}
      </button>
    </template>

    <!-- 祝福弹幕：默认收起，开关在标题行 -->
    <WishDanmaku v-if="danmakuOn" class="mt-4" />

    <!-- 桌面双栏：左侧常驻发布器，右侧浏览与筛选；移动端保持单列 -->
    <div class="mt-6 grid gap-6 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:items-start">
      <!-- 发布器：头像与无边框输入融为一体，聚焦展开工具行，点击外部自动收起 -->
      <aside class="min-w-0 lg:sticky lg:top-20">
        <section
          ref="composerBoxRef"
          class="rounded-xl border bg-surface p-3 transition sm:p-4"
          :class="composerOpen ? 'border-accent/40' : 'border-line'"
        >
          <div class="flex items-start gap-3">
            <el-avatar :size="36" :src="user.profile.avatar || undefined" :alt="displayName">
              {{ initial }}
            </el-avatar>
            <div class="min-w-0 flex-1">
              <el-input
                ref="composerInputRef"
                v-model="content"
                type="textarea"
                :autosize="{ minRows: 1, maxRows: 5 }"
                maxlength="120"
                resize="none"
                class="composer-input"
                placeholder="写下你的祝福…"
                @focus="composerOpen = true"
                @keydown.ctrl.enter.prevent="publishWish"
              />
              <!-- 动图预览：发布前可移除 -->
              <div v-if="imagePreview" class="relative mt-3 inline-block">
                <img
                  :src="imagePreview"
                  alt="动图预览"
                  class="max-h-40 rounded-lg border border-line"
                />
                <button
                  type="button"
                  class="absolute -top-2 -right-2 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-ink-800 text-xs text-white transition hover:bg-ink-700"
                  aria-label="移除动图"
                  @click="clearImage"
                >
                  ×
                </button>
              </div>
              <!-- 工具行：聚焦或已有内容时显示 -->
              <div
                v-if="composerOpen || content || imagePreview"
                class="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
              >
                <p class="min-w-0 text-xs text-ink-400">
                  <template v-if="user.isLoggedIn">
                    将以「{{ anonymous ? '匿名祝福' : displayName }}」的身份发布 · Ctrl + Enter
                    快速发布
                  </template>
                  <template v-else>
                    <RouterLink
                      :to="`/login?redirect=${encodeURIComponent('/wish?intent=publish')}`"
                      class="font-medium text-accent-strong no-underline hover:underline"
                    >
                      登录
                    </RouterLink>
                    后即可发布，已输入的内容会自动保留
                  </template>
                </p>
                <div class="flex flex-wrap items-center gap-1.5">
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
                    class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-500 transition hover:bg-canvas hover:text-ink-700"
                    title="添加动图"
                    aria-label="添加动图"
                    @click="openImagePicker"
                  >
                    <el-icon :size="16"><Picture /></el-icon>
                  </button>
                  <FriendMentionPicker @select="appendMention" />
                  <EmojiPicker @select="appendEmoji" />
                  <!-- 自绘计数：不再用 EP 的框内计数，跟发布按钮同行右对齐 -->
                  <span v-if="composerOpen" class="mr-1 text-[11px] text-ink-300 tabular-nums">
                    {{ content.length }} / 120
                  </span>
                  <el-button v-if="user.isLoggedIn" type="primary" @click="publishWish">
                    发布祝福
                  </el-button>
                  <!-- 游客：按钮即登录入口，携带回跳，登录后恢复草稿并聚焦 -->
                  <el-button
                    v-else
                    type="primary"
                    tag="RouterLink"
                    :to="`/login?redirect=${encodeURIComponent('/wish?intent=publish')}`"
                  >
                    登录后发布
                  </el-button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </aside>

      <!-- 右侧：筛选、搜索、列表与分页 -->
      <section class="min-w-0">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <div class="flex items-center gap-1 rounded-full border border-line bg-surface p-1">
              <button
                v-for="tab in tabs"
                :key="tab.key"
                type="button"
                class="cursor-pointer rounded-full px-3.5 py-1.5 text-sm transition"
                :class="
                  filter === tab.key
                    ? 'bg-accent-soft font-medium text-accent-strong'
                    : 'text-ink-500 hover:text-ink-900'
                "
                :aria-pressed="filter === tab.key"
                @click="filter = tab.key"
              >
                {{ tab.label }}
              </button>
            </div>

            <!-- 排序：仅「全部」时可选最新 / 最热 -->
            <div
              v-if="filter === 'latest'"
              class="flex items-center gap-1 rounded-full border border-line bg-surface p-1"
            >
              <button
                v-for="option in sortOptions"
                :key="option.key"
                type="button"
                class="cursor-pointer rounded-full px-3.5 py-1.5 text-sm transition"
                :class="
                  wishStore.sort === option.key
                    ? 'bg-accent-soft font-medium text-accent-strong'
                    : 'text-ink-500 hover:text-ink-900'
                "
                :aria-pressed="wishStore.sort === option.key"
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
          class="mt-4 columns-1 gap-4 sm:columns-2"
        >
          <div
            v-for="i in 6"
            :key="i"
            class="mb-4 break-inside-avoid rounded-xl border border-line bg-surface p-5"
          >
            <el-skeleton animated :rows="3" />
          </div>
        </div>

        <!-- 加载失败：可重试空态，不打断已输入的草稿 -->
        <EmptyState
          v-else-if="wishLoadFailed"
          class="mt-4"
          icon="ChatLineSquare"
          text="祝福加载失败，请检查网络后重试"
          retryable
          @retry="retryLoadWishes"
        />

        <!-- 瀑布流：统一白卡，靠内容长短形成错落感 -->
        <ul
          v-else-if="filteredWishes.length"
          ref="listRef"
          class="mt-4 columns-1 gap-4 sm:columns-2"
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
    </div>
  </PageShell>
</template>

<style scoped>
/* 发布器输入：去掉内层边框与缩放手柄，与卡片融为一体；左对齐让正文与工具行同一基线。
   min-height 兑底：EP autosize 对自定义内边距/行高的计算会差几 px，
   收起单行时占位文字不再被裁底 */
.composer-input :deep(.el-textarea__inner) {
  background: transparent;
  box-shadow: none;
  padding: 8px 0;
  font-size: 15px;
  line-height: 1.6;
  min-height: 42px !important;
  resize: none;
}

.composer-input :deep(.el-textarea__inner::placeholder) {
  color: var(--color-ink-300);
}

/* 多行时隐藏滚动条（120 字上限溢出极少，滚轮仍可滚动），去掉 Windows 原生箭头与残影 */
.composer-input :deep(.el-textarea__inner::-webkit-scrollbar) {
  width: 0;
  height: 0;
}

.composer-input :deep(.el-textarea__inner::-webkit-scrollbar-thumb) {
  background: var(--color-line);
  border-radius: 9999px;
}

.composer-input :deep(.el-textarea__inner::-webkit-scrollbar-button) {
  display: none;
}
</style>
