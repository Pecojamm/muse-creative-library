/**
 * Upload generated update metadata together with installers to an existing GitHub Release.
 * Usage: node scripts/publish-update-assets.cjs [version]
 * Credentials come from GITHUB_TOKEN or the existing Git Credential Manager.
 */
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const repository = 'Pecojamm/muse-creative-library'
const root = path.resolve(__dirname, '..')
const pkg = require('../package.json')
const version = process.argv[2] || pkg.version
const tag = version.startsWith('v') ? version : `v${version}`
const bareVersion = version.replace(/^v/, '')
const files = [
  { file: `Muse Setup ${bareVersion}.exe`, required: true },
  { file: `Muse Setup ${bareVersion}.exe.blockmap`, required: true },
  { file: 'latest.yml', required: true },
  { file: `Muse-${bareVersion}-universal.dmg`, required: false },
  { file: `Muse-${bareVersion}-universal.dmg.blockmap`, required: false },
  { file: 'latest-mac.yml', required: false }
].map((item) => ({ ...item, path: path.join(root, 'release', item.file) }))

function token() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN
  const result = spawnSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    encoding: 'utf8'
  })
  const match = result.stdout?.match(/^password=(.+)$/m)
  if (result.status !== 0 || !match) throw new Error('无法获取 GitHub 凭据，请设置 GITHUB_TOKEN 或先登录 Git。')
  return match[1].trim()
}

async function request(url, options = {}) {
  const response = await fetch(url, options)
  const data = await response.json()
  if (!response.ok) throw new Error(`${response.status}: ${data.message || 'GitHub 请求失败'}`)
  return data
}

async function main() {
  for (const item of files) {
    if (item.required && !fs.existsSync(item.path)) {
      throw new Error(`缺少必需的更新附件：release/${item.file}。请先运行 npm run electron:dist。`)
    }
  }
  const headers = {
    Authorization: `Bearer ${token()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Muse-Update-Publisher'
  }
  const release = await request(`https://api.github.com/repos/${repository}/releases/tags/${encodeURIComponent(tag)}`, { headers })
  const existing = await request(`https://api.github.com/repos/${repository}/releases/${release.id}/assets?per_page=100`, { headers })
  const uploads = files.filter((item) => fs.existsSync(item.path))
  for (const item of uploads) {
    const previous = existing.find((asset) => asset.name === item.file)
    if (previous) {
      await request(`https://api.github.com/repos/${repository}/releases/assets/${previous.id}`, { method: 'DELETE', headers })
    }
    const uploadUrl = release.upload_url.replace('{?name,label}', '') + '?name=' + encodeURIComponent(item.file)
    const asset = await request(uploadUrl, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/octet-stream' },
      body: fs.readFileSync(item.path)
    })
    if (asset.state !== 'uploaded') throw new Error(`${item.file} 尚未上传完成，状态：${asset.state}`)
    console.log(`已上传：${asset.name} (${asset.size} 字节)`)
  }
  console.log(`更新附件已发布：${release.html_url}`)
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
