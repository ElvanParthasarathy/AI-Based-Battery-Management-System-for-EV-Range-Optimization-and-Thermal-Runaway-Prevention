const fs = require('node:fs')
const { join } = require('node:path')
const os = require('node:os')

let ptyModule = null
function loadPty() {
  if (!ptyModule) {
    ptyModule = require('@lydell/node-pty')
  }
  return ptyModule
}

const MAX_TERMINALS = 6

function resolveShell(kind) {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows'
  if (kind === 'cmd') {
    const cmd = process.env.ComSpec || join(sysRoot, 'System32', 'cmd.exe')
    return { exe: cmd, args: [], title: 'Command Prompt' }
  }
  if (kind === 'powershell') {
    const ps = join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    return {
      exe: fs.existsSync(ps) ? ps : 'powershell.exe',
      args: ['-NoLogo'],
      title: 'PowerShell'
    }
  }
  return null
}

function clampInt(val, min, max, fallback) {
  const n = Math.trunc(Number(val))
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, n))
}

function bindTerminalTools({ ipcMain, getAllowedSender, defaultCwd }) {
  const sessions = new Map()
  let nextId = 1

  const checkSender = event => {
    const allowed = typeof getAllowedSender === 'function' ? getAllowedSender() : null
    if (!allowed || event.sender !== allowed) {
      throw new Error('Unauthorized terminal IPC sender')
    }
  }

  const safeCwd = () => {
    try {
      if (defaultCwd && fs.existsSync(defaultCwd)) return defaultCwd
    } catch {}
    return os.homedir()
  }

  ipcMain.handle('term:create', async (event, options = {}) => {
    checkSender(event)
    if (sessions.size >= MAX_TERMINALS) {
      throw new Error(`Maximum of ${MAX_TERMINALS} concurrent terminals reached.`)
    }
    const shellSpec = resolveShell(options?.shell === 'cmd' ? 'cmd' : 'powershell')
    if (!shellSpec) throw new Error('Unsupported shell preset')

    const cols = clampInt(options?.cols, 20, 400, 96)
    const rows = clampInt(options?.rows, 5, 120, 22)
    const pty = loadPty()
    const id = `term-${nextId++}`

    const proc = pty.spawn(shellSpec.exe, shellSpec.args, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: safeCwd(),
      env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' }
    })

    const sender = event.sender
    const onData = proc.onData(data => {
      if (!sender.isDestroyed()) {
        sender.send('term:data', { id, data })
      }
    })
    const onExit = proc.onExit(({ exitCode }) => {
      sessions.delete(id)
      onData?.dispose?.()
      onExit?.dispose?.()
      if (!sender.isDestroyed()) {
        sender.send('term:exit', { id, exitCode })
      }
    })

    sessions.set(id, { id, proc, shell: options?.shell === 'cmd' ? 'cmd' : 'powershell', title: shellSpec.title })
    return { id, shell: options?.shell === 'cmd' ? 'cmd' : 'powershell', title: shellSpec.title }
  })

  ipcMain.on('term:write', (event, { id, data } = {}) => {
    const allowed = typeof getAllowedSender === 'function' ? getAllowedSender() : null
    if (!allowed || event.sender !== allowed) return
    const entry = sessions.get(id)
    if (!entry || typeof data !== 'string' || data.length > 16384) return
    try {
      entry.proc.write(data)
    } catch {}
  })

  ipcMain.on('term:resize', (event, { id, cols, rows } = {}) => {
    const allowed = typeof getAllowedSender === 'function' ? getAllowedSender() : null
    if (!allowed || event.sender !== allowed) return
    const entry = sessions.get(id)
    if (!entry) return
    try {
      entry.proc.resize(clampInt(cols, 20, 400, 96), clampInt(rows, 5, 120, 22))
    } catch {}
  })

  ipcMain.handle('term:list', async event => {
    checkSender(event)
    return Array.from(sessions.values()).map(({ id, shell, title }) => ({ id, shell, title }))
  })

  ipcMain.handle('term:kill', async (event, id) => {
    checkSender(event)
    const entry = sessions.get(id)
    if (!entry) return false
    sessions.delete(id)
    try {
      entry.proc.kill()
    } catch {}
    return true
  })

  ipcMain.handle('term:killAll', async event => {
    checkSender(event)
    let killed = 0
    for (const entry of sessions.values()) {
      killed++
      try {
        entry.proc.kill()
      } catch {}
    }
    sessions.clear()
    return killed
  })

  return {
    count: () => sessions.size,
    cleanupAll: () => {
      for (const entry of sessions.values()) {
        try {
          entry.proc.kill()
        } catch {}
      }
      sessions.clear()
    }
  }
}

module.exports = { bindTerminalTools, resolveShell }
