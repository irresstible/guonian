<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue'
// 表情库：Web Component，按需加载中文表情数据，避免进页面就下载
import 'emoji-picker-element'
import zhCN from 'emoji-picker-element/i18n/zh_CN.js'
import zhEmojiDataUrl from 'emoji-picker-element-data/zh/emojibase/data.json?url'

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
        class="flex shrink-0 cursor-pointer items-center justify-center rounded-full leading-none transition hover:bg-black/5"
        :class="props.small ? 'h-6 w-6 text-sm' : 'h-8 w-8 text-base'"
        title="插入表情"
        aria-label="插入表情"
      >
        😊
      </button>
    </template>
    <div ref="host" class="min-h-85 w-full" />
  </el-popover>
</template>
