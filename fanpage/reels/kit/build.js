// Dựng một reel dọc 1080×1920 (HyperFrames) từ kịch bản JSON.
// node build.js <key> [scripts.json] → ../<key>/ (index.html + assets/)
const fs = require('fs');
const path = require('path');

const KIT = __dirname;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// từ có dấu gạch nối (tỉ số 11-9, tên Yu-bin) không bị ngắt dòng giữa chừng
const keep = h => h.replace(/[^\s<>]+-[^\s<>]+/g, w => `<span class="nw">${w}</span>`);
const br = s => keep(esc(s)).replace(/\n/g, '<br>');
const tx = s => keep(esc(s));

// S: kịch bản; OUT: thư mục dự án; imgDirs: nơi tìm ảnh (ngoài kit/img)
function build(S, OUT, { imgDirs = [] } = {}) {
fs.mkdirSync(path.join(OUT, 'assets', 'fonts'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'assets', 'img'), { recursive: true });
for (const f of fs.readdirSync(path.join(KIT, 'fonts'))) fs.copyFileSync(path.join(KIT, 'fonts', f), path.join(OUT, 'assets', 'fonts', f));
fs.copyFileSync(path.join(KIT, '..', '..', '..', 'vendor', 'gsap.min.js'), path.join(OUT, 'assets', 'gsap.min.js'));
const used = new Set(['logo.png']);
const img = f => { used.add(f); return 'assets/img/' + f; };
const dirs = [...imgDirs, path.join(KIT, 'img')];
const findImg = f => { for (const d of dirs) if (fs.existsSync(path.join(d, f))) return path.join(d, f); throw new Error('Thiếu ảnh ' + f); };

// ---- cảnh ----
// Vùng an toàn Reels: y 288–1248, x 120–888 (dưới y 840 chỉ tới 780)
const T = {
  hook: (s, id) => `
    <div class="kick in" id="${id}-k">${br(s.kicker)}</div>
    <div class="rule ln" id="${id}-r"></div>
    <h1 class="h-xl in" id="${id}-t">${br(s.title)}</h1>
    <div class="pair" id="${id}-p">
      ${(s.imgs || []).map((f, i) => `<div class="rub pop" id="${id}-i${i}"><img src="${img(f)}" alt=""></div>`).join('')}
    </div>`,
  versus: (s, id) => `
    <div class="kick in" id="${id}-k">${br(s.kicker)}</div>
    <div class="rule ln" id="${id}-r"></div>
    <div class="vs" id="${id}-v">
      ${[s.left, s.right].map((x, i) => `<div class="vcard pop" id="${id}-c${i}"><div class="vimg"><img src="${img(x.img)}" alt=""></div><div class="vname">${br(x.name)}</div></div>`).join('<div class="vsx pop" id="' + id + '-x">VS</div>')}
    </div>
    <div class="h-md in" id="${id}-l">${br(s.line)}</div>
    <div class="sub in" id="${id}-s">${br(s.sub)}</div>`,
  duo: (s, id) => `
    <div class="kick in" id="${id}-k">${br(s.kicker)}</div>
    <div class="rule ln" id="${id}-r"></div>
    <div class="rows">
      ${s.rows.map((r, i) => `<div class="row in" id="${id}-w${i}"><div class="rname">${br(r.name)}</div><div class="rtext">${br(r.text)}</div></div>`).join('')}
    </div>
    ${s.note ? `<div class="note in" id="${id}-n">${br(s.note)}</div>` : ''}`,
  meters: (s, id) => `
    <div class="kick in" id="${id}-k">${br(s.kicker)}</div>
    <div class="rule ln" id="${id}-r"></div>
    <div class="legend in" id="${id}-g"><span class="dot a"></span>${br(s.names[0])}<span class="dot b"></span>${br(s.names[1])}</div>
    <div class="meters">
      ${s.rows.map((r, i) => `<div class="meter in" id="${id}-m${i}">
        <div class="mlabel">${br(r[0])}</div>
        <div class="bar"><div class="fill a" id="${id}-a${i}" style="width:${(r[1] / s.max) * 100}%"></div><span class="num" id="${id}-na${i}">0</span></div>
        <div class="bar"><div class="fill b" id="${id}-b${i}" style="width:${(r[2] / s.max) * 100}%"></div><span class="num" id="${id}-nb${i}">0</span></div>
      </div>`).join('')}
    </div>`,
  portrait: (s, id) => `
    ${s.img ? `<div class="photo" id="${id}-ph"><img id="${id}-im" src="${img(s.img)}" alt=""></div>
    <div class="shade"></div>` : ''}
    <div class="kick in onphoto" id="${id}-k">${br(s.kicker)}</div>
    <div class="ptext">
      <h1 class="h-xl in" id="${id}-t">${br(s.title)}</h1>
      <div class="sub strong in" id="${id}-s">${br(s.sub)}</div>
    </div>
    ${s.credit ? `<div class="credit" data-layout-ignore id="${id}-cr">${br(s.credit)}</div>` : ''}`,
  facts: (s, id) => `
    <div class="kick in" id="${id}-k">${br(s.kicker)}</div>
    <div class="rule ln" id="${id}-r"></div>
    ${s.img ? `<div class="fimg pop ${s.contain ? 'contain' : ''}" id="${id}-f"><img src="${img(s.img)}" alt=""></div>` : ''}
    <div class="facts">
      ${s.rows.map((r, i) => `<div class="fact in" id="${id}-q${i}"><span class="fk">${br(r[0])}</span><span class="fv">${br(r[1])}</span></div>`).join('')}
    </div>
    ${s.credit ? `<div class="credit dark" data-layout-ignore id="${id}-cr">${br(s.credit)}</div>` : ''}`,
  score: (s, id) => `
    <div class="kick in" id="${id}-k">${br(s.kicker)}</div>
    <div class="rule ln" id="${id}-r"></div>
    <div class="board pop" id="${id}-b">
      <div class="side in" id="${id}-sa"><div class="pn ${String(s.a).length > 14 ? 'long' : ''}">${br(s.a)}</div><div class="pf">${br(s.aFlag)}</div><div class="ps win" id="${id}-xa">0</div></div>
      <div class="net"></div>
      <div class="side in" id="${id}-sb"><div class="pn ${String(s.b).length > 14 ? 'long' : ''}">${br(s.b)}</div><div class="pf">${br(s.bFlag)}</div><div class="ps" id="${id}-xb">0</div></div>
    </div>
    <div class="note in" id="${id}-n">${br(s.note)}</div>`,
  big: (s, id) => `
    <div class="kick in" id="${id}-k">${br(s.kicker)}</div>
    <div class="rule ln" id="${id}-r"></div>
    <div class="bignum pop" id="${id}-u">${br(s.num)}</div>
    <div class="h-md in" id="${id}-l">${br(s.line)}</div>
    <div class="sub in" id="${id}-s">${br(s.sub)}</div>`,
  outro: (s, id) => `
    <div class="ologo pop" id="${id}-o"><img src="${img('logo.png')}" alt=""></div>
    <div class="h-lg in" id="${id}-q">${br(s.question)}</div>
    <div class="rule ln center" id="${id}-r"></div>
    <div class="sub in" id="${id}-f">Theo dõi Bóng Bàn Việt để xem mỗi ngày một chủ đề</div>`,
};

let t = 0;
const scenes = S.scenes.map((s, i) => {
  const id = 's' + (i + 1);
  const html = `<div class="scene clip ${s.type === 'portrait' && s.img ? 'full' : ''}" id="${id}" data-start="${t.toFixed(2)}" data-duration="${s.dur}" data-track-index="1" data-track-kind="graphics" data-layout-allow-overlap>${T[s.type](s, id)}</div>`;
  const out = { id, s, start: t, html };
  t += s.dur;
  return out;
});
const total = +t.toFixed(2);

// ---- chuyển động ----
const js = [];
for (const { id, s, start, html } of scenes) {
  const end = start + s.dur;
  const a = start + 0.05;
  js.push(`// ${id} ${s.type}`);
  const has = c => new RegExp('class="[^"]*\\b' + c + '\\b').test(html);
  if (has('ln')) js.push(`tl.from("#${id} .ln", { scaleX: 0, duration: 0.45, ease: "power3.out" }, ${a.toFixed(2)});`);
  if (has('in')) js.push(`tl.from("#${id} .in", { y: 48, opacity: 0, duration: 0.5, ease: "power3.out", stagger: 0.12 }, ${(a + 0.08).toFixed(2)});`);
  if (has('pop')) js.push(`tl.from("#${id} .pop", { scale: 0.86, opacity: 0, duration: 0.55, ease: "back.out(1.6)", stagger: 0.14 }, ${(a + 0.15).toFixed(2)});`);
  if (s.type === 'portrait' && s.img) js.push(`tl.fromTo("#${id}-im", { scale: 1.12 }, { scale: 1.0, duration: ${s.dur}, ease: "none" }, ${start.toFixed(2)});`);
  if (s.type === 'facts' && s.img) js.push(`tl.fromTo("#${id}-f img", { scale: 1.06 }, { scale: 1.0, duration: ${s.dur}, ease: "none" }, ${start.toFixed(2)});`);
  if (s.type === 'meters') s.rows.forEach((r, i) => {
    const at = (a + 0.5 + i * 0.55).toFixed(2);
    js.push(`tl.from("#${id}-a${i}, #${id}-b${i}", { scaleX: 0, duration: 0.9, ease: "power2.out" }, ${at});`);
    js.push(`count("#${id}-na${i}", ${r[1]}, ${at}); count("#${id}-nb${i}", ${r[2]}, ${at});`);
  });
  if (s.type === 'score') {
    js.push(`count("#${id}-xa", ${s.sa}, ${(a + 0.7).toFixed(2)}, 1.2); count("#${id}-xb", ${s.sb}, ${(a + 0.7).toFixed(2)}, 1.2);`);
    js.push(`tl.fromTo("#${id}-xa", { color: "#ffffff" }, { color: "#FFD23F", duration: 0.3 }, ${(a + 2.0).toFixed(2)});`);
  }
  if (s.type === 'big') js.push(`tl.from("#${id}-u", { rotation: -8, duration: 0.6, ease: "back.out(2)" }, ${(a + 0.15).toFixed(2)});`);
  if (s.type === 'hook' && (s.imgs || []).length) js.push(`tl.to("#${id} .rub", { y: -14, duration: ${(s.dur - 0.6).toFixed(2)}, ease: "sine.inOut", stagger: 0.2 }, ${(a + 0.6).toFixed(2)});`);
  // rời cảnh (trừ cảnh cuối)
  if (id !== scenes[scenes.length - 1].id) js.push(`tl.to("#${id} > *", { opacity: 0, y: -24, duration: 0.25, ease: "power2.in" }, ${(end - 0.3).toFixed(2)});`);
}
// thanh tiến trình trên mặt bàn
js.push(`tl.fromTo("#prog", { scaleX: 0 }, { scaleX: 1, duration: ${total}, ease: "none" }, 0);`);

const css = fs.readFileSync(path.join(KIT, 'reel.css'), 'utf8');
const html = `<!doctype html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=1080, height=1920" />
<script src="assets/gsap.min.js"></script>
<style>
${css}
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="1080" data-height="1920">
  <div id="bg" class="clip" data-start="0" data-duration="${total}" data-track-index="0" data-layout-allow-overflow>
    <div class="table"><div class="tline mid"></div><div class="tline side l"></div><div class="tline side r"></div><div class="tnet"></div></div>
    <div class="glow"></div>
    <div class="brand" data-layout-ignore><img src="assets/img/logo.png" alt=""><span>Bóng Bàn Việt</span></div>
    <div class="progwrap"><div id="prog"></div></div>
  </div>
${scenes.map(x => '  ' + x.html).join('\n')}
</div>
<script>
const tl = gsap.timeline({ paused: true });
function count(sel, to, at, dur) {
  const el = document.querySelector(sel), o = { v: 0 };
  tl.to(o, { v: to, duration: dur || 0.9, ease: "power2.out", onUpdate: () => { el.textContent = Math.round(o.v); } }, at);
}
${js.join('\n')}
window.__timelines["main"] = tl;
</script>
</body>
</html>
`;
fs.writeFileSync(path.join(OUT, 'index.html'), html);
for (const f of used) fs.copyFileSync(findImg(f), path.join(OUT, 'assets', 'img', f));
for (const f of ['hyperframes.json']) fs.copyFileSync(path.join(KIT, f), path.join(OUT, f));
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({ id: path.basename(OUT), name: S.title }, null, 2));
fs.writeFileSync(path.join(OUT, 'caption.txt'), S.caption + '\n');
return { total, scenes: scenes.length, out: OUT };
}

module.exports = { build, KIT };

if (require.main === module) {
  const key = process.argv[2];
  const all = JSON.parse(fs.readFileSync(process.argv[3] || path.join(KIT, 'scripts.json'), 'utf8'));
  if (!all[key]) { console.error('Không có kịch bản: ' + key); process.exit(1); }
  const r = build(all[key], path.join(KIT, '..', key));
  console.log(`${key}: ${r.scenes} cảnh, ${r.total}s → ${r.out}`);
}
