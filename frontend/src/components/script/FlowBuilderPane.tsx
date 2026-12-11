import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  addEdge,
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  Camera,
  Clock,
  Crosshair,
  GitBranch,
  Keyboard,
  MousePointerClick,
  Play,
  Repeat,
  Smartphone,
  Terminal,
  Trash2,
} from 'lucide-react'
import { api } from '../../api/client'
import { useAppStore } from '../../stores/appStore'
import { NativeDialog } from '../ui/NativeDialog'

interface FlowBuilderPaneProps {
  flowJson: { nodes?: any[]; edges?: any[] }
  onChange: (flow: { nodes: any[]; edges: any[] }) => void
}

const NODE_PALETTE = [
  { nodeType: 'click_text', label: '点击文本控件', category: '交互', defaults: { text: '立即签到', timeout: 5 } },
  { nodeType: 'click_xy', label: '坐标点击', category: '交互', defaults: { x: 0.5, y: 0.5 } },
  { nodeType: 'swipe', label: '滑动手势', category: '交互', defaults: { x1: 0.5, y1: 0.78, x2: 0.5, y2: 0.25, duration_ms: 300 } },
  { nodeType: 'input_text', label: '输入文本', category: '交互', defaults: { text: 'hello' } },
  { nodeType: 'keyevent', label: '系统按键', category: '交互', defaults: { key: 'HOME' } },
  { nodeType: 'start_app', label: '启动 App', category: '应用', defaults: { package_name: 'com.demo.checkin' } },
  { nodeType: 'stop_app', label: '关闭 App', category: '应用', defaults: { package_name: 'com.demo.checkin' } },
  { nodeType: 'sleep', label: '延时等待', category: '逻辑', defaults: { seconds: 1 } },
  { nodeType: 'wait_text', label: '等待文本出现', category: '逻辑', defaults: { text: '立即签到', timeout: 8 } },
  { nodeType: 'if_text_exists', label: '条件分支(文本存在)', category: '逻辑', type: 'condition', defaults: { text: '立即签到' } },
  { nodeType: 'loop', label: '循环执行', category: '逻辑', type: 'loop', defaults: { count: 3 } },
  { nodeType: 'shell', label: 'ADB / Magisk Root', category: '系统', defaults: { command: 'magisk -v', as_root: true } },
  { nodeType: 'screenshot', label: '截图留证', category: '系统', defaults: { label_name: 'step_shot' } },
]

function nodeIcon(nodeType: string) {
  switch (nodeType) {
    case 'start':
      return <Play className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
    case 'click_text':
    case 'click_xy':
    case 'click_id':
    case 'swipe':
      return <MousePointerClick className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
    case 'input_text':
    case 'keyevent':
      return <Keyboard className="w-3.5 h-3.5 text-indigo-400" aria-hidden="true" />
    case 'start_app':
    case 'stop_app':
    case 'clear_app':
      return <Smartphone className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
    case 'sleep':
    case 'wait_text':
      return <Clock className="w-3.5 h-3.5 text-slate-300" aria-hidden="true" />
    case 'if_text_exists':
      return <GitBranch className="w-3.5 h-3.5 text-violet-400" aria-hidden="true" />
    case 'loop':
      return <Repeat className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
    case 'shell':
      return <Terminal className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
    case 'screenshot':
      return <Camera className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
    default:
      return <Play className="w-3.5 h-3.5 text-slate-300" aria-hidden="true" />
  }
}

const StartNode: React.FC<NodeProps> = ({ data, selected }) => (
  <div
    className={`px-4 py-2.5 rounded-xl bg-emerald-950/90 border text-xs font-semibold text-emerald-200 flex items-center gap-2 shadow-lg ${
      selected ? 'border-emerald-300 ring-2 ring-emerald-400/30' : 'border-emerald-600/70'
    }`}
  >
    <Play className="w-3.5 h-3.5 fill-emerald-400 text-emerald-400" aria-hidden="true" />
    <span>{String(data.label || '开始')}</span>
    <Handle type="source" position={Position.Right} className="!bg-emerald-400 !w-2.5 !h-2.5" />
  </div>
)

const ActionNode: React.FC<NodeProps> = ({ data, selected }) => {
  const nt = String(data.nodeType || 'action')
  return (
    <div
      className={`min-w-[168px] px-3 py-2.5 rounded-xl bg-[#162036] border text-xs shadow-lg ${
        selected ? 'border-sky-400 ring-2 ring-sky-400/30' : 'border-slate-700'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-slate-400 !w-2.5 !h-2.5" />
      <div className="flex items-center gap-1.5 font-semibold text-slate-100">
        {nodeIcon(nt)}
        <span className="truncate">{String(data.label || nt)}</span>
      </div>
      <div className="text-[10px] text-slate-400 font-mono mt-1 truncate">
        {nt === 'click_text' || nt === 'wait_text'
          ? `文本: ${data.text || ''}`
          : nt === 'click_xy'
            ? `(${data.x}, ${data.y})`
            : nt === 'keyevent'
              ? `Key: ${data.key}`
              : nt === 'sleep'
                ? `${data.seconds}s`
                : nt === 'shell'
                  ? `${data.as_root ? 'su ' : ''}${data.command || ''}`
                  : nt}
      </div>
      <Handle type="source" position={Position.Right} className="!bg-sky-400 !w-2.5 !h-2.5" />
    </div>
  )
}

const ConditionNode: React.FC<NodeProps> = ({ data, selected }) => (
  <div
    className={`min-w-[180px] px-3 py-2.5 rounded-xl bg-violet-950/70 border text-xs shadow-lg ${
      selected ? 'border-violet-300 ring-2 ring-violet-400/30' : 'border-violet-600/60'
    }`}
  >
    <Handle type="target" position={Position.Left} className="!bg-slate-300 !w-2.5 !h-2.5" />
    <div className="flex items-center gap-1.5 font-semibold text-violet-100">
      <GitBranch className="w-3.5 h-3.5 text-violet-300" aria-hidden="true" />
      <span className="truncate">{String(data.label || '条件分支')}</span>
    </div>
    <div className="text-[10px] text-violet-200/80 font-mono mt-1 truncate">
      文本存在: {String(data.text || '')}
    </div>
    <div className="flex justify-end gap-3 text-[10px] mt-1.5 font-medium">
      <span className="text-emerald-300">上: 是</span>
      <span className="text-rose-300">下: 否</span>
    </div>
    <Handle
      id="true"
      type="source"
      position={Position.Right}
      style={{ top: '32%' }}
      className="!bg-emerald-400 !w-2.5 !h-2.5"
    />
    <Handle
      id="false"
      type="source"
      position={Position.Right}
      style={{ top: '72%' }}
      className="!bg-rose-400 !w-2.5 !h-2.5"
    />
  </div>
)

const LoopNode: React.FC<NodeProps> = ({ data, selected }) => (
  <div
    className={`min-w-[168px] px-3 py-2.5 rounded-xl bg-cyan-950/70 border text-xs shadow-lg ${
      selected ? 'border-cyan-300 ring-2 ring-cyan-400/30' : 'border-cyan-600/60'
    }`}
  >
    <Handle type="target" position={Position.Left} className="!bg-slate-300 !w-2.5 !h-2.5" />
    <div className="flex items-center gap-1.5 font-semibold text-cyan-100">
      <Repeat className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
      <span>{String(data.label || '循环')} ({String(data.count || 3)}次)</span>
    </div>
    <div className="flex justify-end gap-3 text-[10px] mt-1.5">
      <span className="text-cyan-300">上: 循环体</span>
      <span className="text-slate-300">下: 结束</span>
    </div>
    <Handle id="body" type="source" position={Position.Right} style={{ top: '34%' }} className="!bg-cyan-400 !w-2.5 !h-2.5" />
    <Handle id="done" type="source" position={Position.Right} style={{ top: '72%' }} className="!bg-slate-400 !w-2.5 !h-2.5" />
  </div>
)

export const FlowBuilderPane: React.FC<FlowBuilderPaneProps> = ({ flowJson, onChange }) => {
  const { phones, pushToast } = useAppStore()
  const initialNodes: Node[] = useMemo(
    () =>
      flowJson?.nodes?.length
        ? flowJson.nodes
        : [{ id: 'start', type: 'start', position: { x: 60, y: 150 }, data: { label: '开始', nodeType: 'start' } }],
    // Only reset when external script switches (detected via serialized ref below)
    []
  )
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(initialNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(flowJson?.edges || [])
  const [selectedId, setSelectedId] = useState<string | null>(null)

  // Live screenshot coordinate picker modal
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerPhoneId, setPickerPhoneId] = useState('')
  const [pickerImgUrl, setPickerImgUrl] = useState('')

  // Sync external script switch
  useEffect(() => {
    const nextNodes = flowJson?.nodes?.length
      ? flowJson.nodes
      : [{ id: 'start', type: 'start', position: { x: 60, y: 150 }, data: { label: '开始', nodeType: 'start' } }]
    setNodes(nextNodes)
    setEdges(flowJson?.edges || [])
    setSelectedId(null)
  }, [flowJson])

  const emitChange = useCallback(
    (n: Node[], e: Edge[]) => {
      onChange({ nodes: n, edges: e })
    },
    [onChange]
  )

  const nodeTypes = useMemo(
    () => ({
      start: StartNode,
      action: ActionNode,
      condition: ConditionNode,
      loop: LoopNode,
    }),
    []
  )

  const onConnect = useCallback(
    (conn: Connection) => {
      setEdges((eds) => {
        const label =
          conn.sourceHandle === 'true'
            ? '是'
            : conn.sourceHandle === 'false'
              ? '否'
              : conn.sourceHandle === 'body'
                ? '循环'
                : conn.sourceHandle === 'done'
                  ? '完成'
                  : undefined
        const next = addEdge({ ...conn, label, animated: true }, eds)
        emitChange(nodes, next)
        return next
      })
    },
    [nodes, emitChange, setEdges]
  )

  const addPaletteNode = (item: (typeof NODE_PALETTE)[number]) => {
    const id = `n_${Date.now().toString(36)}`
    const last = nodes[nodes.length - 1]
    const pos = last ? { x: last.position.x + 220, y: last.position.y } : { x: 260, y: 140 }
    const newNode: Node = {
      id,
      type: item.type || 'action',
      position: pos,
      data: { label: item.label, nodeType: item.nodeType, ...item.defaults },
    }
    const nextNodes = [...nodes, newNode]
    let nextEdges = edges
    if (last && last.type !== 'condition' && last.type !== 'loop') {
      nextEdges = [...edges, { id: `e_${last.id}_${id}`, source: last.id, target: id, animated: true }]
    }
    setNodes(nextNodes)
    setEdges(nextEdges)
    setSelectedId(id)
    emitChange(nextNodes, nextEdges)
  }

  const selectedNode = nodes.find((n) => n.id === selectedId) || null

  const updateSelectedData = (patch: Record<string, any>) => {
    if (!selectedId) return
    const nextNodes = nodes.map((n) => (n.id === selectedId ? { ...n, data: { ...n.data, ...patch } } : n))
    setNodes(nextNodes)
    emitChange(nextNodes, edges)
  }

  const deleteSelectedNode = () => {
    if (!selectedId || selectedNode?.data?.nodeType === 'start') return
    const nextNodes = nodes.filter((n) => n.id !== selectedId)
    const nextEdges = edges.filter((e) => e.source !== selectedId && e.target !== selectedId)
    setNodes(nextNodes)
    setEdges(nextEdges)
    setSelectedId(null)
    emitChange(nextNodes, nextEdges)
  }

  const openCoordPicker = async () => {
    const running = phones.filter((p) => p.status === 'running')
    if (running.length === 0) {
      pushToast('error', '请先启动至少一台云手机以截取屏幕拾取坐标')
      return
    }
    const pid = pickerPhoneId || running[0].id
    setPickerPhoneId(pid)
    setPickerOpen(true)
    try {
      const url = await api.fetchScreenshotBlobUrl(pid, 420)
      setPickerImgUrl(url)
    } catch (e: any) {
      pushToast('error', e.message)
    }
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[200px_1fr_250px] gap-3 h-full min-h-[480px]">
      {/* Left Node Palette */}
      <div className="rounded-xl bg-[#0d1424] border border-slate-800 p-2.5 overflow-y-auto space-y-1.5">
        <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider px-1 pb-1">
          添加动作节点
        </div>
        {NODE_PALETTE.map((item) => (
          <button
            key={item.nodeType}
            type="button"
            onClick={() => addPaletteNode(item)}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-left text-xs text-slate-200 transition-colors cursor-pointer"
          >
            {nodeIcon(item.nodeType)}
            <span className="truncate">{item.label}</span>
          </button>
        ))}
      </div>

      {/* Center React Flow Canvas */}
      <div className="rounded-xl overflow-hidden border border-slate-800 bg-[#070c17] min-h-[460px]">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={(changes) => {
            onNodesChange(changes)
          }}
          onNodeDragStop={() => emitChange(nodes, edges)}
          onEdgesChange={(changes) => {
            onEdgesChange(changes)
          }}
          onConnect={onConnect}
          onNodeClick={(_, n) => setSelectedId(n.id)}
          onPaneClick={() => setSelectedId(null)}
          fitView
          colorMode="dark"
        >
          <Background color="#1e293b" gap={20} />
          <Controls />
          <MiniMap nodeColor="#38bdf8" maskColor="rgba(9, 14, 26, 0.75)" />
        </ReactFlow>
      </div>

      {/* Right Node Property Inspector */}
      <div className="rounded-xl bg-[#0d1424] border border-slate-800 p-3 overflow-y-auto text-xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
          <span className="font-semibold text-slate-200">节点属性配置</span>
          {selectedNode && selectedNode.data?.nodeType !== 'start' && (
            <button
              type="button"
              onClick={deleteSelectedNode}
              title="删除此节点"
              aria-label="删除此节点"
              className="p-1 rounded text-rose-400 hover:bg-rose-500/15 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {!selectedNode ? (
          <div className="text-slate-500 py-8 text-center leading-relaxed">
            点击画布上的任意节点编辑参数，或从左侧点击添加新节点并拖拽连线。
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="block text-slate-400 mb-1">节点名称</label>
              <input
                type="text"
                value={String(selectedNode.data.label || '')}
                onChange={(e) => updateSelectedData({ label: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
              />
            </div>

            {(selectedNode.data.nodeType === 'click_text' ||
              selectedNode.data.nodeType === 'wait_text' ||
              selectedNode.data.nodeType === 'if_text_exists') && (
              <>
                <div>
                  <label className="block text-slate-400 mb-1">匹配控件文本</label>
                  <input
                    type="text"
                    value={String(selectedNode.data.text || '')}
                    onChange={(e) => updateSelectedData({ text: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                  />
                </div>
                {selectedNode.data.nodeType !== 'if_text_exists' && (
                  <div>
                    <label className="block text-slate-400 mb-1">超时时间 (秒)</label>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={Number(selectedNode.data.timeout ?? 5)}
                      onChange={(e) => updateSelectedData({ timeout: Number(e.target.value) })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                    />
                  </div>
                )}
              </>
            )}

            {selectedNode.data.nodeType === 'click_xy' && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-400 mb-1">X (0~1 相对)</label>
                    <input
                      type="number"
                      step={0.01}
                      value={Number(selectedNode.data.x ?? 0.5)}
                      onChange={(e) => updateSelectedData({ x: Number(e.target.value) })}
                      className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Y (0~1 相对)</label>
                    <input
                      type="number"
                      step={0.01}
                      value={Number(selectedNode.data.y ?? 0.5)}
                      onChange={(e) => updateSelectedData({ y: Number(e.target.value) })}
                      className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={openCoordPicker}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-sky-500/20 text-sky-300 border border-sky-500/30 hover:bg-sky-500/30 cursor-pointer"
                >
                  <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                  从云手机截图点选坐标
                </button>
              </div>
            )}

            {selectedNode.data.nodeType === 'swipe' && (
              <div className="grid grid-cols-2 gap-2">
                {(['x1', 'y1', 'x2', 'y2'] as const).map((k) => (
                  <div key={k}>
                    <label className="block text-slate-400 mb-1">{k.toUpperCase()}</label>
                    <input
                      type="number"
                      step={0.05}
                      value={Number(selectedNode.data[k] ?? 0.5)}
                      onChange={(e) => updateSelectedData({ [k]: Number(e.target.value) })}
                      className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                    />
                  </div>
                ))}
              </div>
            )}

            {selectedNode.data.nodeType === 'input_text' && (
              <div>
                <label className="block text-slate-400 mb-1">输入文本内容</label>
                <input
                  type="text"
                  value={String(selectedNode.data.text || '')}
                  onChange={(e) => updateSelectedData({ text: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                />
              </div>
            )}

            {selectedNode.data.nodeType === 'keyevent' && (
              <div>
                <label className="block text-slate-400 mb-1">Android 按键</label>
                <select
                  value={String(selectedNode.data.key || 'HOME')}
                  onChange={(e) => updateSelectedData({ key: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                >
                  {['HOME', 'BACK', 'APP_SWITCH', 'ENTER', 'POWER', 'VOLUME_UP', 'VOLUME_DOWN'].map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(selectedNode.data.nodeType === 'start_app' || selectedNode.data.nodeType === 'stop_app') && (
              <div>
                <label className="block text-slate-400 mb-1">应用包名 (Package)</label>
                <input
                  type="text"
                  value={String(selectedNode.data.package_name || '')}
                  onChange={(e) => updateSelectedData({ package_name: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 font-mono text-slate-100"
                />
              </div>
            )}

            {selectedNode.data.nodeType === 'sleep' && (
              <div>
                <label className="block text-slate-400 mb-1">等待秒数</label>
                <input
                  type="number"
                  min={0.1}
                  step={0.5}
                  value={Number(selectedNode.data.seconds ?? 1)}
                  onChange={(e) => updateSelectedData({ seconds: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                />
              </div>
            )}

            {selectedNode.data.nodeType === 'loop' && (
              <div>
                <label className="block text-slate-400 mb-1">循环次数</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={Number(selectedNode.data.count ?? 3)}
                  onChange={(e) => updateSelectedData({ count: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                />
              </div>
            )}

            {selectedNode.data.nodeType === 'shell' && (
              <>
                <div>
                  <label className="block text-slate-400 mb-1">Shell 命令</label>
                  <input
                    type="text"
                    value={String(selectedNode.data.command || '')}
                    onChange={(e) => updateSelectedData({ command: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 font-mono text-slate-100"
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-amber-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedNode.data.as_root)}
                    onChange={(e) => updateSelectedData({ as_root: e.target.checked })}
                  />
                  以 Magisk Root (su) 权限执行
                </label>
              </>
            )}

            {selectedNode.data.nodeType === 'screenshot' && (
              <div>
                <label className="block text-slate-400 mb-1">截图标签名</label>
                <input
                  type="text"
                  value={String(selectedNode.data.label_name || 'step')}
                  onChange={(e) => updateSelectedData({ label_name: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Screenshot Coordinate Picker Dialog */}
      <NativeDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="从实时截图拾取相对坐标"
        subtitle="点击下方云手机画面任意位置即可自动回填归一化坐标 (0~1)"
        widthClass="w-[min(90vw,420px)]"
      >
        <div className="space-y-3">
          <select
            value={pickerPhoneId}
            onChange={async (e) => {
              setPickerPhoneId(e.target.value)
              const url = await api.fetchScreenshotBlobUrl(e.target.value, 420)
              setPickerImgUrl(url)
            }}
            className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs"
          >
            {phones
              .filter((p) => p.status === 'running')
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
          {pickerImgUrl && (
            <img
              src={pickerImgUrl}
              alt="点击拾取坐标"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                const nx = Number(((e.clientX - r.left) / r.width).toFixed(3))
                const ny = Number(((e.clientY - r.top) / r.height).toFixed(3))
                updateSelectedData({ x: nx, y: ny })
                pushToast('success', `已拾取坐标 (${nx}, ${ny})`)
                setPickerOpen(false)
              }}
              className="w-full rounded-xl border border-slate-700 cursor-crosshair"
            />
          )}
        </div>
      </NativeDialog>
    </div>
  )
}
