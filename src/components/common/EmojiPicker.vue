<script setup lang="ts">
// 表情选择器：点击触发按钮弹出 emoji-picker 弹层，选中后向父级抛出 unicode 字符。
// 表情库是 Web Component，首次打开才挂载并只加载中文数据，降低首屏开销。
// 插入位置与字数上限（如 120/500）由父级输入框控制，本组件不做截断。
import { nextTick, onBeforeUnmount, ref } from 'vue'
// 表情库：Web Component，按需加载中文表情数据，避免进页面就下载
import 'emoji-picker-element'
import zhCN from 'emoji-picker-element/i18n/zh_CN.js'
import zhEmojiDataUrl from 'emoji-picker-element-data/zh/emojibase/data.json?url'
// 自绘线性图标：替换原来的 emoji 触发按钮
import AppIcon from '@/components/common/AppIcon.vue'

// 小尺寸用于回复框等紧凑场景
const props = withDefaults(defineProps<{ small?: boolean }>(), { small: false })

const emit = defineEmits<{ select: [emoji: string] }>()

const visible = ref(false)
const host = ref<HTMLElement>()
let pickerEl: HTMLElement | null = null

// 首次打开弹层时再挂载表情库，减少首屏体积与请求
const ensurePicker = async () => {
  await nextTick()
  if (!host.value || pickerEl) return

  const picker = document.createElement('emoji-picker')
  picker.dataSource = zhEmojiDataUrl
  picker.i18n = zhCN
  picker.style.width = '100%'
  picker.style.height = '340px'
  picker.addEventListener('emoji-click', (event) => {
    const unicode = event.detail.unicode
    if (unicode) emit('select', unicode)
  })

  host.value.appendChild(picker)
  pickerEl = picker
}

// 卸载时移除动态创建的 Web Component，避免弹层销毁后节点残留
onBeforeUnmount(() => {
  pickerEl?.remove()
  pickerEl = null
})
</script>

<template>
  <el-popover
    v-model:visible="visible"
    placement="top-end"
    :width="332"
    trigger="click"
    @show="ensurePicker"
  >
    <template #reference>
      <button
        type="button"
        class="flex shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-500 leading-none transition hover:bg-canvas hover:text-ink-700"
        :class="props.small ? 'h-6 w-6' : 'h-8 w-8'"
        title="插入表情"
        aria-label="插入表情"
      >
        <AppIcon name="smile" :size="props.small ? 15 : 17" />
      </button>
    </template>
    <div ref="host" class="min-h-85 w-full" />
  </el-popover>
</template>
