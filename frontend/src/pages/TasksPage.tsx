import React, { useEffect, useState } from 'react'
import { CalendarClock, Eye, History, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { api } from '../api/client'
import { NativeDialog } from '../components/ui/NativeDialog'
import { useAppStore } from '../stores/appStore'
import type { ScheduleJob, TaskRun } from '../types'

const CRON_PRESETS = [
  { label: '每天 09:00', expr: '0 9 * * *' },
  { label: '每 30 分钟', expr: '*/30 * * * *' },
  { label: '每小时整点', expr: '0 * * * *' },
  { label: '工作日 08:30', expr: '30 8 * * 1-5' },
]

export const TasksPage: React.FC = () => {
  const { phones, groups, scripts, setActiveRunId, pushToast } = useAppStore()
  const [subTab, setSubTab] = useState<'runs' | 'schedules'>('runs')
  const [runs, setRuns] = useState<TaskRun[]>([])
  const [schedules, setSchedules] = useState<ScheduleJob[]>([])
  const [loading, setLoading] = useState(false)

  // Create schedule dialog
  const [schedOpen, setSchedOpen] = useState(false)
  const [schedName, setSchedName] = useState('每日定时巡检')
  const [schedScriptId, setSchedScriptId] = useState('')
  const [schedCron, setSchedCron] = useState('0 9 * * *')
  const [schedGroupId, setSchedGroupId] = useState('')
  const [schedPhoneIds, setSchedPhoneIds] = useState<string[]>([])

  const loadData = async () => {
    setLoading(true)
    try {
      const [r, s] = await Promise.all([api.listTasks(50), api.listSchedules()])
      setRuns(r)
      setSchedules(s)
    } catch (e: any) {
      pushToast('error', e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!schedScriptId) {
      pushToast('error', '请选择要定时运行的脚本')
      return
    }
    if (!schedGroupId && schedPhoneIds.length === 0) {
      pushToast('error', '请至少选择一个分组或一台云手机')
      return
    }
    try {
      await api.createSchedule({
        name: schedName.trim(),
        script_id: schedScriptId,
        cron_expr: schedCron.trim(),
        target_group_id: schedGroupId || null,
        target_phone_ids: schedPhoneIds,
        enabled: true,
      })
      setSchedOpen(false)
      await loadData()
      pushToast('success', '定时任务已创建')
    } catch (err: any) {
      pushToast('error', err.message)
    }
  }

  const toggleSchedule = async (job: ScheduleJob) => {
    try {
      await api.updateSchedule(job.id, { enabled: !job.enabled })
      await loadData()
      pushToast('info', job.enabled ? '定时任务已暂停' : '定时任务已启用')
    } catch (err: any) {
      pushToast('error', err.message)
    }
  }

  const deleteSchedule = async (id: string) => {
    if (!window.confirm('确定删除该定时任务？')) return
    try {
      await api.deleteSchedule(id)
      await loadData()
      pushToast('info', '定时任务已删除')
    } catch (err: any) {
      pushToast('error', err.message)
    }
  }

  const statusBadge = (st: string) => {
    const map: Record<string, string> = {
      completed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      running: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      partial: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      failed: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      cancelled: 'bg-slate-800 text-slate-400 border-slate-700',
    }
    return map[st] || 'bg-slate-800 text-slate-300 border-slate-700'
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#11192b] border border-slate-800">
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('runs')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              subTab === 'runs'
                ? 'bg-sky-500 text-slate-950'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            执行历史 ({runs.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('schedules')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              subTab === 'schedules'
                ? 'bg-sky-500 text-slate-950'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
            Cron 定时任务 ({schedules.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            aria-label="刷新任务列表"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
          {subTab === 'schedules' && (
            <button
              type="button"
              onClick={() => {
                if (!schedScriptId && scripts[0]) setSchedScriptId(scripts[0].id)
                setSchedOpen(true)
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              新建定时调度
            </button>
          )}
        </div>
      </div>

      {subTab === 'runs' ? (
        <div className="rounded-2xl bg-[#11192b] border border-slate-800 overflow-hidden">
          <div tabIndex={0} role="region" aria-label="任务执行历史表" className="table-wrapper max-h-[70vh]">
            <table className="text-left text-xs">
              <thead className="bg-[#0c1322] text-slate-400 text-[11px] uppercase">
                <tr>
                  <th className="py-3 px-4 border-b border-slate-800">脚本名称</th>
                  <th className="py-3 px-4 border-b border-slate-800">类型 / 触发</th>
                  <th className="py-3 px-4 border-b border-slate-800">状态</th>
                  <th className="py-3 px-4 border-b border-slate-800">成功 / 总设备</th>
                  <th className="py-3 px-4 border-b border-slate-800">开始时间</th>
                  <th className="py-3 px-4 border-b border-slate-800 text-right">日志与截图</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {runs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-slate-500">
                      暂无执行记录，请前往「脚本工作台」运行脚本
                    </td>
                  </tr>
                ) : (
                  runs.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-800/35">
                      <th className="py-3 px-4 font-semibold text-slate-100 text-left">{r.script_name}</th>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-300">
                        {r.script_mode.toUpperCase()} · {r.trigger_type}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`px-2 py-0.5 rounded-full border text-[11px] ${statusBadge(r.status)}`}>
                          {r.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono">
                        <span className="text-emerald-400">{r.succeeded_devices}</span> / {r.total_devices}
                        {r.failed_devices > 0 && (
                          <span className="text-rose-400 ml-1">({r.failed_devices} 失败)</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                        {new Date(r.started_at).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setActiveRunId(r.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          查看详情
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#11192b] border border-slate-800 overflow-hidden">
          <div tabIndex={0} role="region" aria-label="定时调度列表" className="table-wrapper max-h-[70vh]">
            <table className="text-left text-xs">
              <thead className="bg-[#0c1322] text-slate-400 text-[11px] uppercase">
                <tr>
                  <th className="py-3 px-4 border-b border-slate-800">任务名称</th>
                  <th className="py-3 px-4 border-b border-slate-800">关联脚本</th>
                  <th className="py-3 px-4 border-b border-slate-800">Cron (UTC)</th>
                  <th className="py-3 px-4 border-b border-slate-800">下次运行</th>
                  <th className="py-3 px-4 border-b border-slate-800">状态</th>
                  <th className="py-3 px-4 border-b border-slate-800 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {schedules.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-slate-500">
                      暂无定时任务，点击右上角创建 Cron 定时执行计划
                    </td>
                  </tr>
                ) : (
                  schedules.map((j) => (
                    <tr key={j.id} className="hover:bg-slate-800/35">
                      <th className="py-3 px-4 font-semibold text-slate-100 text-left">{j.name}</th>
                      <td className="py-3 px-4 text-slate-300">{j.script_name}</td>
                      <td className="py-3 px-4 font-mono text-sky-300">{j.cron_expr}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                        {j.next_run_at ? new Date(j.next_run_at).toLocaleString() : '-'}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => toggleSchedule(j)}
                          className={`px-2.5 py-0.5 rounded-full text-[11px] border cursor-pointer ${
                            j.enabled
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : 'bg-slate-800 text-slate-400 border-slate-700'
                          }`}
                        >
                          {j.enabled ? '已启用' : '已暂停'}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => deleteSchedule(j.id)}
                          className="p-1.5 rounded-lg bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                          aria-label={`删除定时任务 ${j.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <NativeDialog
        open={schedOpen}
        onClose={() => setSchedOpen(false)}
        title="新建 Cron 定时调度任务"
        widthClass="w-[min(92vw,520px)]"
      >
        <form onSubmit={handleCreateSchedule} className="space-y-3.5 text-xs">
          <div>
            <label className="block text-slate-300 mb-1">任务名称</label>
            <input
              type="text"
              required
              value={schedName}
              onChange={(e) => setSchedName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-300 mb-1">关联脚本 / 可视化流程</label>
            <select
              value={schedScriptId}
              onChange={(e) => setSchedScriptId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
            >
              {scripts.map((s) => (
                <option key={s.id} value={s.id}>
                  [{s.mode.toUpperCase()}] {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-300 mb-1">Cron 表达式（5 位，UTC 时区）</label>
            <input
              type="text"
              required
              value={schedCron}
              onChange={(e) => setSchedCron(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 font-mono text-sky-300"
            />
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {CRON_PRESETS.map((p) => (
                <button
                  key={p.expr}
                  type="button"
                  onClick={() => setSchedCron(p.expr)}
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-slate-300 mb-1">按分组执行（可选）</label>
            <select
              value={schedGroupId}
              onChange={(e) => setSchedGroupId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
            >
              <option value="">指定单台设备</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.phone_count} 台)
                </option>
              ))}
            </select>
          </div>
          {!schedGroupId && (
            <div>
              <label className="block text-slate-300 mb-1">指定目标云手机</label>
              <div className="flex flex-wrap gap-1.5">
                {phones.map((p) => {
                  const active = schedPhoneIds.includes(p.id)
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setSchedPhoneIds((prev) =>
                          prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                        active
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                    >
                      {p.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setSchedOpen(false)}
              className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
            >
              创建定时任务
            </button>
          </div>
        </form>
      </NativeDialog>
    </div>
  )
}
