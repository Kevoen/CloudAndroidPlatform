import React, { useRef } from 'react'
import Editor, { type OnMount } from '@monaco-editor/react'
import { Code2, Plus } from 'lucide-react'

interface CodeEditorPaneProps {
  mode: 'python' | 'shell'
  code: string
  onChange: (code: string) => void
}

const PYTHON_SNIPPETS = [
  { label: '点击文本', snippet: 'ctx.click_text("确定", timeout=5)\n' },
  { label: '等待文本', snippet: 'ctx.wait_text("登录成功", timeout=10)\n' },
  { label: '坐标点击', snippet: 'ctx.click(0.5, 0.5)  # 支持 0~1 相对坐标或像素坐标\n' },
  { label: '向上滑动', snippet: 'ctx.swipe(0.5, 0.78, 0.5, 0.22, duration_ms=300)\n' },
  { label: '输入文本', snippet: 'ctx.input_text("hello")\n' },
  { label: '启动 App', snippet: 'ctx.start_app("com.android.vending")\n' },
  { label: 'Magisk Root', snippet: 'out = ctx.su("id && magisk -v")\nctx.log(out)\n' },
  { label: '截图存档', snippet: 'ctx.screenshot("step_ok")\n' },
]

const SHELL_SNIPPETS = [
  { label: 'Root 检查', snippet: 'su -c "id && magisk -v"\n' },
  { label: '机型信息', snippet: 'getprop ro.product.model\n' },
  { label: '已装包名', snippet: 'pm list packages -3\n' },
  { label: '设置代理', snippet: 'su -c "settings put global http_proxy 192.168.1.10:7890"\n' },
  { label: '清除代理', snippet: 'su -c "settings put global http_proxy :0"\n' },
]

export const CodeEditorPane: React.FC<CodeEditorPaneProps> = ({ mode, code, onChange }) => {
  const editorRef = useRef<any>(null)

  const handleMount: OnMount = (editor) => {
    editorRef.current = editor
  }

  const insertSnippet = (snippet: string) => {
    const ed = editorRef.current
    if (ed) {
      const sel = ed.getSelection()
      ed.executeEdits('snippet', [
        {
          range: sel || { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 },
          text: snippet,
        },
      ])
      ed.focus()
    } else {
      onChange((code ? code + '\n' : '') + snippet)
    }
  }

  const snippets = mode === 'python' ? PYTHON_SNIPPETS : SHELL_SNIPPETS

  return (
    <div className="flex flex-col h-full rounded-xl overflow-hidden border border-slate-800 bg-[#0d1424]">
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-slate-800 bg-[#0a101d]">
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 mr-1">
          <Code2 className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
          快捷插入：
        </span>
        {snippets.map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={() => insertSnippet(s.snippet)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800/90 hover:bg-slate-700 text-[11px] text-slate-200 transition-colors cursor-pointer"
          >
            <Plus className="w-2.5 h-2.5 text-emerald-400" aria-hidden="true" />
            {s.label}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-[420px]">
        <Editor
          height="100%"
          language={mode === 'python' ? 'python' : 'shell'}
          theme="vs-dark"
          value={code}
          onChange={(v) => onChange(v || '')}
          onMount={handleMount}
          options={{
            fontSize: 13,
            fontFamily: "'Fira Code', 'JetBrains Mono', monospace",
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 4,
            wordWrap: 'on',
            padding: { top: 12 },
          }}
        />
      </div>
    </div>
  )
}
