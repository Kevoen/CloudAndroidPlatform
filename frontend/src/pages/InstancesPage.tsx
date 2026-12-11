import React, { useState } from 'react'
import {
  Copy,
  FolderPlus,
  MonitorPlay,
  Package,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react'
import { api } from '../api/client'
import { CreatePhoneModal } from '../components/phone/CreatePhoneModal'
import { NativeDialog } from '../components/ui/NativeDialog'
import { useAppStore } from '../stores/appStore'

export const InstancesPage: React.FC = () => {
  const {
    phones,
    groups,
    apks,
    selectedPhoneIds,
    toggleSelectPhone,
    selectAllRunning,
    clearSelection,
    refreshPhones,
    refreshGroups,
    refreshApks,
    refreshHostInfo,
    setFocusedPhoneId,
    pushToast,
  } = useAppStore()

  const [createOpen, setCreateOpen] = useState(false)
  const [groupModalOpen, setGroupModalOpen] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupDesc, setNewGroupDesc] = useState('')
  const [selectedApkId, setSelectedApkId] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const runSingleAction = async (
    id: string,
    fn: () => Promise<any>,
    okMsg: string
  ) => {
    setBusyId(id)
    try {
      await fn()
      pushToast('success', okMsg)
      await Promise.all([refreshPhones(true), refreshHostInfo()])
    } catch (e: any) {
      pushToast('error', e.message)
    } finally {
      setBusyId(null)
    }
  }

  const handleBatch = async (action: 'start' | 'stop' | 'restart' | 'delete') => {
    if (selectedPhoneIds.length === 0) {
      pushToast('error', '请先勾选目标云手机')
      return
    }
    if (action === 'delete' && !window.confirm(`确定删除选中的 ${selectedPhoneIds.length} 台云手机及其 /data 数据吗？`)) {
      return
    }
    try {
      await api.batchAction(selectedPhoneIds, action)
      pushToast('success', `已对 ${selectedPhoneIds.length} 台实例执行 ${action}`)
      if (action === 'delete') clearSelection()
      await Promise.all([refreshPhones(true), refreshHostInfo()])
    } catch (e: any) {
      pushToast('error', e.message)
    }
  }

  const handleClone = async (id: string, name: string) => {
    const newName = window.prompt(`克隆 ${name} 为新实例名称：`, `${name}-clone`)
    if (!newName?.trim()) return
    await runSingleAction(id, () => api.cloneInstance(id, newName.trim(), false), `已克隆为 ${newName}`)
  }

  const handleBatchApkInstall = async () => {
    if (!selectedApkId || selectedPhoneIds.length === 0) {
      pushToast('error', '请先选择 APK 并勾选至少一台运行中的云手机')
      return
    }
    try {
      const res = await api.batchInstallApk(selectedApkId, selectedPhoneIds)
      const okCnt = res.results.filter((r) => r.ok).length
      pushToast('success', `APK「${res.apk}」批量安装完成：成功 ${okCnt}/${res.results.length}`)
    } catch (e: any) {
      pushToast('error', e.message)
    }
  }

  const handleUploadApk = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const uploaded = await api.uploadApk(file)
      await refreshApks()
      setSelectedApkId(uploaded.id)
      pushToast('success', `已上传 ${uploaded.original_name}`)
    } catch (err: any) {
      pushToast('error', err.message)
    } finally {
      e.target.value = ''
    }
  }

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newGroupName.trim()) return
    try {
      await api.createGroup({ name: newGroupName.trim(), description: newGroupDesc.trim(), color: '#38bdf8' })
      setNewGroupName('')
      setNewGroupDesc('')
      setGroupModalOpen(false)
      await refreshGroups()
      pushToast('success', '设备分组创建成功')
    } catch (err: any) {
      pushToast('error', err.message)
    }
  }

  const groupMap = Object.fromEntries(groups.map((g) => [g.id, g.name]))

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-[#11192b] border border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            创建 / 批量新建云手机
          </button>
          <button
            type="button"
            onClick={() => setGroupModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            新建分组
          </button>

          {selectedPhoneIds.length > 0 && (
            <div className="flex items-center gap-1.5 pl-2 border-l border-slate-800 text-xs">
              <span className="text-slate-400">已选 {selectedPhoneIds.length} 台：</span>
              <button
                type="button"
                onClick={() => handleBatch('start')}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 cursor-pointer"
              >
                批量启动
              </button>
              <button
                type="button"
                onClick={() => handleBatch('stop')}
                className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 cursor-pointer"
              >
                批量停止
              </button>
              <button
                type="button"
                onClick={() => handleBatch('delete')}
                className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 cursor-pointer"
              >
                批量删除
              </button>
            </div>
          )}
        </div>

        {/* Batch APK Distribution */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Package className="w-4 h-4 text-sky-400" aria-hidden="true" />
          <select
            value={selectedApkId}
            onChange={(e) => setSelectedApkId(e.target.value)}
            aria-label="选择要批量安装的 APK"
            className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 max-w-[180px]"
          >
            <option value="">APK 应用库 ({apks.length})</option>
            {apks.map((a) => (
              <option key={a.id} value={a.id}>
                {a.original_name}
              </option>
            ))}
          </select>
          <label className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer">
            上传 APK
            <input type="file" accept=".apk" className="hidden" onChange={handleUploadApk} />
          </label>
          <button
            type="button"
            onClick={handleBatchApkInstall}
            className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold cursor-pointer"
          >
            批量安装到所选
          </button>
        </div>
      </div>

      {/* Responsive Semantic Data Table */}
      <div className="rounded-2xl bg-[#11192b] border border-slate-800 overflow-hidden">
        <div tabIndex={0} role="region" aria-label="云手机实例列表" className="table-wrapper max-h-[68vh]">
          <table className="text-left text-xs">
            <thead className="bg-[#0c1322] text-slate-400 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 border-b border-slate-800 w-10">
                  <input
                    type="checkbox"
                    aria-label="全选在线实例"
                    checked={selectedPhoneIds.length > 0 && selectedPhoneIds.length >= phones.filter((p) => p.status === 'running').length}
                    onChange={(e) => (e.target.checked ? selectAllRunning() : clearSelection())}
                  />
                </th>
                <th className="py-3 px-4 border-b border-slate-800">云手机实例</th>
                <th className="py-3 px-4 border-b border-slate-800">状态</th>
                <th className="py-3 px-4 border-b border-slate-800">镜像 & Root</th>
                <th className="py-3 px-4 border-b border-slate-800">规格 / 资源</th>
                <th className="py-3 px-4 border-b border-slate-800">内网 ADB / 分组</th>
                <th className="py-3 px-4 border-b border-slate-800 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {phones.map((p) => {
                const running = p.status === 'running'
                const busy = busyId === p.id
                return (
                  <tr key={p.id} className="hover:bg-slate-800/35 transition-colors">
                    <td className="py-3 px-4">
                      <input
                        type="checkbox"
                        aria-label={`选择 ${p.name}`}
                        checked={selectedPhoneIds.includes(p.id)}
                        onChange={() => toggleSelectPhone(p.id)}
                      />
                    </td>
                    <th className="py-3 px-4 font-normal text-left">
                      <div className="font-semibold text-slate-100">{p.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {p.device_brand} {p.device_model} · {p.device_serial}
                      </div>
                    </th>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                          running
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${running ? 'bg-emerald-400' : 'bg-slate-500'}`} />
                        {running ? '运行中' : '已停止'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 font-mono text-[10px]">
                          {p.image_variant.toUpperCase()}
                        </span>
                        <span className="inline-flex items-center gap-1 text-emerald-300 text-[11px]">
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          {p.magisk_status || 'Magisk'}
                        </span>
                      </div>
                      {p.gsf_id && (
                        <div className="text-[10px] font-mono text-slate-400 mt-0.5 truncate max-w-[180px]">
                          GSF: {p.gsf_id}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px]">
                      <div className="text-slate-200">
                        {p.width}×{p.height} · {p.fps}fps
                      </div>
                      <div className="text-slate-400">
                        {running && p.stats
                          ? `CPU ${p.stats.cpu_percent.toFixed(0)}% · ${p.stats.mem_usage_mb.toFixed(0)}/${p.mem_limit_mb}MB`
                          : `配额 ${p.cpu_cores}C / ${p.mem_limit_mb}MB`}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-mono text-[11px] text-slate-300">
                        {p.adb_host || '-'}:{p.adb_port}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {p.group_id ? groupMap[p.group_id] || '未分组' : '未分组'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={busy || !running}
                          onClick={() => setFocusedPhoneId(p.id)}
                          title="打开单机精控与 Root 工具"
                          className="p-1.5 rounded-lg bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 disabled:opacity-40 cursor-pointer"
                        >
                          <MonitorPlay className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        {running ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => runSingleAction(p.id, () => api.stopInstance(p.id), `已停止 ${p.name}`)}
                            title="停止"
                            className="p-1.5 rounded-lg bg-slate-800 text-amber-300 hover:bg-slate-700 cursor-pointer"
                          >
                            <Square className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => runSingleAction(p.id, () => api.startInstance(p.id), `已启动 ${p.name}`)}
                            title="启动"
                            className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runSingleAction(p.id, () => api.restartInstance(p.id), `已重启 ${p.name}`)}
                          title="重启"
                          className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleClone(p.id, p.name)}
                          title="克隆数据卷为新实例"
                          className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (window.confirm(`确定彻底删除云手机 ${p.name}？`)) {
                              runSingleAction(p.id, () => api.deleteInstance(p.id), `已删除 ${p.name}`)
                            }
                          }}
                          title="删除"
                          className="p-1.5 rounded-lg bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <CreatePhoneModal open={createOpen} onClose={() => setCreateOpen(false)} />

      <NativeDialog
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        title="新建设备分组"
        widthClass="w-[min(92vw,420px)]"
      >
        <form onSubmit={handleCreateGroup} className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-300 mb-1">分组名称</label>
            <input
              type="text"
              required
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="如：社媒运营组"
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-300 mb-1">备注说明</label>
            <input
              type="text"
              value={newGroupDesc}
              onChange={(e) => setNewGroupDesc(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setGroupModalOpen(false)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-semibold cursor-pointer"
            >
              创建
            </button>
          </div>
        </form>
      </NativeDialog>
    </div>
  )
}
