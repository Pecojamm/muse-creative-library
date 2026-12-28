const fs = require('fs')
const s = fs.readFileSync('G:\\Muse\\resources\\app\\dist\\assets\\index-BED1FoNT.js', 'utf8')
const t = 'placeholder:"图片 / 视频 URL"'
const idx = s.lastIndexOf(t)
console.log(s.substring(idx - 500, idx + 1200))
