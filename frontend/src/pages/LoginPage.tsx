import React, { useState } from 'react'
import { Lock, ShieldCheck, Smartphone, User } from 'lucide-react'
import { api, setStoredToken } from '../api/client'
import { useAppStore } from '../stores/appStore'

export const LoginPage: React.FC = () => {
  const { setUser, refreshAll, pushToast } = useAppStore()
  const [username, setUsername] = useState('admin')
  const [password, setPassword] = useState('admin123')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await api.login(username.trim(), password)
      setStoredToken(res.access_token)
      setUser(res.user)
      await refreshAll()
      pushToast('success', `欢迎回来，${res.user.username}`)
    } catch (err: any) {
      setError(err.message || '登录失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#070b14]">
      <div className="w-full max-w-md rounded-2xl bg-[#11192b] border border-slate-800 p-7 shadow-2xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500 to-sky-500 flex items-center justify-center text-slate-950 shadow-lg">
            <Smartphone className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-50">CloudAndroid Platform</h1>
            <p className="text-xs text-slate-400">Redroid Android 12 · Magisk + Play · 多屏群控与脚本平台</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-user" className="block text-xs font-medium text-slate-300 mb-1.5">
              管理员账号
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" aria-hidden="true" />
              <input
                id="login-user"
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          <div>
            <label htmlFor="login-pass" className="block text-xs font-medium text-slate-300 mb-1.5">
              登录密码
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" aria-hidden="true" />
              <input
                id="login-pass"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          {error && (
            <div role="alert" className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition-colors disabled:opacity-50 cursor-pointer"
          >
            {loading ? '正在登录...' : '进入控制台'}
          </button>
        </form>

        <div className="flex items-center gap-2 pt-3 border-t border-slate-800 text-[11px] text-slate-400">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>本地默认测试账号：admin / admin123（生产部署由 deploy/.env 自动生成随机强密码）</span>
        </div>
      </div>
    </div>
  )
}
