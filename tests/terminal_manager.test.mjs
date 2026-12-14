import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import terminalPkg from '../desktop/TerminalManager.cjs'

const { bindTerminalTools, resolveShell } = terminalPkg

test('resolveShell only resolves allowlisted Windows shells', () => {
  const ps = resolveShell('powershell')
  assert.ok(ps && /powershell/i.test(ps.exe))
  const cmd = resolveShell('cmd')
  assert.ok(cmd && /cmd/i.test(cmd.exe))
  assert.equal(resolveShell('arbitrary-evil-bin'), null)
})

test('TerminalManager rejects unauthorized IPC senders and runs real CMD output', async () => {
  const handlers = new Map()
  const listeners = new Map()
  const ipcMain = {
    handle: (ch, fn) => handlers.set(ch, fn),
    on: (ch, fn) => listeners.set(ch, fn)
  }
  const sent = []
  const trustedSender = new EventEmitter()
  trustedSender.isDestroyed = () => false
  trustedSender.send = (ch, payload) => sent.push({ ch, payload })

  const otherSender = { isDestroyed: () => false, send: () => {} }
  const mgr = bindTerminalTools({ ipcMain, getAllowedSender: () => trustedSender, defaultCwd: process.cwd() })

  await assert.rejects(() => handlers.get('term:create')({ sender: otherSender }, { shell: 'cmd' }), /Unauthorized/)

  const created = await handlers.get('term:create')({ sender: trustedSender }, { shell: 'cmd', cols: 80, rows: 20 })
  assert.ok(created.id.startsWith('term-'))
  assert.equal(mgr.count(), 1)

  listeners.get('term:resize')({ sender: trustedSender }, { id: created.id, cols: 100, rows: 25 })
  listeners.get('term:write')({ sender: trustedSender }, { id: created.id, data: 'echo TERM_BRIDGE_OK\r' })

  await new Promise(resolve => {
    const start = Date.now()
    const check = () => {
      if (sent.some(m => m.ch === 'term:data' && String(m.payload?.data || '').includes('TERM_BRIDGE_OK'))) {
        resolve()
        return
      }
      if (Date.now() - start > 5000) resolve()
      else setTimeout(check, 60)
    }
    check()
  })

  const output = sent.filter(m => m.ch === 'term:data').map(m => m.payload.data).join('')
  assert.ok(output.includes('TERM_BRIDGE_OK'), 'Expected CMD ConPTY output to echo TERM_BRIDGE_OK')

  const listed = await handlers.get('term:list')({ sender: trustedSender })
  assert.equal(listed.length, 1)
  assert.equal(listed[0].id, created.id)

  await handlers.get('term:kill')({ sender: trustedSender }, created.id)
  assert.equal((await handlers.get('term:list')({ sender: trustedSender })).length, 0)

  const extra = await handlers.get('term:create')({ sender: trustedSender }, { shell: 'cmd', cols: 80, rows: 20 })
  assert.equal(mgr.count(), 1)
  const killedCount = await handlers.get('term:killAll')({ sender: trustedSender })
  assert.equal(killedCount, 1)
  mgr.cleanupAll()
  assert.equal(mgr.count(), 0)
})
