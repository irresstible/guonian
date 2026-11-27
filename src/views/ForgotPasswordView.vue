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
// 注册表查询与密码更新
import { findUser, updatePassword } from '@/api/user'

interface ResetForm {
  phone: string
  smsCode: string
  password: string
  confirmPassword: string
}

const router = useRouter()
const formRef = ref<FormInstance>()
const submitting = ref(false)
// 已下发的演示验证码，真实项目由后端发送并校验
const smsCodeSent = ref('')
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
    {
      validator: (_rule, value, callback) => {
        if (!smsCodeSent.value) {
          callback(new Error('请先获取验证码'))
          return
        }
        if (value !== smsCodeSent.value) {
          callback(new Error('验证码不正确'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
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

// 发送验证码：先校验手机号并确认账号已注册，再生成演示验证码并倒计时
const sendSmsCode = async () => {
  if (countdown.value > 0 || !formRef.value) return
  const valid = await formRef.value.validateField('phone').catch(() => false)
  if (!valid) return
  if (!findUser(form.phone)) {
    ElMessage.warning('该手机号尚未注册')
    return
  }
  smsCodeSent.value = String(Math.floor(100000 + Math.random() * 900000))
  ElMessage.success('验证码已发送')
  countdown.value = 60
  countdownTimer = window.setInterval(() => {
    countdown.value -= 1
    if (countdown.value <= 0) {
      window.clearInterval(countdownTimer)
      countdownTimer = undefined
    }
  }, 1000)
}

// 组件卸载时清掉倒计时
onBeforeUnmount(() => {
  if (countdownTimer) window.clearInterval(countdownTimer)
})

// 提交：校验 → 更新本地注册表中的密码 → 回登录页
const handleSubmit = async () => {
  if (!formRef.value) return
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) return

  submitting.value = true
  try {
    const ok = updatePassword(form.phone, form.password)
    if (!ok) {
      ElMessage.error('该手机号尚未注册，无法重置密码')
      return
    }
    ElMessage.success('密码已重置，请使用新密码登录')
    router.push('/login')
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
      <p class="mt-2 text-center text-sm text-gray-700">验证注册手机号后设置新密码</p>
    </template>

    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-position="left"
      label-width="88px"
      hide-required-asterisk
      class="mt-8"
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
            placeholder="请填写短信验证码"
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

      <!-- 演示环境没有真实短信，把验证码固定显示出来便于测试 -->
      <p v-if="smsCodeSent" class="-mt-2 mb-4 text-xs text-amber-600">
        演示环境验证码：{{ smsCodeSent }}
      </p>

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

      <div class="mt-12 flex justify-center">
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

    <template #footer>
      <p class="mt-8 text-center text-sm text-gray-700">
        想起密码了？
        <RouterLink to="/login" class="text-[#576b95] no-underline">返回登录</RouterLink>
      </p>
    </template>
  </AuthLayout>
</template>
