# 把最初版本上传到 GitHub 并标注开发日期

本机当前环境未安装 `git`，也没有 GitHub 登录凭证，因此无法由我直接完成推送。
请在你自己的电脑上按下面任一方式操作，两种方式都会把**最初开发日期 2026-07-20** 明确写进仓库。

## 方式 A：保留真实开发日期（推荐，GitHub 贡献热力图会显示 7/20 起点）

在本目录打开终端（PowerShell 或 Git Bash），逐行执行：

```bash
git init
git add .
git -c user.name="Pecojamm" -c user.email="your-email@example.com" commit `
  --date="2026-07-20T17:10:18+08:00" `
  -m "Initial version: Muse v0.1.0 (development started 2026-07-20)"
git branch -M main
git remote add origin https://github.com/Pecojamm/muse-creative-library.git
git push -u --force origin main
```

PowerShell 中把上面的反引号 `` ` `` 换成同一行书写即可；Git Bash 可直接用反斜杠 `\` 换行。
`--force` 会覆盖仓库里现有的 3 个 README commit，使 7/20 成为仓库的第一个提交。
如果不想覆盖现有历史，把最后一行改为 `git push -u origin main` 前先执行 `git pull --rebase origin main --allow-unrelated-histories`。

`--date` 只影响 author date（GitHub 显示与贡献图采用它）；若也想让 committer date 一致，在 commit 前加：

```bash
$env:GIT_COMMITTER_DATE="2026-07-20T17:10:18+08:00"
```

## 方式 B：网页上传（不装 git，但日期只写在文档里）

1. 打开 https://github.com/Pecojamm/muse-creative-library ，点 **Add file → Upload files**。
2. 把 `muse-initial-v0.1.0-source.zip` 解压，把里面所有文件（含 `INITIAL-VERSION.md`）拖进上传区。
3. 在 Commit changes 的标题里填：`Initial version: Muse v0.1.0 (dev started 2026-07-20)`。
4. 点 **Commit changes**。

网页上传的 commit 时间是操作当天，真实起点以 `INITIAL-VERSION.md` 中的说明为准。

## 日期依据

- `vite.config.js` 时间戳 `2026-07-20 17:10:18` 为全部源码中最早，故定为最初开发日期。
- `muse-current.zip` 生成于 `2026-07-21 16:48`，是最初版本的完整源码存档。
- 版本号 `0.1.0`，description 为「阶段1：数据层与配置」，与本版内容一致。
