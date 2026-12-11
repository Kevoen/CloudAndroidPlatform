import React, { useEffect, useState } from 'react'
import { Code2, Play, Plus, Save, Terminal, Trash2, Workflow } from 'lucide-react'
import { api } from '../api/client'
import { CodeEditorPane } from '../components/script/CodeEditorPane'
import { FlowBuilderPane } from '../components/script/FlowBuilderPane'
import { useAppStore } from '../stores/appStore'
import type { ScriptItem } from '../types'

const DEFAULT_NEW_PYTHON = `"""新建 Python 自动化脚本"""
ctx.log("开始在云手机上执行自动化...")
ctx.keyevent("HOME")
ctx.sleep(0.5)
ctx.screenshot("home_check")
ctx.log("执行完成")
`

const DEFAULT_NEW_FLOW = {
  nodes: [
    { id: 'start', type: 'start', position: { x: 80, y: 150 }, data: { label: '开始', nodeType: 'start' } },
    { id: 'n1', type: 'action', position: { x: 280, y: 150 }, data: { label: '回到桌面', nodeType: 'keyevent', key: 'HOME' } },
    { id: 'n2', type: 'action', position: { x: 500, y: 150 }, data: { label: '截图留证', nodeType: 'screenshot', label_name: 'check' } },
  ],
  edges: [
    { id: 'e1', source: 'start', target: 'n1', animated: true },
    { id: 'e2', source: 'n1', target: 'n2', animated: true },
  ],
}

export const ScriptsPage: React.FC = () => {
  const { phones, scripts, refreshScripts, setActiveRunId, pushToast } = useAppStore()
  const [filterMode, setFilterMode] = useState<'all' | 'python' | 'shell' | 'visual'>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  // Draft editing state
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [mode, setMode] = useState<'python' | 'shell' | 'visual'>('python')
  const [code, setCode] = useState('')
  const [flowJson, setFlowJson] = useState<{ nodes?: any[]; edges?: any[] }>(DEFAULT_NEW_FLOW)
  const [paramsText, setParamsText] = useState('{}')
  const [saving, setSaving] = useState(false)

  // Target selection for running
  const [targetPhoneIds, setTargetPhoneIds] = useState<string[]>([])
  const [concurrency, setConcurrency] = useState(3)
  const [staggerMs, setStaggerMs] = useState(250)

  const runningPhones = phones.filter((p) => p.status === 'running')

  useEffect(() => {
    if (!selectedId && scripts.length > 0) {
      loadIntoDraft(scripts[0])
    }
  }, [scripts])

  useEffect(() => {
    if (targetPhoneIds.length === 0 && runningPhones.length > 0) {
      setTargetPhoneIds(runningPhones.slice(0, 2).map((p) => p.id))
    }
  }, [phones])

  const loadIntoDraft = (s: ScriptItem) => {
    setSelectedId(s.id)
    setName(s.name)
    setDescription(s.description)
    setMode(s.mode)
    setCode(s.code || '')
    setFlowJson(s.flow_json && Object.keys(s.flow_json).length ? s.flow_json : DEFAULT_NEW_FLOW)
    setParamsText(JSON.stringify(s.default_params || {}, null, 2))
  }

  const handleNewScript = async (newMode: 'python' | 'shell' | 'visual') => {
    const label = newMode === 'visual' ? '新建可视化流程' : newMode === 'python' ? '新建 Python 脚本' : '新建 Shell 脚本'
    try {
      const created = await api.createScript({
        name: `${label} ${scripts.length + 1}`,
        description: '自定义云手机自动化任务',
        mode: newMode,
        code: newMode === 'python' ? DEFAULT_NEW_PYTHON : newMode === 'shell' ? 'su -c "id && magisk -v"' : '',
        flow_json: newMode === 'visual' ? DEFAULT_NEW_FLOW : {},
        default_params: {},
      })
      await refreshScripts()
      loadIntoDraft(created)
      pushToast('success', `已创建「${created.name}」`)
    } catch (e: any) {
      pushToast('error', e.message)
    }
  }

  const handleSave = async (): Promise<string | null> => {
    let parsedParams = {}
    try {
      parsedParams = JSON.parse(paramsText || '{}')
    } catch {
      pushToast('error', '运行参数 JSON 格式不正确')
      return null
    }
    setSaving(true)
    try {
      if (selectedId) {
        const updated = await api.updateScript(selectedId, {
          name: name.trim() || '未命名脚本',
          description,
          mode,
          code,
          flow_json: flowJson,
          default_params: parsedParams,
        })
        await refreshScripts()
        pushToast('success', '脚本已保存')
        return updated.id
      } else {
        const created = await api.createScript({
          name: name.trim() || '未命名脚本',
          description,
          mode,
          code,
          flow_json: flowJson,
          default_params: parsedParams,
        })
        await refreshScripts()
        setSelectedId(created.id)
        pushToast('success', '脚本已创建并保存')
        return created.id
      }
    } catch (e: any) {
      pushToast('error', e.message)
      return null
    } finally {
      setSaving(false)
    }
  }

  const handleRun = async () => {
    if (targetPhoneIds.length === 0) {
      pushToast('error', '请至少勾选一台目标云手机')
      return
    }
    let parsedParams = {}
    try {
      parsedParams = JSON.parse(paramsText || '{}')
    } catch {
      pushToast('error', '运行参数 JSON 格式不正确')
      return
    }
    const savedId = await handleSave()
    try {
      const res = savedId
        ? await api.runScript(savedId, {
            phone_ids: targetPhoneIds,
            params: parsedParams,
            concurrency,
            stagger_ms: staggerMs,
          })
        : await api.runAdhoc({
            name: name || '调试脚本',
            mode,
            code,
            flow_json: flowJson,
            phone_ids: targetPhoneIds,
            params: parsedParams,
            concurrency,
            stagger_ms: staggerMs,
          })
      setActiveRunId(res.run_id)
      pushToast('success', `已启动批量任务，目标 ${targetPhoneIds.length} 台云手机`)
    } catch (e: any) {
      pushToast('error', e.message)
    }
  }

  const handleDelete = async (id: string) => {
    if (!window.confirm('确定删除该脚本？')) return
    try {
      await api.deleteScript(id)
      await refreshScripts()
      if (selectedId === id) setSelectedId(null)
      pushToast('info', '脚本已删除')
    } catch (e: any) {
      pushToast('error', e.message)
    }
  }

  const visibleScripts =
    filterMode === 'all' ? scripts : scripts.filter((s) => s.mode === filterMode)

  const toggleTarget = (pid: string) => {
    setTargetPhoneIds((prev) => (prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid]))
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4 min-h-[calc(100vh-120px)]">
      {/* Left Script Library */}
      <div className="flex flex-col rounded-2xl bg-[#11192b] border border-slate-800 overflow-hidden">
        <div className="p-3 border-b border-slate-800 space-y-2.5">
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => handleNewScript('python')}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-sky-500/20 text-sky-300 border border-sky-500/30 hover:bg-sky-500/30 text-[11px] font-medium cursor-pointer"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              Python
            </button>
            <button
              type="button"
              onClick={() => handleNewScript('visual')}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/30 text-[11px] font-medium cursor-pointer"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              流程图
            </button>
            <button
              type="button"
              onClick={() => handleNewScript('shell')}
              className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/30 hover:bg-amber-500/30 text-[11px] font-medium cursor-pointer"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              Shell
            </button>
          </div>

          <div className="flex gap-1 text-[11px]">
            {[
              { id: 'all', label: '全部' },
              { id: 'python', label: 'Python' },
              { id: 'visual', label: '可视化' },
              { id: 'shell', label: 'Shell' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilterMode(t.id as any)}
                className={`flex-1 py-1 rounded-md cursor-pointer ${
                  filterMode === t.id
                    ? 'bg-slate-700 text-slate-100 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 p-2 space-y-1.5 overflow-y-auto">
          {visibleScripts.map((s) => (
            <div
              key={s.id}
              onClick={() => loadIntoDraft(s)}
              className={`group p-2.5 rounded-xl border transition-colors cursor-pointer ${
                selectedId === s.id
                  ? 'bg-sky-500/15 border-sky-400/60'
                  : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  {s.mode === 'visual' ? (
                    <Workflow className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  ) : s.mode === 'python' ? (
                    <Code2 className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <Terminal className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                  )}
                  <span className="text-xs font-medium text-slate-100 truncate">{s.name}</span>
                </div>
                {!s.is_builtin && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      handleDelete(s.id)
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                    aria-label={`删除脚本 ${s.name}`}
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">{s.description}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Right Main Editor / Flow Studio */}
      <div className="flex flex-col gap-3">
        {/* Script Meta & Run Header */}
        <div className="p-3.5 rounded-2xl bg-[#11192b] border border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="脚本 / 流程名称"
                className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-sm font-semibold text-slate-100 w-64"
              />
              <span className="px-2 py-1 rounded-lg bg-slate-800 text-[11px] font-mono text-sky-300 uppercase">
                {mode === 'visual' ? '可视化流程编排' : `${mode} 代码模式`}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                {saving ? '保存中...' : '保存'}
              </button>
              <button
                type="button"
                onClick={handleRun}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                保存并下发执行 ({targetPhoneIds.length} 台)
              </button>
            </div>
          </div>

          {/* Target Phones Selector Strip */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80 text-xs">
            <span className="text-slate-400 shrink-0">目标云手机：</span>
            <button
              type="button"
              onClick={() => setTargetPhoneIds(runningPhones.map((p) => p.id))}
              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 text-[11px] cursor-pointer"
            >
              全选在线 ({runningPhones.length})
            </button>
            {phones.map((p) => {
              const checked = targetPhoneIds.includes(p.id)
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => toggleTarget(p.id)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] transition-colors cursor-pointer ${
                    checked
                      ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  {p.name}
                  {p.status !== 'running' ? ' (离线)' : ''}
                </button>
              )
            })}
            <div className="ml-auto flex items-center gap-2 text-[11px] text-slate-400">
              <label className="inline-flex items-center gap-1">
                并发
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={concurrency}
                  onChange={(e) => setConcurrency(Number(e.target.value))}
                  className="w-12 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 text-center"
                />
              </label>
              <label className="inline-flex items-center gap-1">
                错峰(ms)
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={staggerMs}
                  onChange={(e) => setStaggerMs(Number(e.target.value))}
                  className="w-16 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 text-center"
                />
              </label>
            </div>
          </div>
        </div>

        {/* Workspace: Code Editor OR Visual Flow Builder */}
        <div className="flex-1 min-h-[480px]">
          {mode === 'visual' ? (
            <FlowBuilderPane flowJson={flowJson} onChange={setFlowJson} />
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-[1fr_240px] gap-3 h-full">
              <CodeEditorPane mode={mode} code={code} onChange={setCode} />
              <div className="rounded-xl bg-[#11192b] border border-slate-800 p-3 flex flex-col gap-2 text-xs">
                <span className="font-semibold text-slate-200">运行参数 (JSON)</span>
                <p className="text-[11px] text-slate-400">
                  在 Python 中通过 <code className="text-sky-300">ctx.params</code> 读取。
                </p>
                <textarea
                  value={paramsText}
                  onChange={(e) => setParamsText(e.target.value)}
                  rows={8}
                  className="w-full flex-1 p-2.5 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[11px] text-emerald-200"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
