// Tách catalogue Tibhar 2026 (raw.txt = pdftotext -enc UTF-8 -f 3 -l 59) thành catalog.json
const fs=require('fs');
const pages=fs.readFileSync(__dirname+'/raw.txt','utf8').replace(/\r/g,'').split('\f');
const out=[];
pages.forEach((pg,pi)=>{
  const page=pi+3; if(page===30||page===31||page>=58) return;
  const kind=page<=29?'rubber':'blade';
  const paras=pg.split(/\n\s*\n/).map(s=>s.trim()).filter(Boolean);
  let lastEnd=0;
  for(let i=0;i<paras.length;i++){
    if(!/^Speed:/.test(paras[i])) continue;
    // lùi lại tìm tên
    const body=[]; let j=i-1, name='';
    for(;j>=lastEnd;j--){
      const p=paras[j];
      const short=p.length<60 && !/[.!?]$/.test(p) && p.split('\n').length===1;
      if(short){ name=p; break; }
      body.unshift(p);
    }
    const it={kind,page,name:name.replace(/I N F I N I T Y/g,'INFINITY'),desc:body.join('\n').replace(/I N F I N I T Y/g,'INFINITY'),raw:paras[i+1]||''};
    if(kind==='blade'){
      const m=(paras[i+1]||'').match(/^((?:10|\d)[+-]?(?:\/\d[+-]?)?)\s*((?:10|\d)[+-]?(?:\/\d[+-]?)?)\s*(\d{2}) ?±5 g/);
      if(m){it.speed=m[1];it.control=m[2];it.weight=m[3]+' ±5 g';}
      const v=(paras[i+3]||'').replace(/\n/g,' ');
      const m2=v.match(/^(\d\+\d|\d)\s*((?:OFF|ALL|DEF|Off|All)[A-Za-z+\-\/]*?)\s*((?:concave|straight|anatomic).*)$/);
      if(m2){it.plies=m2[1];it.strategy=m2[2].toUpperCase();it.handles=m2[3];} else it.raw2=v;
      lastEnd=i+4;
    } else {
      const v=(paras[i+1]||'').split('\n')[0];
      const m=v.match(/^(\S+)\s+(\S+)\s+(\S+)\s+(.*?)\s+(\d[\d.,–\-\/ ]*°(?:\/\d+°)?)\s*((?:OFF|ALL|DEF)[A-Z+\-\/ ]*?)\s*([a-z].*)$/);
      if(m){[,it.speed,it.control,it.spin,it.sponge,it.hardness,it.strategy,it.colours]=m;it.strategy=it.strategy.trim();}
      lastEnd=i+2;
    }
    out.push(it);
  }
});
fs.writeFileSync(__dirname+'/catalog.json',JSON.stringify(out,null,1));
for(const o of out) console.log(o.page,o.kind[0],'|',o.name,'|',o.kind==='blade'?[o.speed,o.control,o.weight,o.plies,o.strategy,o.handles,o.raw2?'RAW2:'+o.raw2:''].join(' ; '):[o.speed,o.control,o.spin,o.sponge,o.hardness,o.strategy,o.colours].join(' ; '),'|',o.desc.length,(o.speed===undefined?' RAW:'+o.raw:''));
console.log(out.length);
