import React, { useState } from 'react'
import { api } from '../../api/client'
import { useAppStore } from '../../stores/appStore'
import { NativeDialog } from '../ui/NativeDialog'

interface CreatePhoneModalProps {
  open: boolean
  onClose: () => void
}

const MODEL_PRESETS = [
  { model: 'Pixel 7', brand: 'google' },
  { model: 'Pixel 7 Pro', brand: 'google' },
  { model: 'Galaxy S22', brand: 'samsung' },
  { model: 'OnePlus 10', brand: 'OnePlus' },
  { model: '2211133C', brand: 'Xiaomi' },
]

export const CreatePhoneModal: React.FC<CreatePhoneModalProps> = ({ open, onClose }) => {
  const { groups, refreshPhones, refreshHostInfo, pushToast } = useAppStore()
  const [batchMode, setBatchMode] = useState(false)
  const [name, setName] = useState('Pixel-A12-06')
  const [prefix, setPrefix] = useState('CloudPhone')
  const [count, setCount] = useState(2)
  const [variant, setVariant] = useState<'full' | 'lite' | 'vanilla'>('full')
  const [width, setWidth] = useState(720)
  const [height, setHeight] = useState(1280)
  const [fps, setFps] = useState(20)
  const [memMb, setMemMb] = useState(2304)
  const [cpuCores, setCpuCores] = useState(2.0)
  const [modelIdx, setModelIdx] = useState(0)
  const [groupId, setGroupId] = useState('')
  const [proxyUrl, setProxyUrl] = useState('')
  const [autoStart, setAutoStart] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const applyVariantDefaults = (v: 'full' | 'lite' | 'vanilla') => {
    setVariant(v)
    if (v === 'full') {
      setWidth(720)
      setHeight(1280)
      setFps(20)
      setMemMb(2304)
    } else if (v === 'lite') {
      setWidth(540)
      setHeight(960)
      setFps(15)
      setMemMb(1536)
    } else {
      setWidth(720)
      setHeight(1280)
      setFps(20)
      setMemMb(1536)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    const preset = MODEL_PRESETS[modelIdx] || MODEL_PRESETS[0]
    try {
      if (batchMode) {
        const res = await api.batchCreateInstances({
          prefix: prefix.trim() || 'Phone',
          count,
          image_variant: variant,
          width,
          height,
          dpi: 320,
          fps,
          mem_limit_mb: memMb,
          cpu_cores: cpuCores,
          gpu_mode: 'guest',
          device_model: preset.model,
          device_brand: preset.brand,
          group_id: groupId || null,
          auto_start: autoStart,
        })
        pushToast('success', `成功批量创建 ${res.length} 台云手机`)
      } else {
        const res = await api.createInstance({
          name: name.trim(),
          image_variant: variant,
          width,
          height,
          dpi: 320,
          fps,
          mem_limit_mb: memMb,
          cpu_cores: cpuCores,
          gpu_mode: 'guest',
          device_model: preset.model,
          device_brand: preset.brand,
          proxy_url: proxyUrl.trim(),
          group_id: groupId || null,
          auto_start: autoStart,
        })
        pushToast('success', `云手机 ${res.name} 创建成功`)
      }
      await Promise.all([refreshPhones(true), refreshHostInfo()])
      onClose()
    } catch (err: any) {
      pushToast('error', err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      title="创建云手机实例"
      subtitle="默认参数已针对 x86_64 无 GPU 服务器（5–6 台并发）优化"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div className="flex gap-2 p-1 rounded-lg bg-slate-900 border border-slate-800">
          <button
            type="button"
            onClick={() => setBatchMode(false)}
            className={`flex-1 py-1.5 rounded-md font-medium cursor-pointer ${
              !batchMode ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            单台创建
          </button>
          <button
            type="button"
            onClick={() => setBatchMode(true)}
            className={`flex-1 py-1.5 rounded-md font-medium cursor-pointer ${
              batchMode ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            批量创建多台
          </button>
        </div>

        {/* Image template cards */}
        <div>
          <label className="block text-slate-300 font-medium mb-2">Android 12 镜像模板</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              {
                id: 'full',
                title: '全量版 (推荐)',
                desc: 'Play 商店 + Magisk + libndk ARM64 (~2.3GB)',
              },
              {
                id: 'lite',
                title: '轻量高密度版',
                desc: '无 GApps，保留 Magisk + libndk (~1.5GB)',
              },
              {
                id: 'vanilla',
                title: '官方纯净版',
                desc: 'Redroid 12.0.0_64only 基础镜像',
              },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => applyVariantDefaults(item.id as any)}
                className={`p-3 rounded-xl text-left border transition-colors cursor-pointer ${
                  variant === item.id
                    ? 'bg-emerald-500/15 border-emerald-400 text-slate-100'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="font-semibold text-slate-100">{item.title}</div>
                <div className="text-[11px] text-slate-400 mt-1 leading-relaxed">{item.desc}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {!batchMode ? (
            <div>
              <label className="block text-slate-300 mb-1">实例名称</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
              />
            </div>
          ) : (
            <>
              <div>
                <label className="block text-slate-300 mb-1">名称前缀</label>
                <input
                  type="text"
                  required
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1">创建数量 (1–12)</label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-slate-300 mb-1">所属设备分组</label>
            <select
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
            >
              <option value="">不分组</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-300 mb-1">模拟机型指纹</label>
            <select
              value={modelIdx}
              onChange={(e) => setModelIdx(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
            >
              {MODEL_PRESETS.map((m, i) => (
                <option key={m.model} value={i}>
                  {m.brand} {m.model}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-300 mb-1">分辨率 & 帧率</label>
            <div className="flex gap-1.5">
              <select
                value={`${width}x${height}`}
                onChange={(e) => {
                  const [w, h] = e.target.value.split('x').map(Number)
                  setWidth(w)
                  setHeight(h)
                }}
                className="flex-1 px-2 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
              >
                <option value="720x1280">720×1280 (推荐)</option>
                <option value="540x960">540×960 (省 CPU)</option>
                <option value="1080x1920">1080×1920 (高清)</option>
              </select>
              <input
                type="number"
                min={5}
                max={60}
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-16 px-2 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 text-center"
                title="FPS"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-300 mb-1">内存上限 (MB)</label>
            <input
              type="number"
              min={1024}
              max={8192}
              step={256}
              value={memMb}
              onChange={(e) => setMemMb(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
            />
          </div>

          <div>
            <label className="block text-slate-300 mb-1">CPU 核数上限</label>
            <input
              type="number"
              min={0.5}
              max={8}
              step={0.5}
              value={cpuCores}
              onChange={(e) => setCpuCores(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
            />
          </div>
        </div>

        {!batchMode && (
          <div>
            <label className="block text-slate-300 mb-1">独立 HTTP 代理（可选）</label>
            <input
              type="text"
              value={proxyUrl}
              onChange={(e) => setProxyUrl(e.target.value)}
              placeholder="如 192.168.1.20:7890"
              className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 font-mono text-slate-100"
            />
          </div>
        )}

        <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={autoStart}
            onChange={(e) => setAutoStart(e.target.checked)}
          />
          创建后立即启动实例
        </label>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold disabled:opacity-50 cursor-pointer"
          >
            {submitting ? '正在创建...' : batchMode ? `批量创建 ${count} 台` : '创建云手机'}
          </button>
        </div>
      </form>
    </NativeDialog>
  )
}
