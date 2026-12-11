import React, { useEffect, useState } from 'react'
import { CheckCircle2, Image as ImageIcon, Loader2, StopCircle, XCircle } from 'lucide-react'
import { api, buildWsUrl } from '../../api/client'
import type { TaskRun } from '../../types'
import { NativeDialog } from '../ui/NativeDialog'

interface RunLogModalProps {
  runId: string | null
  onClose: () => void
}

export const RunLogModal: React.FC<RunLogModalProps> = ({ runId, onClose }) => {
  const [taskRun, setTaskRun] = useState<TaskRun | null>(null)
  const [selectedPhoneId, setSelectedPhoneId] = useState<string | null>(null)
  const [liveLogs, setLiveLogs] = useState<Record<string, string[]>>({})
  const [liveSteps, setLiveSteps] = useState<Record<string, string>>({})
  const [liveShots, setLiveShots] = useState<Record<string, string[]>>({})

  useEffect(() => {
    if (!runId) {
      setTaskRun(null)
      return
    }
    let closed = false
    setLiveLogs({})
    setLiveSteps({})
    setLiveShots({})

    const loadSnapshot = async () => {
      try {
        const data = await api.getTask(runId)
        if (closed) return
        setTaskRun(data)
        if (!selectedPhoneId && data.device_runs.length > 0) {
          setSelectedPhoneId(data.device_runs[0].phone_id)
        }
      } catch {
        // ignore
      }
    }
    loadSnapshot()

    const ws = new WebSocket(buildWsUrl(`/ws/runs/${runId}`))
    ws.onmessage = (e) => {
      try {
        const ev = JSON.parse(e.data)
        if (ev.type === 'log') {
          setLiveLogs((prev) => ({
            ...prev,
            [ev.phone_id]: [...(prev[ev.phone_id] || []), ev.line],
          }))
        } else if (ev.type === 'step') {
          setLiveSteps((prev) => ({ ...prev, [ev.phone_id]: ev.step }))
        } else if (ev.type === 'screenshot') {
          setLiveShots((prev) => ({
            ...prev,
            [ev.phone_id]: [...(prev[ev.phone_id] || []), ev.url],
          }))
        } else if (ev.type === 'device_status' || ev.type === 'run_finished') {
          loadSnapshot()
        }
      } catch {
        // ignore
      }
    }

    const timer = setInterval(loadSnapshot, 2500)
    return () => {
      closed = true
      clearInterval(timer)
      ws.close()
    }
  }, [runId])

  if (!runId) return null

  const activeDevice =
    taskRun?.device_runs.find((d) => d.phone_id === selectedPhoneId) || taskRun?.device_runs[0] || null
  const activeLogText = activeDevice
    ? activeDevice.logs || (liveLogs[activeDevice.phone_id] || []).join('\n')
    : ''
  const activeScreenshots = activeDevice
    ? Array.from(new Set([...(activeDevice.screenshots || []), ...(liveShots[activeDevice.phone_id] || [])]))
    : []

  return (
    <NativeDialog
      open={Boolean(runId)}
      onClose={onClose}
      title={`任务实时监控 · ${taskRun?.script_name || runId}`}
      subtitle={`状态: ${taskRun?.status || 'loading'} | 成功 ${taskRun?.succeeded_devices ?? 0} / 总计 ${taskRun?.total_devices ?? 0}`}
      widthClass="w-[min(94vw,980px)]"
    >
      <div className="space-y-4">
        {taskRun?.status === 'running' && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => api.cancelTask(runId)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/30 hover:bg-rose-500/30 text-xs font-medium cursor-pointer"
            >
              <StopCircle className="w-3.5 h-3.5" aria-hidden="true" />
              中止任务
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-4 min-h-[420px]">
          {/* Device list */}
          <div className="space-y-1.5 rounded-xl bg-[#0d1424] border border-slate-800 p-2.5 overflow-y-auto">
            {taskRun?.device_runs.map((dr) => (
              <button
                key={dr.id}
                type="button"
                onClick={() => setSelectedPhoneId(dr.phone_id)}
                className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                  activeDevice?.phone_id === dr.phone_id
                    ? 'bg-sky-500/15 border-sky-400/60'
                    : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-medium">
                  <span className="text-slate-100 truncate">{dr.phone_name}</span>
                  {dr.status === 'succeeded' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                  {dr.status === 'failed' && <XCircle className="w-4 h-4 text-rose-400 shrink-0" />}
                  {dr.status === 'running' && <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />}
                </div>
                <div className="text-[11px] text-slate-400 mt-1 truncate">
                  {liveSteps[dr.phone_id] || dr.current_step || dr.status}
                </div>
              </button>
            ))}
          </div>

          {/* Log + Screenshot viewer */}
          <div className="flex flex-col gap-3 rounded-xl bg-[#0d1424] border border-slate-800 p-3.5">
            <div className="text-xs font-semibold text-slate-300">
              实时执行日志 {activeDevice ? `— ${activeDevice.phone_name}` : ''}
            </div>
            <pre className="flex-1 min-h-[260px] max-h-[340px] p-3 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs text-slate-200 whitespace-pre-wrap overflow-auto">
              {activeLogText || '等待设备输出日志...'}
            </pre>

            {activeScreenshots.length > 0 && (
              <div className="space-y-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                  <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  脚本归档截图 ({activeScreenshots.length})
                </div>
                <div className="flex gap-2.5 overflow-x-auto pb-1">
                  {activeScreenshots.map((url) => (
                    <a key={url} href={url} target="_blank" rel="noreferrer" className="shrink-0">
                      <img
                        src={url}
                        alt="执行截图"
                        className="h-36 rounded-lg border border-slate-700 hover:border-sky-400 transition-colors"
                      />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </NativeDialog>
  )
}
