<script setup lang="ts">
// reactive：表单数据；ref：表单实例与状态；computed：控制提交按钮是否可用
import { computed, onBeforeUnmount, reactive, ref } from 'vue'
// ElMessage：发送验证码、重置结果的轻提示
import { ElMessage } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
// 重置成功后回到登录页
import { useRouter } from 'vue-router'
// 与登录/注册页共用同一张背景图
import loginBg from '@/assets/img/login.jpg'
// 认证页统一布局：背景图 + 半透明卡片
import AuthLayout from '@/components/AuthLayout.vue'
// 找回密码：验证码由服务端下发并校验，密码重置写入服务端账号
import { resetPassword, sendPasswordCode } from '@/api/auth'
import { ApiRequestError } from '@/api/http'

interface ResetForm {
  phone: string
  smsCode: string
  password: string
  confirmPassword: string
}

const router = useRouter()
const formRef = ref<FormInstance>()
const submitting = ref(false)
// 重新获取验证码的倒计时秒数
const countdown = ref(0)
let countdownTimer: number | undefined

// 表单数据源
const form = reactive<ResetForm>({
  phone: '',
  smsCode: '',
  password: '',
  confirmPassword: '',
})

// 校验规则：手机号、短信验证码、新密码、确认密码
const rules: FormRules<ResetForm> = {
  phone: [
    { required: true, message: '请填写手机号码', trigger: 'blur' },
    { pattern: /^1[3-9]\d{9}$/, message: '手机号格式不正确', trigger: 'blur' },
  ],
  smsCode: [
    { required: true, message: '请填写短信验证码', trigger: 'blur' },
    { pattern: /^\d{6}$/, message: '验证码为 6 位数字', trigger: 'blur' },
  ],
  password: [
    { required: true, message: '请填写新密码', trigger: 'blur' },
    { min: 6, max: 20, message: '密码长度为 6-20 位', trigger: 'blur' },
  ],
  confirmPassword: [
    { required: true, message: '请再次输入新密码', trigger: 'blur' },
    {
      validator: (_rule, value, callback) => {
        if (value !== form.password) {
          callback(new Error('两次输入的密码不一致'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
}

// 表单填完整后才点亮按钮
const canSubmit = computed(
  () =>
    /^1[3-9]\d{9}$/.test(form.phone) &&
    form.smsCode.length === 6 &&
    form.password.length >= 6 &&
    form.confirmPassword.length >= 6,
)

// 倒计时：重新获取验证码的冷却时间
const startCountdown = (seconds: number) => {
  if (countdownTimer) window.clearInterval(countdownTimer)
  countdown.value = seconds
  countdownTimer = window.setInterval(() => {
    countdown.value -= 1
    if (countdown.value <= 0) {
      window.clearInterval(countdownTimer)
      countdownTimer = undefined
    }
  }, 1000)
}

// 发送验证码：服务端校验账号并生成 6 位验证码（写入 D1 供后端查询，不在页面展示）
const sendSmsCode = async () => {
  if (countdown.value > 0 || !formRef.value) return
  const valid = await formRef.value.validateField('phone').catch(() => false)
  if (!valid) return

  try {
    await sendPasswordCode(form.phone)
    ElMessage.success('验证码已发送，请注意查收')
    startCountdown(60)
  } catch (error) {
    if (error instanceof ApiRequestError) {
      const retry = (error.details as { retryAfterSeconds?: number } | undefined)
        ?.retryAfterSeconds
      ElMessage.warning(error.message)
      if (retry) startCountdown(Math.max(1, Math.ceil(retry)))
      return
    }
    ElMessage.error('验证码发送失败，请稍后重试')
  }
}

// 组件卸载时清掉倒计时
onBeforeUnmount(() => {
  if (countdownTimer) window.clearInterval(countdownTimer)
})

// 提交：服务端校验验证码后重置密码，成功后回登录页
const handleSubmit = async () => {
  if (!formRef.value) return
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) return

  submitting.value = true
  try {
    await resetPassword(form.phone, form.smsCode, form.password)
    ElMessage.success('密码已重置，请使用新密码登录')
    router.push('/login')
  } catch (error) {
    ElMessage.error(error instanceof ApiRequestError ? error.message : '重置失败，请稍后重试')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <AuthLayout :background="loginBg">
    <template #title>
      <h1 class="text-center text-2xl font-medium text-gray-900">找回密码</h1>
    </template>
    <template #subtitle>
      <p class="mt-2 text-center text-sm text-gray-700">通过注册手机号验证身份，设置新的登录密码</p>
    </template>

    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-position="left"
      label-width="72px"
      hide-required-asterisk
      class="mt-6 sm:mt-8"
      @submit.prevent="handleSubmit"
    >
      <el-form-item label="手机号" prop="phone" class="mb-4!">
        <el-input
          v-model="form.phone"
          placeholder="请填写注册手机号"
          maxlength="11"
          class="[&_.el-input__wrapper]:bg-transparent [&_.el-input__wrapper]:px-0 [&_.el-input__wrapper]:shadow-none"
        />
      </el-form-item>

      <el-form-item label="验证码" prop="smsCode" class="mb-4!">
        <div class="flex w-full items-center gap-2">
          <el-input
            v-model="form.smsCode"
            placeholder="请输入验证码"
            maxlength="6"
            class="[&_.el-input__wrapper]:min-w-0 [&_.el-input__wrapper]:bg-transparent [&_.el-input__wrapper]:px-0 [&_.el-input__wrapper]:shadow-none"
          />
          <button
            type="button"
            class="shrink-0 cursor-pointer text-sm text-[#576b95] disabled:cursor-not-allowed disabled:text-gray-400"
            :disabled="countdown > 0"
            @click="sendSmsCode"
          >
            {{ countdown > 0 ? `${countdown}s 后重发` : '获取验证码' }}
          </button>
        </div>
      </el-form-item>

      <el-form-item label="新密码" prop="password" class="mb-4!">
        <el-input
          v-model="form.password"
          type="password"
          placeholder="请填写新密码"
          show-password
          class="[&_.el-input__wrapper]:bg-transparent [&_.el-input__wrapper]:px-0 [&_.el-input__wrapper]:shadow-none"
        />
      </el-form-item>

      <el-form-item label="确认密码" prop="confirmPassword" class="mb-4!">
        <el-input
          v-model="form.confirmPassword"
          type="password"
          placeholder="请再次填写新密码"
          show-password
          class="[&_.el-input__wrapper]:bg-transparent [&_.el-input__wrapper]:px-0 [&_.el-input__wrapper]:shadow-none"
        />
      </el-form-item>

      <div class="mt-8 flex justify-center sm:mt-12">
        <el-button
          type="primary"
          size="large"
          round
          class="w-2/3"
          :disabled="!canSubmit"
          :loading="submitting"
          @click="handleSubmit"
        >
          重置密码
        </el-button>
      </div>
    </el-form>

    <!-- 快捷跳转：登录 / 注册 / 返回首页 -->
    <template #footer>
      <div
        class="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm text-[#576b95]"
      >
        <RouterLink to="/login" class="no-underline">返回登录</RouterLink>
        <span class="text-gray-300">|</span>
        <RouterLink to="/register" class="no-underline">立即注册</RouterLink>
        <span class="text-gray-300">|</span>
        <RouterLink to="/" class="no-underline">返回首页</RouterLink>
      </div>
    </template>
  </AuthLayout>
</template>
