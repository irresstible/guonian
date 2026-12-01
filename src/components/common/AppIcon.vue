<script setup lang="ts">
// 统一自绘线性图标：24px 网格、1.7 描边、currentColor，用于替代聊天等场景的 emoji 图标
// 仅收录 Element Plus 图标库没有的图形，通用图形继续用 @element-plus/icons-vue
// 名称限定在 props.name 联合类型内，新增图形需同时扩展类型与下方映射。
const props = withDefaults(
  defineProps<{
    name: 'smile' | 'sticker' | 'pin' | 'bell-off' | 'wave'
    size?: number
  }>(),
  { size: 16 },
)

// 每个图标由若干 path 组成，键名须与 props.name 对应；映射缺项时模板取不到图形
const ICON_PATHS: Record<string, string[]> = {
  smile: [
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
    'M8.5 14.2c.9 1.1 2.1 1.7 3.5 1.7s2.6-.6 3.5-1.7',
    'M9 9.4h.01',
    'M15 9.4h.01',
  ],
  sticker: [
    'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7.2L14.2 20H6a2 2 0 0 1-2-2V6Z',
    'M14.5 20v-3.5a2 2 0 0 1 2-2H20',
    'M8.8 10.2h.01',
    'M13.8 10.2h.01',
    'M9.4 13.2c.7.7 1.6 1.1 2.6 1.1',
  ],
  pin: ['M9.4 4.2h5.2l-.6 4.8 2.6 3H6.4l2.6-3-.6-4.8Z', 'M12 12v7.8'],
  'bell-off': [
    'M6.2 14.6c1-1.1 1.9-2.7 1.9-5.7a3.9 3.9 0 0 1 6.6-2.8',
    'M17.8 11.5c.1 2.2.9 3.5 1.9 4.4H7.4',
    'M10.4 18.4a1.8 1.8 0 0 0 3.2 0',
    'M4.5 4.2l15 15.3',
  ],
  wave: [
    'M7.6 12.6V6.2a1.4 1.4 0 0 1 2.8 0v5',
    'M10.4 11.2V4.6a1.4 1.4 0 0 1 2.8 0v6.4',
    'M13.2 11V6a1.4 1.4 0 0 1 2.8 0v6.8',
    'M16 13.6v-1.2a1.4 1.4 0 0 1 2.8.1v2.3A6.9 6.9 0 0 1 11.9 21h-.6a6.1 6.1 0 0 1-4.7-2.2l-2.3-2.9a1.3 1.3 0 0 1 2-1.7l1.3 1.6',
  ],
}
</script>

<template>
  <svg
    :width="props.size"
    :height="props.size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path v-for="(d, index) in ICON_PATHS[props.name]" :key="index" :d="d" />
  </svg>
</template>
