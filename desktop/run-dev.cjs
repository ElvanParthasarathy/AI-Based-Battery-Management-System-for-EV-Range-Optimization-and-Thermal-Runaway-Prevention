const { spawn } = require('node:child_process')
const fs = require('node:fs')
const { join, resolve } = require('node:path')

const root = resolve(__dirname, '..')
const installedDev = join(process.env.LOCALAPPDATA || '', 'Programs', 'ESP32 BMS Lab Dev', 'BMS Lab Dev.exe')
const env = { ...process.env, BMS_DEV_WORKSPACE: root }
delete env.ELECTRON_RUN_AS_NODE

let cmd, args
if (fs.existsSync(installedDev)) {
  cmd = installedDev
  args = []
} else {
  const localElectron = join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
  cmd = fs.existsSync(localElectron) ? localElectron : 'electron'
  args = [join(__dirname, 'main.cjs')]
}

const child = spawn(cmd, args, { cwd: root, env, stdio: 'inherit' })
child.on('exit', code => process.exit(code ?? 0))
