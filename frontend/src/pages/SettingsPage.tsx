import React, { useEffect, useState } from 'react'
import { CheckCircle2, Cpu, HardDrive, KeyRound, Server, Trash2, UserPlus, XCircle } from 'lucide-react'
import { api } from '../api/client'
import { useAppStore } from '../stores/appStore'
import type { User } from '../types'

export const SettingsPage: React.FC = () => {
  const { user, hostInfo, refreshHostInfo, pushToast } = useAppStore()
  const [users, setUsers] = useState<User[]>([])
  const [oldPass, setOldPass] = useState('')
  const [newPass, setNewPass] = useState('')
  const [newUsername, setNewUsername] = useState('')
  const [newUserPass, setNewUserPass] = useState('')
  const [newUserRole, setNewUserRole] = useState<'operator' | 'admin'>('operator')

  useEffect(() => {
    refreshHostInfo()
    if (user?.role === 'admin') {
      api.listUsers().then(setUsers).catch(() => {})
    }
  }, [user?.role])

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await api.changePassword(oldPass, newPass)
      setOldPass('')
      setNewPass('')
      pushToast('success', '密码已更新')
    } catch (err: any) {
      pushToast('error', err.message)
    }
  }

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await api.createUser(newUsername.trim(), newUserPass, newUserRole)
      setNewUsername('')
      setNewUserPass('')
      setUsers(await api.listUsers())
      pushToast('success', '子账号创建成功')
    } catch (err: any) {
      pushToast('error', err.message)
    }
  }

  const handleDeleteUser = async (id: string) => {
    if (!window.confirm('确定删除该账号？')) return
    try {
      await api.deleteUser(id)
      setUsers(await api.listUsers())
      pushToast('info', '账号已删除')
    } catch (err: any) {
      pushToast('error', err.message)
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
      {/* Host Telemetry & Redroid Readiness */}
      <div className="rounded-2xl bg-[#11192b] border border-slate-800 p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Server className="w-4 h-4 text-sky-400" aria-hidden="true" />
          宿主机硬件与 Redroid 环境体检
        </div>

        {hostInfo && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-slate-400">当前驱动模式</div>
                <div className="text-sm font-mono font-semibold text-emerald-300 mt-1 uppercase">
                  {hostInfo.driver}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5 truncate">{hostInfo.os}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                <div className="text-slate-400">CPU 架构与核心</div>
                <div className="text-sm font-mono font-semibold text-slate-100 mt-1">
                  {hostInfo.arch} · {hostInfo.cpu_cores} 核
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">当前负载 {hostInfo.cpu_percent.toFixed(1)}%</div>
              </div>
            </div>

            <div className="space-y-2.5">
              <div>
                <div className="flex justify-between text-slate-300 mb-1">
                  <span className="inline-flex items-center gap-1">
                    <Cpu className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                    内存占用
                  </span>
                  <span className="font-mono">
                    {hostInfo.mem_used_gb} / {hostInfo.mem_total_gb} GB ({hostInfo.mem_percent}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-sky-500 rounded-full"
                    style={{ width: `${Math.min(100, hostInfo.mem_percent)}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-slate-300 mb-1">
                  <span className="inline-flex items-center gap-1">
                    <HardDrive className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    磁盘占用
                  </span>
                  <span className="font-mono">
                    {hostInfo.disk_used_gb} / {hostInfo.disk_total_gb} GB ({hostInfo.disk_percent}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full"
                    style={{ width: `${Math.min(100, hostInfo.disk_percent)}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800">
              {[
                { label: 'binderfs / binder_linux', ok: hostInfo.binderfs_ready },
                { label: 'Docker Engine', ok: hostInfo.docker_ready },
                { label: 'scrcpy-server.jar', ok: hostInfo.scrcpy_server_ready },
                { label: '硬件 GPU (/dev/dri)', ok: hostInfo.gpu_dri_available },
                { label: 'KVM (/dev/kvm, AVD用)', ok: hostInfo.kvm_available },
              ].map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900 border border-slate-800"
                >
                  <span className="text-slate-300">{item.label}</span>
                  {item.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-label="已就绪" />
                  ) : (
                    <XCircle className="w-4 h-4 text-slate-500" aria-label="未检测到" />
                  )}
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-800 space-y-1.5">
              <div className="font-semibold text-slate-300">本地 Redroid 镜像模板</div>
              {Object.entries(hostInfo.images || {}).map(([variant, meta]) => (
                <div
                  key={variant}
                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 font-mono text-[11px]"
                >
                  <span className="truncate text-slate-200">{meta.image}</span>
                  <span className={meta.available ? 'text-emerald-400 shrink-0 ml-2' : 'text-amber-400 shrink-0 ml-2'}>
                    {meta.available ? '已就绪' : '未构建'}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Security & Accounts */}
      <div className="space-y-4">
        <div className="rounded-2xl bg-[#11192b] border border-slate-800 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <KeyRound className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            修改当前账号密码（{user?.username}）
          </div>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <input
              type="password"
              required
              autoComplete="current-password"
              value={oldPass}
              onChange={(e) => setOldPass(e.target.value)}
              placeholder="当前密码"
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
            />
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="新密码（至少 6 位）"
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer"
            >
              更新密码
            </button>
          </form>
        </div>

        {user?.role === 'admin' && (
          <div className="rounded-2xl bg-[#11192b] border border-slate-800 p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <UserPlus className="w-4 h-4 text-sky-400" aria-hidden="true" />
              平台账号管理
            </div>

            <form onSubmit={handleAddUser} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                required
                minLength={3}
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="用户名"
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
              />
              <input
                type="password"
                required
                minLength={6}
                value={newUserPass}
                onChange={(e) => setNewUserPass(e.target.value)}
                placeholder="密码"
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
              />
              <select
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value as any)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
              >
                <option value="operator">操作员</option>
                <option value="admin">管理员</option>
              </select>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold cursor-pointer"
              >
                新增账号
              </button>
            </form>

            <div className="space-y-1.5 pt-2">
              {users.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900 border border-slate-800"
                >
                  <div>
                    <span className="font-medium text-slate-100">{u.username}</span>
                    <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-sky-300 uppercase">
                      {u.role}
                    </span>
                  </div>
                  {u.id !== user.id && (
                    <button
                      type="button"
                      onClick={() => handleDeleteUser(u.id)}
                      className="p-1 text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                      aria-label={`删除用户 ${u.username}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
