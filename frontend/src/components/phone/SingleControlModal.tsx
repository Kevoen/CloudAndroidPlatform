import React, { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Camera,
  Copy,
  ExternalLink,
  Home,
  Package,
  Power,
  RefreshCw,
  Send,
  ShieldCheck,
  SquareStack,
  Terminal,
  Trees,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { api, buildWsUrl } from '../../api/client'
import { useAppStore } from '../../stores/appStore'
import type { CloudPhone, UiNode } from '../../types'
import { NativeDialog } from '../ui/NativeDialog'
import { PhoneStreamCanvas, type ControlEvent } from './PhoneStreamCanvas'

interface SingleControlModalProps {
  phone: CloudPhone | null
  onClose: () => void
}

export const SingleControlModal: React.FC<SingleControlModalProps> = ({ phone, onClose }) => {
  const { apks, refreshApks, refreshPhones, pushToast } = useAppStore()
  const [rightTab, setRightTab] = useState<'shell' | 'magisk' | 'apk' | 'ui'>('shell')
  const [streamMode, setStreamMode] = useState<'webcodecs' | 'jmuxer' | 'jpeg' | 'connecting'>('connecting')

  // Quick text input
  const [inputText, setInputText] = useState('')
  const [pendingKeyEv, setPendingKeyEv] = useState<ControlEvent | null>(null)

  // Shell tab
  const [shellCmd, setShellCmd] = useState('id && magisk -v')
  const [asRoot, setAsRoot] = useState(true)
  const [shellOut, setShellOut] = useState('')
  const [runningShell, setRunningShell] = useState(false)

  // Magisk / GSF / Proxy
  const [gsfId, setGsfId] = useState('')
  const [magiskInfo, setMagiskInfo] = useState('')
  const [proxyVal, setProxyVal] = useState('')

  // UI Tree
  const [uiNodes, setUiNodes] = useState<UiNode[]>([])
  const [loadingUi, setLoadingUi] = useState(false)

  // APK upload / install
  const [installingApk, setInstallingApk] = useState<string | null>(null)

  useEffect(() => {
    if (!phone) return
    setGsfId(phone.gsf_id || '')
    setMagiskInfo(phone.magisk_status || 'unknown')
    setProxyVal(phone.proxy_url || '')
    setShellOut('')
    setUiNodes([])
  }, [phone?.id])

  if (!phone) return null

  const runShell = async (overrideCmd?: string) => {
    const cmd = (overrideCmd ?? shellCmd).trim()
    if (!cmd) return
    setRunningShell(true)
    try {
      const res = await api.execShell(phone.id, cmd, asRoot)
      setShellOut((prev) => `${prev ? prev + '\n' : ''}${asRoot ? '#' : '$'} ${cmd}\n${res.output}`)
    } catch (e: any) {
      pushToast('error', e.message)
    } finally {
      setRunningShell(false)
    }
  }

  const handleFetchGsf = async () => {
    try {
      const r = await api.getGsfId(phone.id)
      setGsfId(r.gsf_id || '尚未生成（请先登录一次 Google Play）')
      pushToast('success', '已获取 GSF Android ID')
      refreshPhones(false)
    } catch (e: any) {
      pushToast('error', e.message)
    }
  }

  const handleCheckMagisk = async () => {
    try {
      const r = await api.checkMagisk(phone.id)
      setMagiskInfo(r.magisk_status)
      pushToast('success', `Magisk 状态: ${r.magisk_status}`)
      refreshPhones(false)
    } catch (e: any) {
      pushToast('error', e.message)
    }
  }

  const handleSaveProxy = async () => {
    try {
      await api.updateInstance(phone.id, { proxy_url: proxyVal.trim() })
      pushToast('success', proxyVal.trim() ? '代理已生效' : '已清除代理（直连）')
      refreshPhones(false)
    } catch (e: any) {
      pushToast('error', e.message)
    }
  }

  const handleLoadUi = async () => {
    setLoadingUi(true)
    try {
      const r = await api.getUiHierarchy(phone.id)
      setUiNodes(r.nodes)
    } catch (e: any) {
      pushToast('error', e.message)
    } finally {
      setLoadingUi(false)
    }
  }

  const handleUploadApk = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      await api.uploadApk(file)
      await refreshApks()
      pushToast('success', `APK 已上传: ${file.name}`)
    } catch (err: any) {
      pushToast('error', err.message)
    } finally {
      e.target.value = ''
    }
  }

  const handleInstallApk = async (apkId: string) => {
    setInstallingApk(apkId)
    try {
      const res = await api.batchInstallApk(apkId, [phone.id])
      const first = res.results[0]
      if (first?.ok) pushToast('success', `安装成功: ${res.apk}`)
      else pushToast('error', first?.detail || '安装失败')
    } catch (e: any) {
      pushToast('error', e.message)
    } finally {
      setInstallingApk(null)
    }
  }

  const handleSnapshotDownload = async () => {
    try {
      const url = await api.fetchScreenshotBlobUrl(phone.id, 720)
      const a = document.createElement('a')
      a.href = url
      a.download = `${phone.name}_${Date.now()}.jpg`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch (e: any) {
      pushToast('error', e.message)
    }
  }

  return (
    <NativeDialog
      open={Boolean(phone)}
      onClose={onClose}
      title={`${phone.name} · 单机精控台`}
      subtitle={`${phone.device_model} | ${phone.width}×${phone.height} @ ${phone.fps}FPS | 内网 ADB ${phone.adb_host}:${phone.adb_port} | 推流模式: ${streamMode.toUpperCase()}`}
      widthClass="w-[min(95vw,1120px)]"
    >
      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-5 items-start">
        {/* Left: Live Phone Stream + Controls */}
        <div className="flex flex-col items-center gap-3">
          <div className="w-[320px] rounded-2xl overflow-hidden border-2 border-slate-700 bg-slate-950 shadow-2xl">
            <PhoneStreamCanvasWithExternalTrigger
              phone={phone}
              externalEvent={pendingKeyEv}
              onExternalConsumed={() => setPendingKeyEv(null)}
              onModeChange={setStreamMode}
            />
          </div>

          {/* Hardware Key Toolbar */}
          <div className="w-[320px] flex items-center justify-between gap-1 px-2 py-1.5 rounded-xl bg-slate-900 border border-slate-800">
            {[
              { key: 'BACK', icon: ArrowLeft, label: '返回' },
              { key: 'HOME', icon: Home, label: '主页' },
              { key: 'APP_SWITCH', icon: SquareStack, label: '多任务' },
              { key: 'VOLUME_UP', icon: Volume2, label: '音量+' },
              { key: 'VOLUME_DOWN', icon: VolumeX, label: '音量-' },
              { key: 'POWER', icon: Power, label: '电源' },
            ].map(({ key, icon: Icon, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => setPendingKeyEv({ type: 'key', key })}
                title={label}
                aria-label={label}
                className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
              </button>
            ))}
            <button
              type="button"
              onClick={handleSnapshotDownload}
              title="下载高清截图"
              aria-label="下载高清截图"
              className="p-2 rounded-lg text-emerald-400 hover:bg-emerald-500/15 transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Quick Unicode text injector */}
          <form
            className="w-[320px] flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              if (!inputText.trim()) return
              setPendingKeyEv({ type: 'text', text: inputText })
              setInputText('')
            }}
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="输入文本发送到云手机（支持中文）..."
              className="flex-1 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-medium text-xs inline-flex items-center gap-1 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              发送
            </button>
          </form>
        </div>

        {/* Right: Root Terminal / Magisk & Play / APK / UI Tree */}
        <div className="flex flex-col min-h-[540px] rounded-xl bg-[#0d1424] border border-slate-800 overflow-hidden">
          <div className="flex border-b border-slate-800 bg-[#0a101d] px-2 pt-2 gap-1">
            {[
              { id: 'shell', label: 'ADB / Root 终端', icon: Terminal },
              { id: 'magisk', label: 'Magisk & Play 认证', icon: ShieldCheck },
              { id: 'apk', label: 'APK 安装', icon: Package },
              { id: 'ui', label: 'UI 控件树', icon: Trees },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setRightTab(id as any)
                  if (id === 'ui' && uiNodes.length === 0) handleLoadUi()
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-lg border-b-2 transition-colors cursor-pointer ${
                  rightTab === id
                    ? 'border-emerald-400 text-emerald-300 bg-[#0d1424]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 p-4 overflow-y-auto">
            {rightTab === 'shell' && (
              <div className="flex flex-col h-full gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'id && magisk -v',
                    'getprop ro.product.model',
                    'pm list packages',
                    'free -m',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setShellCmd(preset)
                        runShell(preset)
                      }}
                      className="px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-[11px] font-mono text-slate-300 cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <form
                  className="flex gap-2 items-center"
                  onSubmit={(e) => {
                    e.preventDefault()
                    runShell()
                  }}
                >
                  <label className="inline-flex items-center gap-1.5 text-xs text-amber-300 shrink-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={asRoot}
                      onChange={(e) => setAsRoot(e.target.checked)}
                    />
                    su Root
                  </label>
                  <input
                    type="text"
                    value={shellCmd}
                    onChange={(e) => setShellCmd(e.target.value)}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 font-mono text-xs text-slate-100 focus:outline-none focus:border-emerald-400"
                    placeholder="输入 ADB shell 命令..."
                  />
                  <button
                    type="submit"
                    disabled={runningShell}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs disabled:opacity-50 cursor-pointer"
                  >
                    执行
                  </button>
                </form>
                <pre className="flex-1 min-h-[340px] p-3 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs text-emerald-200 whitespace-pre-wrap overflow-auto">
                  {shellOut || '点击上方快捷命令或输入指令运行（支持 Magisk Root su 执行）...'}
                </pre>
              </div>
            )}

            {rightTab === 'magisk' && (
              <div className="space-y-4 text-xs">
                <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">Magisk Root 状态</span>
                    <button
                      type="button"
                      onClick={handleCheckMagisk}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      检测
                    </button>
                  </div>
                  <div className="font-mono text-emerald-300 bg-slate-950 px-3 py-2 rounded-lg border border-slate-800">
                    {magiskInfo}
                  </div>
                  <p className="text-slate-400">
                    首次在云手机内授予 Root 权限时，请打开桌面 Magisk 应用确认 su 授权或启用 Zygisk / DenyList。
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">Google Play Protect (GSF Android ID)</span>
                    <button
                      type="button"
                      onClick={handleFetchGsf}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/30 cursor-pointer"
                    >
                      一键提取 GSF ID
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 font-mono text-sky-300 bg-slate-950 px-3 py-2 rounded-lg border border-slate-800">
                      {gsfId || '未获取'}
                    </code>
                    {gsfId && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(gsfId)
                          pushToast('success', '已复制 GSF ID')
                        }}
                        className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                        aria-label="复制 GSF ID"
                      >
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <a
                    href="https://www.google.com/android/uncertified/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                  >
                    前往 Google 官方页面注册设备认证
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                </div>

                <div className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2.5">
                  <span className="font-semibold text-slate-200 block">实例独立 HTTP 代理</span>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={proxyVal}
                      onChange={(e) => setProxyVal(e.target.value)}
                      placeholder="例如 192.168.1.10:7890（留空则清除代理）"
                      className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 font-mono text-xs text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={handleSaveProxy}
                      className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold cursor-pointer"
                    >
                      应用代理
                    </button>
                  </div>
                </div>
              </div>
            )}

            {rightTab === 'apk' && (
              <div className="space-y-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">从应用库一键安装到当前云手机</span>
                  <label className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer">
                    上传 .apk
                    <input type="file" accept=".apk" className="hidden" onChange={handleUploadApk} />
                  </label>
                </div>
                {apks.length === 0 ? (
                  <div className="p-8 text-center text-slate-500 border border-dashed border-slate-800 rounded-xl">
                    暂无已上传的 APK，点击右上角上传安装包
                  </div>
                ) : (
                  <div className="space-y-2">
                    {apks.map((apk) => (
                      <div
                        key={apk.id}
                        className="flex items-center justify-between p-3 rounded-lg bg-slate-900 border border-slate-800"
                      >
                        <div>
                          <div className="font-medium text-slate-100">{apk.original_name}</div>
                          <div className="text-[11px] text-slate-400">
                            {(apk.size_bytes / (1024 * 1024)).toFixed(2)} MB
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={installingApk === apk.id}
                          onClick={() => handleInstallApk(apk.id)}
                          className="px-3 py-1.5 rounded-lg bg-sky-500/20 text-sky-300 border border-sky-500/30 hover:bg-sky-500/30 disabled:opacity-50 cursor-pointer"
                        >
                          {installingApk === apk.id ? '安装中...' : '安装'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {rightTab === 'ui' && (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">当前屏幕可交互控件（可直接复制到脚本）</span>
                  <button
                    type="button"
                    onClick={handleLoadUi}
                    disabled={loadingUi}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingUi ? 'animate-spin' : ''}`} aria-hidden="true" />
                    刷新控件树
                  </button>
                </div>
                <div className="space-y-1.5 max-h-[400px] overflow-y-auto">
                  {uiNodes.map((n, i) => (
                    <div
                      key={`${n.resource_id}-${i}`}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-900 border border-slate-800"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-100 truncate">
                          {n.text || '(无文本)'}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          id: {n.resource_id || '-'} · center: ({n.center[0]}, {n.center[1]})
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const snippet = n.text
                            ? `ctx.click_text("${n.text}")`
                            : `ctx.click(${n.center[0]}, ${n.center[1]})`
                          navigator.clipboard.writeText(snippet)
                          pushToast('success', `已复制: ${snippet}`)
                        }}
                        className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 shrink-0 cursor-pointer"
                      >
                        复制代码
                      </button>
                    </div>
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

const PhoneStreamCanvasWithExternalTrigger: React.FC<{
  phone: CloudPhone
  externalEvent: ControlEvent | null
  onExternalConsumed: () => void
  onModeChange: (m: 'webcodecs' | 'jmuxer' | 'jpeg' | 'connecting') => void
}> = ({ phone, externalEvent, onExternalConsumed, onModeChange }) => {
  const wsSendRef = React.useRef<WebSocket | null>(null)

  useEffect(() => {
    if (!externalEvent) return
    // Send hardware key / text over group-control WS targeting this single phone
    const ws = wsSendRef.current
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ ...externalEvent, phone_ids: [phone.id] }))
      onExternalConsumed()
      return
    }
    const sock = new WebSocket(buildWsUrl('/ws/group-control'))
    wsSendRef.current = sock
    sock.onopen = () => {
      sock.send(JSON.stringify({ ...externalEvent, phone_ids: [phone.id] }))
      onExternalConsumed()
    }
  }, [externalEvent, phone.id])

  useEffect(() => {
    return () => {
      wsSendRef.current?.close()
      wsSendRef.current = null
    }
  }, [phone.id])

  return <PhoneStreamCanvas phone={phone} interactive={true} onModeChange={onModeChange} className="w-full" />
}
