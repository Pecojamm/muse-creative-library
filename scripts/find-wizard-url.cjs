const fs = require('fs')
const s = fs.readFileSync('G:\\Muse\\resources\\app\\dist\\assets\\index-BED1FoNT.js', 'utf8')
const t1 = 'placeholder:"https://…"'
const t2 = 'placeholder:"图片 / 视频 URL"'
const c1 = (s.match(new RegExp(t1.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length
const c2 = (s.match(new RegExp(t2.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length
console.log('t1 count', c1)
console.log('t2 count', c2)

const i1 = s.indexOf(t1)
const i2 = s.lastIndexOf(t2)
if (i2 >= 0) {
  console.log('\n--- last t2 context ---')
  console.log(s.substring(i2 - 300, i2 + 500))
}
