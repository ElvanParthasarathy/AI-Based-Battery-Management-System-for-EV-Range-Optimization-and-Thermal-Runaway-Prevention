import React, { useEffect, useRef } from 'react'
import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import jsonWorker from 'monaco-editor/language/json/json.worker.js?worker'
import cssWorker from 'monaco-editor/language/css/css.worker.js?worker'
import htmlWorker from 'monaco-editor/language/html/html.worker.js?worker'
import tsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker'

let monacoConfigured = false
function ensureMonacoEnvironment() {
  if (monacoConfigured || typeof window === 'undefined') return
  monacoConfigured = true
  ;(window as any).MonacoEnvironment = {
    getWorker(_moduleId: string, label: string) {
      if (label === 'json') return new jsonWorker()
      if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker()
      if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker()
      if (label === 'typescript' || label === 'javascript') return new tsWorker()
      return new editorWorker()
    }
  }

  monaco.editor.defineTheme('elvan-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#141416',
      'editorGutter.background': '#141416',
      'editorLineNumber.foreground': '#5f6368',
      'editorLineNumber.activeForeground': '#e4e4e7',
      'editor.lineHighlightBackground': '#1e1e24'
    }
  })
  monaco.editor.defineTheme('elvan-light', {
    base: 'vs',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#ffffff',
      'editorGutter.background': '#ffffff',
      'editor.lineHighlightBackground': '#f5f5f7'
    }
  })
}

export const EDITOR_LANGUAGES = [
  { value: 'cpp', label: 'C++ / Arduino (.ino)', ext: '.ino' },
  { value: 'python', label: 'Python (.py)', ext: '.py' },
  { value: 'json', label: 'JSON (.json)', ext: '.json' },
  { value: 'typescript', label: 'TypeScript (.ts)', ext: '.ts' },
  { value: 'javascript', label: 'JavaScript (.js)', ext: '.js' },
  { value: 'powershell', label: 'PowerShell (.ps1)', ext: '.ps1' },
  { value: 'bat', label: 'Batch / CMD (.bat)', ext: '.bat' },
  { value: 'markdown', label: 'Markdown (.md)', ext: '.md' },
  { value: 'html', label: 'HTML (.html)', ext: '.html' },
  { value: 'css', label: 'CSS (.css)', ext: '.css' },
  { value: 'plaintext', label: 'Plain Text (.txt)', ext: '.txt' }
] as const

export function languageFromFilename(name: string): string {
  const lower = (name || '').toLowerCase()
  if (lower.endsWith('.py')) return 'python'
  if (lower.endsWith('.json')) return 'json'
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript'
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs') || lower.endsWith('.jsx')) return 'javascript'
  if (lower.endsWith('.ps1')) return 'powershell'
  if (lower.endsWith('.bat') || lower.endsWith('.cmd')) return 'bat'
  if (lower.endsWith('.md')) return 'markdown'
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html'
  if (lower.endsWith('.css')) return 'css'
  if (lower.endsWith('.txt') || lower.endsWith('.csv') || lower.endsWith('.log')) return 'plaintext'
  return 'cpp'
}

export type CompilerMarker = {
  line: number
  col: number
  severity: 'error' | 'warning'
  message: string
}

export function MonacoEditor({
  value,
  language,
  readOnly = false,
  markers = [],
  jumpTo = null,
  onChange,
  onCursor
}: {
  value: string
  language: string
  readOnly?: boolean
  markers?: CompilerMarker[]
  jumpTo?: { line: number; col: number; seq: number } | null
  onChange: (next: string) => void
  onCursor?: (line: number, column: number) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const onChangeRef = useRef(onChange)
  const onCursorRef = useRef(onCursor)
  const suppressing = useRef(false)
  onChangeRef.current = onChange
  onCursorRef.current = onCursor

  useEffect(() => {
    ensureMonacoEnvironment()
    if (!host.current) return

    const readTheme = () =>
      document.documentElement.getAttribute('data-theme') === 'dark' ? 'elvan-dark' : 'elvan-light'

    const model = monaco.editor.createModel(value, language || 'cpp')
    const editor = monaco.editor.create(host.current, {
      model,
      theme: readTheme(),
      automaticLayout: true,
      readOnly,
      fontSize: 13,
      lineHeight: 20,
      fontFamily: 'Consolas, "Cascadia Mono", ui-monospace, monospace',
      tabSize: 2,
      minimap: { enabled: false },
      overviewRulerLanes: 0,
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      scrollbar: {
        vertical: 'auto',
        horizontal: 'auto',
        verticalScrollbarSize: 8,
        horizontalScrollbarSize: 8,
        verticalSliderSize: 6,
        horizontalSliderSize: 6,
        useShadows: false,
        verticalHasArrows: false,
        horizontalHasArrows: false,
        alwaysConsumeMouseWheel: false
      },
      scrollBeyondLastLine: false,
      padding: { top: 14, bottom: 38 },
      renderLineHighlight: 'line',
      bracketPairColorization: { enabled: true },
      smoothScrolling: true,
      wordWrap: 'off'
    })
    editorRef.current = editor

    const syncFadeMask = () => {
      const wrap = containerRef.current
      if (!wrap) return
      const top = editor.getScrollTop()
      const viewH = editor.getLayoutInfo().height
      const totalH = editor.getScrollHeight()
      const nextTop = top > 2 ? 'true' : 'false'
      const nextBottom = totalH - (top + viewH) > 2 ? 'true' : 'false'
      if (wrap.dataset.fadeTop !== nextTop) wrap.dataset.fadeTop = nextTop
      if (wrap.dataset.fadeBottom !== nextBottom) wrap.dataset.fadeBottom = nextBottom
    }
    syncFadeMask()

    const dScroll = editor.onDidScrollChange(syncFadeMask)
    const dSize = editor.onDidContentSizeChange(syncFadeMask)
    const dLayout = editor.onDidLayoutChange(syncFadeMask)
    const dContent = editor.onDidChangeModelContent(() => {
      if (suppressing.current) return
      onChangeRef.current(editor.getValue())
    })
    const dCursor = editor.onDidChangeCursorPosition(e => {
      onCursorRef.current?.(e.position.lineNumber, e.position.column)
    })

    const obs = new MutationObserver(() => {
      monaco.editor.setTheme(readTheme())
    })
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

    return () => {
      obs.disconnect()
      dScroll.dispose()
      dSize.dispose()
      dLayout.dispose()
      dContent.dispose()
      dCursor.dispose()
      editor.dispose()
      model.dispose()
      editorRef.current = null
    }
  }, [])

  useEffect(() => {
    const editor = editorRef.current
    const model = editor?.getModel()
    if (!editor || !model) return
    if (model.getValue() !== value) {
      suppressing.current = true
      model.setValue(value)
      suppressing.current = false
    }
  }, [value])

  useEffect(() => {
    const model = editorRef.current?.getModel()
    if (model) {
      monaco.editor.setModelLanguage(model, language || 'cpp')
    }
  }, [language])

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly })
  }, [readOnly])

  useEffect(() => {
    const model = editorRef.current?.getModel()
    if (!model) return
    monaco.editor.setModelMarkers(
      model,
      'arduino-cli',
      (markers || []).map(m => ({
        startLineNumber: Math.max(1, m.line || 1),
        startColumn: Math.max(1, m.col || 1),
        endLineNumber: Math.max(1, m.line || 1),
        endColumn: Math.max(2, (m.col || 1) + 12),
        severity: m.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
        message: m.message
      }))
    )
  }, [markers])

  useEffect(() => {
    const ed = editorRef.current
    if (!ed || !jumpTo || !jumpTo.line) return
    ed.revealPositionInCenter({ lineNumber: jumpTo.line, column: Math.max(1, jumpTo.col || 1) })
    ed.setPosition({ lineNumber: jumpTo.line, column: Math.max(1, jumpTo.col || 1) })
    ed.focus()
  }, [jumpTo?.seq])

  return (
    <div ref={containerRef} className="monaco-host" aria-label="VS Code Multi-Language Editor">
      <textarea className="sr-only-sync" tabIndex={-1} aria-hidden="true" readOnly value={value} />
      <div ref={host} className="monaco-mount" />
    </div>
  )
}
