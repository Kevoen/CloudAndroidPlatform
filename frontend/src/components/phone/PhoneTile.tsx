import React, { useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  Crown,
  Home,
  Maximize2,
  Play,
  Square,
  SquareStack,
  Video,
} from 'lucide-react'
import type { CloudPhone } from '../../types'
import { PhoneStreamCanvas, type ControlEvent } from './PhoneStreamCanvas'

interface PhoneTileProps {
  phone: CloudPhone
  frameDataUrl?: string
  selected: boolean
  isMaster: boolean
  isSlaveInGroup: boolean
  groupControlActive: boolean
  onToggleSelect: () => void
  onSetMaster: () => void
  onOpenSingle: () => void
  onStartStop: () => void
  onDirectControl: (ev: ControlEvent) => void
}

export const PhoneTile: React.FC<PhoneTileProps> = ({
  phone,
  frameDataUrl,
  selected,
  isMaster,
  isSlaveInGroup,
  groupControlActive,
  onToggleSelect,
  onSetMaster,
  onOpenSingle,
  onStartStop,
  onDirectControl,
}) => {
  const [hdMode, setHdMode] = useState(false)
  const draggingRef = useRef(false)
  const isRunning = phone.status === 'running'

  const getNorm = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      nx: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      ny: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    }
  }

  const borderClass = isMaster && groupControlActive
    ? 'border-sky-400 ring-2 ring-sky-400/30 shadow-lg shadow-sky-950/40'
    : isSlaveInGroup && groupControlActive
      ? 'border-emerald-400/80 ring-1 ring-emerald-400/25'
      : selected
        ? 'border-sky-500/70'
        : 'border-slate-800 hover:border-slate-700'

  return (
    <div
      className={`flex flex-col rounded-xl bg-[#131c2e] border transition-all overflow-hidden ${borderClass}`}
    >
      {/* Top bar */}
      <div className="flex items-center justify-between gap-1.5 px-2.5 py-2 bg-[#0e1627] border-b border-slate-800/90">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onToggleSelect}
            aria-label={`选择云手机 ${phone.name}`}
            aria-pressed={selected}
            className={`w-4 h-4 rounded flex items-center justify-center border transition-colors shrink-0 cursor-pointer ${
              selected
                ? 'bg-sky-500 border-sky-400 text-slate-950'
                : 'border-slate-600 hover:border-slate-400 bg-slate-900'
            }`}
          >
            {selected && <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />}
          </button>

          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isRunning ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]' : 'bg-slate-600'
            }`}
            title={isRunning ? '运行中' : '已关机'}
          />

          <span className="text-xs font-semibold text-slate-100 truncate" title={phone.name}>
            {phone.name}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {groupControlActive && isMaster && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-500/20 text-sky-300 border border-sky-400/40">
              <Crown className="w-2.5 h-2.5" aria-hidden="true" />
              主控
            </span>
          )}
          {groupControlActive && isSlaveInGroup && !isMaster && (
            <button
              type="button"
              onClick={onSetMaster}
              title="设为主控机"
              className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 cursor-pointer"
            >
              跟随
            </button>
          )}
          {isRunning && (
            <button
              type="button"
              onClick={() => setHdMode((v) => !v)}
              title={hdMode ? '切回省 CPU 缩略流' : '切换单格高清流'}
              className={`p-1 rounded transition-colors cursor-pointer ${
                hdMode
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
              }`}
              aria-label="切换高清流"
            >
              <Video className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSingle}
            title="打开单机精控与 Root 工具"
            aria-label={`打开 ${phone.name} 单机精控`}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Screen viewport */}
      <div className="relative bg-slate-950 flex items-center justify-center">
        {isRunning && hdMode ? (
          <PhoneStreamCanvas
            phone={phone}
            interactive={true}
            onControlEvent={onDirectControl}
            className="w-full"
          />
        ) : (
          <div
            onPointerDown={(e) => {
              if (!isRunning || e.button !== 0) return
              draggingRef.current = true
              const { nx, ny } = getNorm(e)
              onDirectControl({ type: 'touch', action: 'down', nx, ny, pointer_id: 1 })
            }}
            onPointerUp={(e) => {
              if (!isRunning || !draggingRef.current) return
              draggingRef.current = false
              const { nx, ny } = getNorm(e)
              onDirectControl({ type: 'touch', action: 'up', nx, ny, pointer_id: 1 })
            }}
            className={`relative w-full select-none overflow-hidden flex items-center justify-center ${
              isRunning ? 'cursor-pointer' : 'cursor-default'
            }`}
            style={{ aspectRatio: `${phone.width} / ${phone.height}` }}
          >
            {isRunning && frameDataUrl ? (
              <img
                src={frameDataUrl}
                alt={`${phone.name} 屏幕预览`}
                draggable={false}
                className="w-full h-full object-contain pointer-events-none"
              />
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 text-slate-500 p-4 text-center">
                <span className="text-xs font-medium">
                  {isRunning ? '正在拉取画面...' : '实例已停止'}
                </span>
                {!isRunning && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onStartStop()
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs hover:bg-emerald-500/30 cursor-pointer"
                  >
                    <Play className="w-3 h-3" aria-hidden="true" />
                    启动
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer telemetry & soft nav keys */}
      <div className="flex items-center justify-between gap-1 px-2 py-1.5 bg-[#0e1627] border-t border-slate-800/90 text-[11px] text-slate-400">
        <div className="flex items-center gap-1.5 font-mono truncate">
          <span className={phone.image_variant === 'full' ? 'text-emerald-400' : 'text-amber-300'}>
            {phone.image_variant === 'full' ? 'G+R' : phone.image_variant.toUpperCase()}
          </span>
          {isRunning && phone.stats ? (
            <>
              <span>{phone.stats.cpu_percent.toFixed(0)}%</span>
              <span>{(phone.stats.mem_usage_mb / 1024).toFixed(1)}G</span>
            </>
          ) : (
            <span>离线</span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          {isRunning && (
            <>
              <button
                type="button"
                onClick={() => onDirectControl({ type: 'key', key: 'BACK' })}
                title="返回"
                aria-label="返回"
                className="p-1 rounded hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
              >
                <ArrowLeft className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onDirectControl({ type: 'key', key: 'HOME' })}
                title="主页"
                aria-label="主页"
                className="p-1 rounded hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
              >
                <Home className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onDirectControl({ type: 'key', key: 'APP_SWITCH' })}
                title="最近任务"
                aria-label="最近任务"
                className="p-1 rounded hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
              >
                <SquareStack className="w-3 h-3" aria-hidden="true" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onStartStop}
            title={isRunning ? '停止云手机' : '启动云手机'}
            aria-label={isRunning ? '停止云手机' : '启动云手机'}
            className={`p-1 rounded cursor-pointer ${
              isRunning
                ? 'hover:bg-red-500/20 hover:text-red-300'
                : 'hover:bg-emerald-500/20 hover:text-emerald-300'
            }`}
          >
            {isRunning ? (
              <Square className="w-3 h-3" aria-hidden="true" />
            ) : (
              <Play className="w-3 h-3" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
