// The same tool installation and compilation path used by the packaged Windows app.
const { Tools } = require('../desktop/BoardTools.cjs')
const fs = require('node:fs/promises')
const { join } = require('node:path')
const fsSync = require('node:fs')
const { createHash } = require('node:crypto')

const sha = data => createHash('sha256').update(data).digest('hex')

async function writePrebuiltProfile(profile, build, source, halCode) {
  const dest = join(__dirname, 'prebuilt', profile)
  await fs.mkdir(dest, { recursive: true })
  const files = {}
  for (const file of Object.values(build.regions)) {
    const buf = await fs.readFile(file)
    const name = file.split(/[\\/]/).pop()
    await fs.writeFile(join(dest, name), buf)
    files[name] = { size: buf.length, sha256: sha(buf) }
  }
  await fs.writeFile(
    join(dest, 'manifest.json'),
    JSON.stringify(
      {
        profile,
        sketchSha256: sha(source),
        halSha256: profile === 'virtual' ? sha(halCode) : '',
        files
      },
      null,
      2
    )
  )
}

async function main() {
  const source = (await fs.readFile(join(__dirname, 'BMS_Monitor', 'BMS_Monitor.ino'), 'utf8')).replaceAll('\r\n', '\n')
  if (require('../src/monitor.json').sourceHash !== sha(source)) {
    throw Error('Regenerate the virtual sketch after firmware changes')
  }
  let toolsDir = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : ''
  const writePrebuilt = process.argv.includes('--prebuilt')
  if (toolsDir && process.platform === 'win32' && !fsSync.existsSync(toolsDir)) {
    const shortCand = join(process.env.PUBLIC || 'C:\\Users\\Public', '.jbms-t')
    if (fsSync.existsSync(shortCand)) toolsDir = shortCand
  }
  if (toolsDir) {
    const t = new Tools(toolsDir, { log: s => process.stdout.write(s) })
    if (!(await t.available())) await t.install(console.log)
    const prod = await t.compile(source)
    console.log('Classic ESP32 build verified', prod.files)
    if (writePrebuilt) {
      const halPath = join(__dirname, 'virtual', 'bms_qemu_hal.h')
      const halCode = await fs.readFile(halPath, 'utf8')
      const virt = await t.compileVirtual(source, halPath)
      await writePrebuiltProfile('production', prod, source, '')
      await writePrebuiltProfile('virtual', virt, source, halCode)
      console.log('Wrote verified prebuilt firmware profiles (production + virtual)')
    }
  }
}
main().catch(e => {
  console.error(e)
  process.exitCode = 1
})
