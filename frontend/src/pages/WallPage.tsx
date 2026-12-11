import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  CheckSquare,
  Crown,
  Gauge,
  Home,
  Layers,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Sliders,
  Square,
  SquareStack,
  Terminal,
  Zap,
} from 'lucide-react'
import { api, buildWsUrl } from '../api/client'
import { CreatePhoneModal } from '../components/phone/CreatePhoneModal'
import { PhoneStreamCanvas, type ControlEvent } from '../components/phone/PhoneStreamCanvas'
import { PhoneTile } from '../components/phone/PhoneTile'
import { useAppStore } from '../stores/appStore'

export const WallPage: React.FC = () => {
  const {
    phones,
    groups,
    scripts,
    selectedPhoneIds,
    groupControlActive,
    masterPhoneId,
    jitterMs,
    jitterPx,
    wallFps,
    wallColumns,
    toggleSelectPhone,
    selectAllRunning,
    clearSelection,
    startGroupControl,
    stopGroupControl,
    setMasterPhoneId,
    setJitter,
    setWallFps,
    setWallColumns,
    setFocusedPhoneId,
    setActiveRunId,
    refreshPhones,
    pushToast,
  } = useAppStore()

  const [groupFilter, setGroupFilter] = useState<string>('')
  const [frames, setFrames] = useState<Record<string, string>>({})
  const [createOpen, setCreateOpen] = useState(false)
  const [broadcastText, setBroadcastText] = useState('')
  const [quickScriptId, setQuickScriptId] = useState('')
  const [lastAck, setLastAck] = useState('')
  const [masterStreamMode, setMasterStreamMode] = useState<'webcodecs' | 'jmuxer' | 'jpeg' | 'connecting'>('connecting')

  const wallWsRef = useRef<WebSocket | null>(null)
  const gcWsRef = useRef<WebSocket | null>(null)

  const filteredPhones = useMemo(
    () => (groupFilter ? phones.filter((p) => p.group_id === groupFilter) : phones),
    [phones, groupFilter]
  )
  const runningPhones = useMemo(() => phones.filter((p) => p.status === 'running'), [phones])
  const masterPhone = useMemo(
    () => phones.find((p) => p.id === masterPhoneId) || null,
    [phones, masterPhoneId]
  )
  const slavePhones = useMemo(
    () =>
      phones.filter(
        (p) => selectedPhoneIds.includes(p.id) && p.id !== masterPhoneId && p.status === 'running'
      ),
    [phones, selectedPhoneIds, masterPhoneId]
  )

  // Connect multiplexed /ws/wall thumbnail preview stream
  useEffect(() => {
    let closed = false
    const ws = new WebSocket(buildWsUrl('/ws/wall', { fps: wallFps }))
    wallWsRef.current = ws
    ws.onmessage = (e) => {
      if (closed) return
      try {
        const msg = JSON.parse(e.data)
        if (msg.type === 'frame' && msg.phone_id && msg.data) {
          setFrames((prev) => ({
            ...prev,
            [msg.phone_id]: `data:image/jpeg;base64,${msg.data}`,
          }))
        }
      } catch {
        // ignore
      }
    }
    return () => {
      closed = true
      ws.close()
      wallWsRef.current = null
    }
  }, [wallFps])

  // Persistent /ws/group-control WebSocket for instant single or multi-phone dispatch
  useEffect(() => {
    const ws = new WebSocket(buildWsUrl('/ws/group-control'))
    gcWsRef.current = ws
    ws.onopen = () => {
      const orderedIds = masterPhoneId
        ? [masterPhoneId, ...selectedPhoneIds.filter((id) => id !== masterPhoneId)]
        : selectedPhoneIds
      ws.send(JSON.stringify({ type: 'config', phone_ids: orderedIds, jitter_ms: jitterMs, jitter_px: jitterPx }))
    }
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data)
        if (msg.type === 'ack') {
          setLastAck(`已同步广播至 ${msg.dispatched} 台云手机`)
        }
      } catch {}
    }
    return () => {
      ws.close()
      gcWsRef.current = null
    }
  }, [])

  // Sync group control config when selection / master / jitter changes
  useEffect(() => {
    const ws = gcWsRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN) return
    const orderedIds = masterPhoneId
      ? [masterPhoneId, ...selectedPhoneIds.filter((id) => id !== masterPhoneId)]
      : selectedPhoneIds
    ws.send(
      JSON.stringify({
        type: 'config',
        phone_ids: orderedIds,
        jitter_ms: jitterMs,
        jitter_px: jitterPx,
      })
    )
  }, [selectedPhoneIds, masterPhoneId, jitterMs, jitterPx])

  const sendGroupEvent = (ev: ControlEvent, explicitPhoneIds?: string[]) => {
    const ws = gcWsRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN) return
    const orderedIds =
      explicitPhoneIds ||
      (masterPhoneId
        ? [masterPhoneId, ...selectedPhoneIds.filter((id) => id !== masterPhoneId)]
        : selectedPhoneIds)
    ws.send(JSON.stringify({ ...ev, phone_ids: orderedIds }))
  }

  const handleTogglePower = async (phoneId: string, status: string) => {
    try {
      if (status === 'running') {
        await api.stopInstance(phoneId)
        pushToast('info', '云手机已停止')
      } else {
        await api.startInstance(phoneId)
        pushToast('success', '云手机已启动')
      }
      await refreshPhones(true)
    } catch (e: any) {
      pushToast('error', e.message)
    }
  }

  const handleQuickBatchScript = async () => {
    const targetIds = selectedPhoneIds.length > 0 ? selectedPhoneIds : runningPhones.map((p) => p.id)
    if (!quickScriptId) {
      pushToast('error', '请先选择一个脚本或可视化流程')
      return
    }
    if (targetIds.length === 0) {
      pushToast('error', '没有可执行的运行中云手机')
      return
    }
    try {
      const res = await api.runScript(quickScriptId, {
        phone_ids: targetIds,
        concurrency: Math.min(4, targetIds.length),
        stagger_ms: 250,
      })
      setActiveRunId(res.run_id)
      pushToast('success', `已向 ${targetIds.length} 台云手机下发脚本`)
    } catch (e: any) {
      pushToast('error', e.message)
    }
  }

  const gridColsClass: Record<number, string> = {
    3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
    4: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4',
    5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5',
    6: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6',
  }

  return (
    <div className="space-y-4">
      {/* Control Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#11192b] border border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          {!groupControlActive ? (
            <button
              type="button"
              onClick={() => startGroupControl()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs shadow-lg shadow-sky-950/50 transition-colors cursor-pointer"
            >
              <Radio className="w-4 h-4" aria-hidden="true" />
              开启一键群控 ({selectedPhoneIds.length || runningPhones.length} 台)
            </button>
          ) : (
            <button
              type="button"
              onClick={stopGroupControl}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              退出群控模式
            </button>
          )}

          <button
            type="button"
            onClick={selectedPhoneIds.length === runningPhones.length && runningPhones.length > 0 ? clearSelection : selectAllRunning}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
          >
            <CheckSquare className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            {selectedPhoneIds.length === runningPhones.length && runningPhones.length > 0 ? '取消全选' : '全选在线'}
          </button>

          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            aria-label="按分组筛选"
            className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200"
          >
            <option value="">全部分组 ({phones.length})</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.phone_count})
              </option>
            ))}
          </select>

          {/* Quick script broadcast selector */}
          <div className="flex items-center gap-1.5 pl-2 border-l border-slate-800">
            <select
              value={quickScriptId}
              onChange={(e) => setQuickScriptId(e.target.value)}
              aria-label="选择快捷脚本"
              className="px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-slate-200 max-w-[180px]"
            >
              <option value="">快捷下发脚本...</option>
              {scripts.map((s) => (
                <option key={s.id} value={s.id}>
                  [{s.mode === 'visual' ? '流程' : s.mode.toUpperCase()}] {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleQuickBatchScript}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 hover:bg-emerald-500/30 text-xs font-medium cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              批量执行
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-300">
            <Gauge className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>墙帧率</span>
            <select
              value={wallFps}
              onChange={(e) => setWallFps(Number(e.target.value))}
              aria-label="多屏墙预览帧率"
              className="bg-transparent text-sky-300 font-mono focus:outline-none"
            >
              <option value={1} className="bg-slate-900">1 FPS</option>
              <option value={2} className="bg-slate-900">2 FPS</option>
              <option value={3} className="bg-slate-900">3 FPS</option>
              <option value={4} className="bg-slate-900">4 FPS</option>
            </select>
          </div>

          {!groupControlActive && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-300">
              <Layers className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <select
                value={wallColumns}
                onChange={(e) => setWallColumns(Number(e.target.value))}
                aria-label="每行列数"
                className="bg-transparent text-slate-200 font-mono focus:outline-none"
              >
                <option value={3} className="bg-slate-900">3 列</option>
                <option value={4} className="bg-slate-900">4 列</option>
                <option value={5} className="bg-slate-900">5 列</option>
                <option value={6} className="bg-slate-900">6 列</option>
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => refreshPhones(true)}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            title="刷新设备状态"
            aria-label="刷新设备状态"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            新建云手机
          </button>
        </div>
      </div>

      {/* Group Control Master + Follower Stage */}
      {groupControlActive && masterPhone ? (
        <div className="grid grid-cols-1 xl:grid-cols-[380px_1fr] gap-4 items-start">
          {/* Left: Docked Master Phone Controller */}
          <div className="rounded-2xl bg-[#11192b] border-2 border-sky-500/60 p-4 space-y-3 shadow-xl shadow-sky-950/30">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-400/40 text-[11px] font-semibold">
                  <Crown className="w-3 h-3" aria-hidden="true" />
                  主控机
                </span>
                <span className="text-sm font-semibold text-slate-100 truncate">{masterPhone.name}</span>
              </div>
              <span className="text-[11px] font-mono text-emerald-400 uppercase">{masterStreamMode}</span>
            </div>

            <div className="w-full max-w-[330px] mx-auto rounded-2xl overflow-hidden border border-slate-700 bg-slate-950">
              <PhoneStreamCanvas
                phone={masterPhone}
                interactive={true}
                onControlEvent={(ev) => sendGroupEvent(ev)}
                onModeChange={setMasterStreamMode}
                className="w-full"
              />
            </div>

            {/* Synchronized Hardware Keys */}
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { key: 'BACK', label: '同步返回', icon: ArrowLeft },
                { key: 'HOME', label: '同步主页', icon: Home },
                { key: 'APP_SWITCH', label: '同步任务', icon: SquareStack },
              ].map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => sendGroupEvent({ type: 'key', key })}
                  className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 font-medium cursor-pointer"
                >
                  <Icon className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>

            {/* Broadcast text input */}
            <form
              className="flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault()
                if (!broadcastText.trim()) return
                sendGroupEvent({ type: 'text', text: broadcastText })
                setBroadcastText('')
              }}
            >
              <input
                type="text"
                value={broadcastText}
                onChange={(e) => setBroadcastText(e.target.value)}
                placeholder="群控同步输入文本..."
                className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                广播
              </button>
            </form>

            {/* Anti-sync jitter tuning */}
            <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2 text-[11px]">
              <div className="flex items-center justify-between text-slate-300 font-medium">
                <span className="inline-flex items-center gap-1">
                  <Sliders className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  拟人防同步微抖动
                </span>
                <span className="font-mono text-sky-300">
                  +{jitterMs}ms / ±{jitterPx}px
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-slate-400">
                  <span>延迟抖动 (ms)</span>
                  <input
                    type="range"
                    min={0}
                    max={250}
                    step={10}
                    value={jitterMs}
                    onChange={(e) => setJitter(Number(e.target.value), jitterPx)}
                    className="w-full"
                  />
                </label>
                <label className="space-y-1 text-slate-400">
                  <span>坐标微偏 (px)</span>
                  <input
                    type="range"
                    min={0}
                    max={6}
                    step={1}
                    value={jitterPx}
                    onChange={(e) => setJitter(jitterMs, Number(e.target.value))}
                    className="w-full"
                  />
                </label>
              </div>
              {lastAck && (
                <div className="text-emerald-400 font-mono pt-1 border-t border-slate-800">
                  ● {lastAck}
                </div>
              )}
            </div>
          </div>

          {/* Right: Live Synchronized Follower Wall */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="text-xs text-slate-300">
                同步跟随设备：
                <span className="font-semibold text-emerald-400 ml-1">{slavePhones.length} 台</span>
                <span className="text-slate-500 ml-2">
                  （从机走 scrcpy 纯控制模式，零视频编码 CPU 负载；点击任意从机卡片顶部「跟随」可切换为主控）
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-4 gap-3">
              {filteredPhones
                .filter((p) => p.id !== masterPhone.id)
                .map((phone) => (
                  <PhoneTile
                    key={phone.id}
                    phone={phone}
                    frameDataUrl={frames[phone.id]}
                    selected={selectedPhoneIds.includes(phone.id)}
                    isMaster={false}
                    isSlaveInGroup={selectedPhoneIds.includes(phone.id)}
                    groupControlActive={true}
                    onToggleSelect={() => toggleSelectPhone(phone.id)}
                    onSetMaster={() => setMasterPhoneId(phone.id)}
                    onOpenSingle={() => setFocusedPhoneId(phone.id)}
                    onStartStop={() => handleTogglePower(phone.id, phone.status)}
                    onDirectControl={(ev) => sendGroupEvent(ev, [phone.id])}
                  />
                ))}
            </div>
          </div>
        </div>
      ) : (
        /* Normal Multi-Screen Wall Grid */
        <div>
          {filteredPhones.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 rounded-2xl bg-[#11192b] border border-dashed border-slate-700 text-slate-400 gap-3">
              <Terminal className="w-8 h-8 text-slate-500" aria-hidden="true" />
              <p className="text-sm">当前分组暂无云手机实例</p>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                立即创建云手机
              </button>
            </div>
          ) : (
            <div className={`grid gap-3.5 ${gridColsClass[wallColumns] || gridColsClass[5]}`}>
              {filteredPhones.map((phone) => (
                <PhoneTile
                  key={phone.id}
                  phone={phone}
                  frameDataUrl={frames[phone.id]}
                  selected={selectedPhoneIds.includes(phone.id)}
                  isMaster={phone.id === masterPhoneId}
                  isSlaveInGroup={false}
                  groupControlActive={false}
                  onToggleSelect={() => toggleSelectPhone(phone.id)}
                  onSetMaster={() => setMasterPhoneId(phone.id)}
                  onOpenSingle={() => setFocusedPhoneId(phone.id)}
                  onStartStop={() => handleTogglePower(phone.id, phone.status)}
                  onDirectControl={(ev) => sendGroupEvent(ev, [phone.id])}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <CreatePhoneModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  )
}
