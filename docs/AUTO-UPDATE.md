# Muse 自动更新发布指南

## 用户体验

Windows 安装版启动约 4 秒后在后台检查 GitHub 的正式 Release，不检查 Draft / Prerelease。

发现新版本后，软件内弹出版本号和更新日志。点击“下载并更新”后才下载；下载完成时保存当前素材库快照，随后自动关闭旧版、静默覆盖安装并重启。无需手动打开安装包，用户目录与素材资产目录不会被安装过程删除。

“稍后再说”只关闭本次启动的提示。设置 → 关于 Muse → 软件更新可以随时检查。测试版（未安装的开发环境）不检查、不安装更新。

macOS 的自动替换安装要求 Apple Developer ID 签名。当前未签名 DMG 会提示下载新版，不能绕过系统签名校验。

## 发布新版本

1. 提高 `package.json` 的版本号；运行 `npm run verify` 和 `npm run electron:dist`。Windows 脚本默认递增 minor 版本，紧急修复可运行 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-win.ps1 -ReleaseType patch`。
2. 在 GitHub 创建同名正式 Release，例如 `v2.9.1`，填写更新日志并正式发布。
3. 将 Windows、macOS 安装包放入 `release/`，运行：

   ```powershell
   node scripts/publish-update-assets.cjs
   ```

脚本使用本机 Git Credential Manager 的 GitHub 凭据，也可以使用环境变量 `GITHUB_TOKEN`。它只更新指定版本 Release 的附件，不提交当前源码。

Release 的 Assets 只保留以下四项：

- `Muse-Setup-<版本>.exe`
- `latest.yml`
- `Muse-<版本>-universal.dmg`
- `latest-mac.yml`

不上传 blockmap；更新客户端会直接下载完整安装包。发布过程若使用临时构建目录，须将 macOS 产物和清单一并复制回 `release/`，再运行上传脚本。

`latest.yml` 中的版本、文件名和 SHA-512 由 electron-builder 生成，不要手工编辑。发布后再修改附件时，应重新构建完整安装包并重新上传上述整套文件。

## 验证真实更新

先在本地安装旧版本，再发布一个更高版本。启动旧版，观察版本提示、用户点击后的下载百分比和自动重启。确认新版本号、素材、标签及资产目录保持正常。开发版故意不执行更新，不能用来替代这一步。
