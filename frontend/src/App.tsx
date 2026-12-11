import React, { useEffect } from 'react'
import {
  Activity,
  CalendarClock,
  Code2,
  Cpu,
  LayoutGrid,
  LogOut,
  Server,
  Settings,
  Smartphone,
} from 'lucide-react'
import { api, getStoredToken } from './api/client'
import { SingleControlModal } from './components/phone/SingleControlModal'
import { RunLogModal } from './components/script/RunLogModal'
import { InstancesPage } from './pages/InstancesPage'
import { LoginPage } from './pages/LoginPage'
import { ScriptsPage } from './pages/ScriptsPage'
import { SettingsPage } from './pages/SettingsPage'
import { TasksPage } from './pages/TasksPage'
import { WallPage } from './pages/WallPage'
import { useAppStore } from './stores/appStore'
import type { NavTab } from './types'

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<any> }[] = [
  { id: 'wall', label: '多屏墙 & 群控', icon: LayoutGrid },
  { id: 'instances', label: '云手机实例', icon: Smartphone },
  { id: 'scripts', label: '脚本工作台', icon: Code2 },
  { id: 'tasks', label: '任务与定时', icon: CalendarClock },
  { id: 'settings', label: '宿主机与安全', icon: Settings },
]

export function App() {
  const {
    user,
    authReady,
    activeTab,
    phones,
    hostInfo,
    focusedPhoneId,
    activeRunId,
    toasts,
    setUser,
    setAuthReady,
    logout,
    setActiveTab,
    setFocusedPhoneId,
    setActiveRunId,
    refreshAll,
    refreshHostInfo,
    refreshPhones,
  } = useAppStore()

  useEffect(() => {
    const onExpired = () => logout()
    window.addEventListener('auth:expired', onExpired)

    const bootstrap = async () => {
      if (getStoredToken()) {
        try {
          const me = await api.me()
          setUser(me)
          await refreshAll()
        } catch {
          logout()
        }
      }
      setAuthReady(true)
    }
    bootstrap()
    return () => window.removeEventListener('auth:expired', onExpired)
  }, [])

  // Periodic background host + instance stats refresh
  useEffect(() => {
    if (!user) return
    const timer = setInterval(() => {
      refreshHostInfo().catch(() => {})
      refreshPhones(true).catch(() => {})
    }, 10000)
    return () => clearInterval(timer)
  }, [user])

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#090e1a] text-slate-400 text-sm">
        正在初始化控制台...
      </div>
    )
  }

  if (!user) {
    return <LoginPage />
  }

  const focusedPhone = phones.find((p) => p.id === focusedPhoneId) || null
  const runningCount = phones.filter((p) => p.status === 'running').length

  return (
    <div className="min-h-screen flex bg-[#090e1a] text-slate-100">
      {/* Left Navigation Sidebar */}
      <aside className="w-56 shrink-0 hidden md:flex flex-col bg-[#0c1322] border-r border-slate-800/90">
        <div className="h-16 px-4 flex items-center gap-2.5 border-b border-slate-800/90">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-sky-500 flex items-center justify-center text-slate-950">
            <Smartphone className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-50 truncate">CloudAndroid</div>
            <div className="text-[10px] font-mono text-emerald-400 truncate">
              {hostInfo?.driver === 'redroid' ? 'REDROID PROD' : 'MOCK DEV MODE'}
            </div>
          </div>
        </div>

        <nav aria-label="主导航" className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            )
          })}
        </nav>

        <div className="p-3 border-t border-slate-800/90 space-y-2 text-[11px]">
          <div className="px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1">
            <div className="flex justify-between text-slate-400">
              <span>在线云手机</span>
              <span className="font-mono text-emerald-400">
                {runningCount} / {phones.length}
              </span>
            </div>
            {hostInfo && (
              <div className="flex justify-between text-slate-400">
                <span>宿主机内存</span>
                <span className="font-mono text-sky-300">{hostInfo.mem_percent}%</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            退出 ({user.username})
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Telemetry Header */}
        <header className="h-14 px-4 md:px-6 flex items-center justify-between gap-4 border-b border-slate-800/90 bg-[#0c1322]/90 backdrop-blur sticky top-0 z-20">
          <div className="flex items-center gap-2 overflow-x-auto">
            {/* Mobile tab switcher */}
            <div className="flex md:hidden gap-1">
              {NAV_ITEMS.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`px-2.5 py-1 rounded-lg text-xs whitespace-nowrap ${
                    activeTab === id ? 'bg-sky-500 text-slate-950 font-semibold' : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <h2 className="hidden md:block text-sm font-semibold text-slate-100">
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
            </h2>
          </div>

          <div className="flex items-center gap-3 text-[11px] font-mono text-slate-300 shrink-0">
            {hostInfo && (
              <>
                <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800">
                  <Server className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                  {hostInfo.arch}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800">
                  <Cpu className="w-3 h-3 text-sky-400" aria-hidden="true" />
                  CPU {hostInfo.cpu_percent.toFixed(0)}%
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800">
                  <Activity className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                  RAM {hostInfo.mem_used_gb}/{hostInfo.mem_total_gb}G
                </span>
              </>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 md:p-5 overflow-x-hidden">
          {activeTab === 'wall' && <WallPage />}
          {activeTab === 'instances' && <InstancesPage />}
          {activeTab === 'scripts' && <ScriptsPage />}
          {activeTab === 'tasks' && <TasksPage />}
          {activeTab === 'settings' && <SettingsPage />}
        </main>
      </div>

      {/* Global Modals */}
      <SingleControlModal phone={focusedPhone} onClose={() => setFocusedPhoneId(null)} />
      <RunLogModal runId={activeRunId} onClose={() => setActiveRunId(null)} />

      {/* Toast Stack */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto px-4 py-2.5 rounded-xl border text-xs font-medium shadow-xl backdrop-blur ${
              t.type === 'success'
                ? 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
                : t.type === 'error'
                  ? 'bg-rose-950/95 border-rose-500/40 text-rose-200'
                  : 'bg-slate-900/95 border-slate-700 text-slate-200'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </div>
  )
}

export default App
