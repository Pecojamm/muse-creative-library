const fs = require('fs')
const path = 'G:\\Muse\\resources\\app\\dist\\assets\\index-BED1FoNT.js'
let s = fs.readFileSync(path, 'utf8')

const utilFn = `(function(){const __museExtractFirstUrl=function(t){if(typeof t!=='string')return null;const c=t.replace(/\\u200B/g,'').replace(/\\r?\\n/g,' ');const m=c.match(/https?:\\/\\/[^\\s\\u3000\\u3001-\\u3003\\uff0c\\uff01\\uff1f\\uff1b\\uff1a\\u201c\\u201d\\u2018\\u2019\\uff08\\uff09\\u3010\\u3011\\u300a\\u300b\\u3008\\u3009]+/i);if(!m)return null;let u=m[0];u=u.replace(/[.,;:!?)+\\\]}$]+$/,'');return u||null;};window.__museExtractFirstUrl=__museExtractFirstUrl;})();`

const marker = '(function(){const t=document.createElement("link").relList'
if (s.indexOf(utilFn) === -1) {
  s = s.replace(marker, utilFn + marker)
}

// ItemPassport: detail panel
const ipLinkOld = 'placeholder:"https://…",onInput:j[6]||(j[6]=I=>T({url:I.target.value})),onPaste:j[10]||(j[10]=I=>{const u=window.__museExtractFirstUrl(I.clipboardData.getData("text"));u&&(I.preventDefault(),T({url:u}))})},null,40,Ld)'
const ipLinkNew = 'placeholder:"https://…",onInput:j[6]||(j[6]=I=>T({url:I.target.value})),onPaste:j[10]||(j[10]=I=>{const t=(I.clipboardData.getData("text")||"").trim();if(/^https?:\\/\\//i.test(t))return;const u=window.__museExtractFirstUrl(t);u&&(I.preventDefault(),T({url:u}))})},null,40,Ld)'
if (s.indexOf(ipLinkOld) !== -1) {
  s = s.replace(ipLinkOld, ipLinkNew)
}

const ipSrcOld = 'placeholder:"图片 / 视频 URL",onInput:j[8]||(j[8]=I=>T({src:I.target.value})),onPaste:j[11]||(j[11]=I=>{const u=window.__museExtractFirstUrl(I.clipboardData.getData("text"));u&&(I.preventDefault(),T({src:u}))})},null,40,Rd)'
const ipSrcNew = 'placeholder:"图片 / 视频 URL",onInput:j[8]||(j[8]=I=>T({src:I.target.value})),onPaste:j[11]||(j[11]=I=>{const t=(I.clipboardData.getData("text")||"").trim();if(/^https?:\\/\\//i.test(t))return;const u=window.__museExtractFirstUrl(t);u&&(I.preventDefault(),T({src:u}))})},null,40,Rd)'
if (s.indexOf(ipSrcOld) !== -1) {
  s = s.replace(ipSrcOld, ipSrcNew)
}

// AddWizard: 入库向导
const awLinkOld = 'placeholder:"https://…",onInput:Q[3]||(Q[3]=J=>b({url:J.target.value})),onPaste:Q[14]||(Q[14]=J=>{const u=window.__museExtractFirstUrl(J.clipboardData.getData("text"));u&&(J.preventDefault(),b({url:u}))})},null,40,$v)'
const awLinkNew = 'placeholder:"https://…",onInput:Q[3]||(Q[3]=J=>b({url:J.target.value})),onPaste:Q[14]||(Q[14]=J=>{const t=(J.clipboardData.getData("text")||"").trim();if(/^https?:\\/\\//i.test(t))return;const u=window.__museExtractFirstUrl(t);u&&(J.preventDefault(),b({url:u}))})},null,40,$v)'
if (s.indexOf(awLinkOld) !== -1) {
  s = s.replace(awLinkOld, awLinkNew)
}

const awSrcOld = 'placeholder:"图片 / 视频 URL",onInput:Q[5]||(Q[5]=J=>b({src:J.target.value})),onPaste:Q[15]||(Q[15]=J=>{const u=window.__museExtractFirstUrl(J.clipboardData.getData("text"));u&&(J.preventDefault(),b({src:u}))})},null,40,Sv)'
const awSrcNew = 'placeholder:"图片 / 视频 URL",onInput:Q[5]||(Q[5]=J=>b({src:J.target.value})),onPaste:Q[15]||(Q[15]=J=>{const t=(J.clipboardData.getData("text")||"").trim();if(/^https?:\\/\\//i.test(t))return;const u=window.__museExtractFirstUrl(t);u&&(J.preventDefault(),b({src:u}))})},null,40,Sv)'
if (s.indexOf(awSrcOld) !== -1) {
  s = s.replace(awSrcOld, awSrcNew)
}

fs.writeFileSync(path, s, 'utf8')
console.log('patched', path)
