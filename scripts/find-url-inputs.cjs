const fs = require('fs')
const s = fs.readFileSync('G:\\Muse\\resources\\app\\dist\\assets\\index-BED1FoNT.js', 'utf8')
const targets = ['https://…', '图片 / 视频 URL', '从剪贴板粘贴']
targets.forEach((t) => {
  const i = s.indexOf(t)
  console.log('\n---', t, 'index=', i, '---')
  if (i >= 0) console.log(s.substring(i - 200, i + 400))
})
