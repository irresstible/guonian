<script setup lang="ts">
// reactive：把普通对象变成响应式对象（深层），这里用来存整个表单的数据
// ref：包装单个值，返回带 .value 的响应式引用；这里用来存表单实例和 loading 状态
import { reactive, ref } from 'vue'

// ElMessage：Element Plus 的轻提示组件，用于弹出「注册成功」这类消息
// 从 element-plus 具名导入即可，不需要在模板里写标签
import { ElMessage } from 'element-plus'
// useRouter：注册成功后跳到登录页
import { useRouter } from 'vue-router'

// FormInstance：el-form 组件实例的类型，只有它才有 validate()、resetFields() 等方法
// FormRules：表单校验规则的类型，字段名写错时 TS 会直接报错
// import type 表示「只导入类型」，编译后整行会被擦除，不会产生任何运行时代码
import type { FormInstance, FormRules } from 'element-plus'

// 导入图片资源：Vite 会把它处理成最终 URL（生产环境带哈希文件名）
// 这里拿到的是一个字符串，所以模板里要绑在 style 的 backgroundImage 上，
// 而不是当作组件使用
import registerBg from '@/assets/img/register.jpg'
// 图形验证码组件：内部用 Canvas 绘制，通过 v-model:code 把当前答案传给父组件
import ImageCaptcha from '@/components/ImageCaptcha.vue'
// 认证页统一布局：背景图 + 半透明卡片
import AuthLayout from '@/components/AuthLayout.vue'
// 注册接口：服务端创建账号并直接建立会话
import { useUserStore } from '@/stores/user'
import { ApiRequestError } from '@/api/http'

// 表单数据的类型：字段与模板里 el-form-item 的 prop 一一对应
// 有了它，form 少写字段、字段类型不对时 TS 会立即报错
interface RegisterForm {
  account: string
  nickname: string
  password: string
  confirmPassword: string
  captcha: string
  agree: boolean
}

// el-form 的组件实例：调用 validate() 校验、resetFields() 重置都靠它
// 模板中的 ref="formRef" 与这里同名绑定
const formRef = ref<FormInstance>()
// 注册成功后跳转首页（服务端注册接口会直接建立登录态）
const router = useRouter()
const user = useUserStore()
// 提交中状态：用于按钮 loading，防止用户连点重复提交
const submitting = ref(false)
// 验证码组件实例：校验失败或注册成功后调用 refresh() 换一张
const captchaRef = ref<InstanceType<typeof ImageCaptcha>>()
// 当前验证码答案：由子组件 update:code 事件写入，用于和用户输入比对
const captchaCode = ref('')

// 表单数据源：必须用 reactive 包裹，v-model 才能双向同步
// 初始值要写全，否则字段是 undefined，会出现“非受控”警告或校验异常
const form = reactive<RegisterForm>({
  account: '',
  nickname: '',
  password: '',
  confirmPassword: '',
  captcha: '',
  agree: false,
})

// 校验规则：key 必须与 el-form-item 的 prop 完全一致，否则规则不生效
// trigger 决定触发时机：blur = 失去焦点时，change = 值变化时
// 同一字段可配多条规则，会从上到下依次执行，任一条失败即停止
const rules: FormRules<RegisterForm> = {
  // 必填 + 手机号格式：1 开头、第二位 3-9、共 11 位
  account: [
    { required: true, message: '请输入手机号', trigger: 'blur' },
    { pattern: /^1[3-9]\d{9}$/, message: '手机号格式不正确', trigger: 'blur' },
  ],
  // 必填 + 长度 2-12
  nickname: [
    { required: true, message: '请输入昵称', trigger: 'blur' },
    { min: 2, max: 12, message: '昵称长度为 2-12 个字符', trigger: 'blur' },
  ],
  // 必填 + 长度 6-20
  password: [
    { required: true, message: '请输入密码', trigger: 'blur' },
    { min: 6, max: 20, message: '密码长度为 6-20 位', trigger: 'blur' },
  ],
  confirmPassword: [
    { required: true, message: '请再次输入密码', trigger: 'blur' },
    {
      // 自定义校验：把当前输入和 form.password 比对
      // 不通过就 callback(Error)，通过则 callback() 不带参数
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
  // 验证码：必填 + 与画布上的答案比对（忽略大小写，避免用户被大小写坑）
  captcha: [
    { required: true, message: '请输入验证码', trigger: 'blur' },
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
  agree: [
    {
      // 勾选框没有内置 required 意义，用自定义校验判断布尔值
      validator: (_rule, value, callback) => {
        if (!value) {
          callback(new Error('请先阅读并同意用户协议'))
          return
        }
        callback()
      },
      trigger: 'change',
    },
  ],
}

// 提交处理：校验 → 置 loading → 调接口
const handleSubmit = async () => {
  // 组件未挂载完成时实例为空，直接返回
  if (!formRef.value) return

  // validate() 校验失败会 reject，catch 成 false 可避免控制台报未捕获的 Promise 错误
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) {
    // 校验不通过时换一张验证码并清空输入，防止答案被反复试
    captchaRef.value?.refresh()
    form.captcha = ''
    return
  }

  submitting.value = true
  try {
    await user.register({
      account: form.account,
      nickname: form.nickname.trim(),
      password: form.password,
    })
    ElMessage.success('注册成功，已自动登录')
    router.push('/')
  } catch (error) {
    // 失败时换一张验证码，避免答案被反复尝试
    captchaRef.value?.refresh()
    form.captcha = ''
    if (error instanceof ApiRequestError && error.code === 'ACCOUNT_EXISTS') {
      ElMessage.warning('该手机号已注册，请直接登录')
      return
    }
    ElMessage.error(error instanceof ApiRequestError ? error.message : '注册失败，请稍后重试')
  } finally {
    // 无论成功失败都关闭 loading
    submitting.value = false
  }
}
</script>

<template>
  <AuthLayout :background="registerBg">
    <template #title>
      <h1 class="text-center text-2xl font-medium text-gray-900">注册账号</h1>
    </template>
    <template #subtitle>
      <p class="mt-2 text-center text-sm text-gray-700">加入一起过新年，写下你的新年祝福</p>
    </template>

    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-position="left"
      label-width="80px"
      hide-required-asterisk
      class="mt-8"
      @submit.prevent="handleSubmit"
    >
      <!-- prop 必须与 rules 的 key 一致，校验提示才会显示在该项下方 -->
      <el-form-item label="手机号" prop="account" class="mb-4!">
        <el-input
          v-model="form.account"
          placeholder="请填写手机号码"
          maxlength="11"
          class="[&_.el-input__wrapper]:bg-transparent [&_.el-input__wrapper]:px-0 [&_.el-input__wrapper]:shadow-none"
        />
      </el-form-item>

      <el-form-item label="昵称" prop="nickname" class="mb-4!">
        <el-input
          v-model="form.nickname"
          placeholder="请填写昵称"
          maxlength="12"
          class="[&_.el-input__wrapper]:bg-transparent [&_.el-input__wrapper]:px-0 [&_.el-input__wrapper]:shadow-none"
        />
      </el-form-item>

      <!-- show-password：提供小眼睛按钮切换明文/密文 -->
      <el-form-item label="密码" prop="password" class="mb-4!">
        <el-input
          v-model="form.password"
          type="password"
          placeholder="请填写密码"
          show-password
          class="[&_.el-input__wrapper]:bg-transparent [&_.el-input__wrapper]:px-0 [&_.el-input__wrapper]:shadow-none"
        />
      </el-form-item>

      <el-form-item label="确认密码" prop="confirmPassword" class="mb-4!">
        <el-input
          v-model="form.confirmPassword"
          type="password"
          placeholder="请再次填写密码"
          show-password
          class="[&_.el-input__wrapper]:bg-transparent [&_.el-input__wrapper]:px-0 [&_.el-input__wrapper]:shadow-none"
        />
      </el-form-item>

      <!-- 验证码：左侧输入框 + 右侧 Canvas 图片，点击图片可换一张 -->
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

      <!-- 勾选框单独一行：label-width=0 取消左侧标签占位，整体居中 -->
      <el-form-item prop="agree" label-width="0" class="mt-4">
        <div class="flex w-full justify-center">
          <el-checkbox v-model="form.agree" class="text-xs">
            我已阅读并同意
            <a href="#" class="text-[#576b95] no-underline">《用户协议》</a>
            和
            <a href="#" class="text-[#576b95] no-underline">《隐私政策》</a>
          </el-checkbox>
        </div>
      </el-form-item>

      <!-- 居中圆角按钮，与登录页一致 -->
      <div class="mt-4 flex justify-center">
        <el-button
          type="primary"
          size="large"
          round
          class="w-2/3"
          :disabled="!form.agree"
          :loading="submitting"
          @click="handleSubmit"
        >
          同意并注册
        </el-button>
      </div>
    </el-form>

    <!-- 切到登录页：RouterLink 由 vue-router 全局注册，/login 需在路由表里存在 -->
    <template #footer>
      <p class="mt-8 text-center text-sm text-gray-700">
        已有账号？
        <RouterLink to="/login" class="text-[#576b95] no-underline"> 立即登录 </RouterLink>
      </p>
    </template>
  </AuthLayout>
</template>
