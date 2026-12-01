import { computed, ref } from 'vue'
import { acceptHMRUpdate, defineStore } from 'pinia'
import {
  changePassword as changePasswordRequest,
  deleteAccount as deleteAccountRequest,
  fetchMe,
  loginAccount,
  logoutSession,
  registerAccount,
  updateAccount,
  uploadAvatar as uploadAvatarRequest,
} from '@/api/auth'
import type { AuthUser } from '@/api/auth'
import { ApiRequestError } from '@/api/http'
import { clearAccount, readProfile, rememberKnownUser } from '@/utils/userCache'
import type { UserProfile } from '@/types'

// 类型从 store 再导出，兼容原有引用方式
export type { UserProfile } from '@/types'

const emptyProfile = (): UserProfile => ({ nickname: '', signature: '', avatar: '' })

export const useUserStore = defineStore('user', () => {
  // 当前登录账号，空串表示未登录
  const account = ref('')
  // 服务端返回的当前用户（资料以服务端为基线）
  const serverUser = ref<AuthUser | null>(null)
  const profile = ref<UserProfile>(emptyProfile())
  const isLoggedIn = computed(() => account.value !== '')

  // 应用会话：昵称/签名以服务端为准；头像优先用服务端地址，兼容旧的本地头像
  const applySession = (user: AuthUser | null) => {
    if (!user) {
      serverUser.value = null
      profile.value = emptyProfile()
      account.value = ''
      clearAccount()
      return
    }

    const local = readProfile(user.account)
    profile.value = {
      nickname: user.nickname,
      signature: user.signature,
      avatar: user.avatarUrl ?? local.avatar,
    }
    serverUser.value = user
    account.value = user.account
    rememberKnownUser(user.account, user.nickname)
  }

  // 启动时恢复会话：访问令牌过期会自动用刷新令牌续期。
  // 只有 401 才判定为未登录；弱网/服务端异常时保留重试机会，避免移动端被误判为掉线。
  let readyPromise: Promise<void> | null = null
  const ensureReady = (): Promise<void> => {
    if (!readyPromise) {
      readyPromise = (async () => {
        try {
          const { user } = await fetchMe()
          applySession(user)
        } catch (error) {
          if (error instanceof ApiRequestError && error.status === 401) {
            applySession(null)
            return
          }
          readyPromise = null
        }
      })()
    }
    return readyPromise
  }

  // 登录：先由服务端校验图形验证码，再校验密码与锁定状态，成功后写入 httpOnly Cookie
  const login = async (
    value: string,
    password: string,
    captcha: { captchaId: string; captchaInput: string },
  ) => {
    const { user } = await loginAccount(value, password, captcha)
    applySession(user)
  }

  // 注册：服务端校验短信验证码后创建账号并直接建立会话
  const register = async (payload: {
    account: string
    nickname: string
    password: string
    code: string
  }) => {
    const { user } = await registerAccount(payload)
    applySession(user)
  }

  // 退出登录：服务端吊销刷新令牌；网络异常也不影响本地登出
  const logout = async () => {
    try {
      await logoutSession()
    } catch {
      // 忽略网络错误，继续清理本地状态
    } finally {
      applySession(null)
    }
  }

  // 保存资料：昵称/签名写服务端（跨设备生效），失败时抛出接口错误
  const saveProfile = async (patch: { nickname?: string; signature?: string }) => {
    const { user } = await updateAccount(patch)
    applySession(user)
  }

  // 上传头像：压缩后的 Blob 直接传服务端，成功后用返回地址刷新展示
  const uploadAvatar = async (blob: Blob) => {
    const { user } = await uploadAvatarRequest(blob)
    applySession(user)
  }

  // 注销账户：服务端删除成功后立即清空本地登录态
  const deleteAccount = async (password: string, confirm: string) => {
    await deleteAccountRequest(password, confirm)
    applySession(null)
  }

  // 修改密码：服务端校验当前密码后更新；其他已登录设备会被退出，当前会话保留
  const changePassword = async (currentPassword: string, newPassword: string) => {
    await changePasswordRequest(currentPassword, newPassword)
  }

  return {
    account,
    serverUser,
    isLoggedIn,
    profile,
    ensureReady,
    login,
    register,
    logout,
    saveProfile,
    uploadAvatar,
    deleteAccount,
    changePassword,
  }
})

// 热更新时复用现有 store 实例，避免改动 store 后登录态丢失
if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useUserStore, import.meta.hot))
}
