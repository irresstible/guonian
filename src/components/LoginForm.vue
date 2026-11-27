<script setup lang="ts">
// 可复用的登录表单：登录页只负责布局与回跳，表单逻辑集中在这里
import { computed, reactive, ref } from 'vue'
// ElMessage：登录结果提示
import { ElMessage } from 'element-plus'
// 只导入类型，编译后擦除
import type { FormInstance, FormRules } from 'element-plus'
// 登录状态：调用服务端接口，成功后写入会话 Cookie
import { useUserStore } from '@/stores/user'
// 接口错误类型：用于区分账号锁定、密码错误等情况
import { ApiRequestError } from '@/api/http'
// 图形验证码组件：通过 v-model:code 把当前答案传给父组件
import ImageCaptcha from '@/components/ImageCaptcha.vue'

interface LoginForm {
  account: string
  password: string
  captcha: string
}

// 登录成功由父组件决定后续动作（页面跳转 / 关闭弹窗）
const emit = defineEmits<{ success: [] }>()

const user = useUserStore()

// el-form 实例，validate() 需要
const formRef = ref<FormInstance>()
// 提交中状态，控制按钮 loading
const submitting = ref(false)
// 验证码组件实例：校验失败或登录成功后调用 refresh() 换一张
const captchaRef = ref<InstanceType<typeof ImageCaptcha>>()
// 当前图形验证码答案：由子组件 update:code 事件写入
const captchaCode = ref('')

const form = reactive<LoginForm>({
  account: '',
  password: '',
  captcha: '',
})

const rules: FormRules<LoginForm> = {
  account: [
    { required: true, message: '请填写账户名', trigger: 'blur' },
    { min: 3, max: 20, message: '账户名长度为 3-20 位', trigger: 'blur' },
  ],
  password: [
    { required: true, message: '请填写密码', trigger: 'blur' },
    { min: 6, max: 20, message: '密码长度为 6-20 位', trigger: 'blur' },
  ],
  captcha: [
    { required: true, message: '请填写验证码', trigger: 'blur' },
    {
      validator: (_rule, value, callback) => {
        if (value.trim().toUpperCase() !== captchaCode.value.toUpperCase()) {
          callback(new Error('验证码不正确'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
}

// 表单未填完整时不亮起按钮
const canSubmit = computed(
  () =>
    form.account.trim().length >= 3 && form.password.length >= 6 && form.captcha.length === 4,
)

// 刷新图形验证码并清空输入，避免同一张验证码被重复尝试
const resetCaptcha = () => {
  captchaRef.value?.refresh()
  form.captcha = ''
}

// 把接口错误翻译成用户能理解的提示
const authErrorMessage = (error: unknown): string => {
  if (!(error instanceof ApiRequestError)) return '登录失败，请稍后重试'
  if (error.code === 'ACCOUNT_LOCKED') {
    const details = error.details as { retryAfterSeconds?: unknown } | undefined
    const seconds = typeof details?.retryAfterSeconds === 'number' ? details.retryAfterSeconds : 0
    return seconds > 0
      ? `尝试次数过多，请 ${Math.ceil(seconds / 60)} 分钟后再试`
      : '尝试次数过多，账号已临时锁定'
  }
  if (error.code === 'INVALID_CREDENTIALS') return '账号或密码不正确'
  return error.message || '登录失败，请稍后重试'
}

// 登录提交：校验表单 → 调用服务端 → 记录会话
const handleSubmit = async () => {
  if (!formRef.value || submitting.value) return

  // 校验失败会 reject，catch 成 false 避免未捕获异常
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) {
    resetCaptcha()
    return
  }

  submitting.value = true
  try {
    await user.login(form.account.trim(), form.password)
    ElMessage.success('登录成功')
    emit('success')
  } catch (error) {
    resetCaptcha()
    ElMessage.error(authErrorMessage(error))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <h1 class="text-center text-2xl font-medium text-gray-900">账号密码登录</h1>

  <el-form
    ref="formRef"
    :model="form"
    :rules="rules"
    label-position="left"
    label-width="72px"
    hide-required-asterisk
    class="mt-10"
    @submit.prevent="handleSubmit"
  >
    <el-form-item label="账号" prop="account" class="mb-4!">
      <el-input
        v-model="form.account"
        placeholder="请填写账户名"
        class="[&_.el-input__wrapper]:bg-transparent [&_.el-input__wrapper]:px-0 [&_.el-input__wrapper]:shadow-none"
      />
    </el-form-item>

    <el-form-item label="密码" prop="password" class="mb-4!">
      <el-input
        v-model="form.password"
        type="password"
        placeholder="请填写密码"
        show-password
        class="[&_.el-input__wrapper]:bg-transparent [&_.el-input__wrapper]:px-0 [&_.el-input__wrapper]:shadow-none"
        @keyup.enter="handleSubmit"
      />
    </el-form-item>

    <el-form-item label="验证码" prop="captcha" class="mb-4!">
      <div class="flex w-full items-center gap-2">
        <el-input
          v-model="form.captcha"
          placeholder="请输入右侧字符"
          maxlength="4"
          class="[&_.el-input__wrapper]:min-w-0 [&_.el-input__wrapper]:bg-transparent [&_.el-input__wrapper]:px-0 [&_.el-input__wrapper]:shadow-none"
        />
        <!-- v-model:code 把组件生成的答案同步到 captchaCode -->
        <ImageCaptcha ref="captchaRef" v-model:code="captchaCode" />
      </div>
    </el-form-item>

    <p class="mt-3 text-[13px] font-medium text-gray-800">上述账号仅用于登录验证</p>

    <!-- 底部：居中按钮 -->
    <div class="mt-16 flex justify-center">
      <el-button
        type="primary"
        size="large"
        round
        class="w-2/3"
        :disabled="!canSubmit"
        :loading="submitting"
        @click="handleSubmit"
      >
        同意并登录
      </el-button>
    </div>
  </el-form>
</template>

<style scoped>
/* 加深输入文字、占位符和字段名，保证在透明卡片或弹窗中可读 */
:deep(.el-input__inner) {
  font-size: 15px;
  color: #111827;
}

:deep(.el-input__inner::placeholder) {
  color: #4b5563;
}

:deep(.el-form-item__label) {
  font-weight: 600;
  color: #111827;
}
</style>
