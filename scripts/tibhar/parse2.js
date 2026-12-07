// Bổ sung thông số từ bản -layout (giữ được dấu +/-) vào catalog.json
const fs=require('fs');
const cat=require('./catalog.json');
const pages=fs.readFileSync(__dirname+'/layout.txt','utf8').replace(/\r/g,'').split('\f');
const norm=s=>s.replace(/I N F I N I T Y/g,'INFINITY').toUpperCase();
const LABELS=['Speed','Control','Spin','Sponge','Sp. hardness','Strategy','Colours','Weight','Plies','Handles','Handle'];
const labRe=new RegExp('('+LABELS.map(l=>l.replace('.','\.')).join('|')+'):','g');
const problems=[];
pages.forEach((pg,pi)=>{
  const page=pi+3, items=cat.filter(c=>c.page===page); if(!items.length) return;
  const lines=pg.split('\n');
  const speeds=[]; lines.forEach((ln,L)=>{let m;const re=/Speed:/g;while((m=re.exec(ln)))speeds.push({L,C:m.index});});
  // vị trí tên
  const namePos=items.map(it=>{let best=null;lines.forEach((ln,L)=>{const i=norm(ln).indexOf(it.name.toUpperCase());if(i>=0&&it.name){const after=norm(ln).slice(i+it.name.length);if(/^\s{2,}|^\s*$/.test(after)&&(!best))best={L,C:ln.length-norm(ln).length+i};}});return best;});
  const used=new Set();
  speeds.forEach(sp=>{
    // tên gần nhất phía trên, cùng cột
    let bi=-1,bd=1e9;
    items.forEach((it,i)=>{const np=namePos[i];if(!np||np.L>=sp.L||used.has(i))return;const d=(sp.L-np.L)+Math.abs(np.C-sp.C)*3;if(d<bd){bd=d;bi=i;}});
    if(bi<0){ bi=items.findIndex((it,i)=>!used.has(i)&&!namePos[i]); }
    if(bi<0){problems.push(page+': speed block không có tên');return;}
    used.add(bi);const it=items[bi];
    const right=speeds.filter(o=>o!==sp&&Math.abs(o.L-sp.L)<9&&o.C>sp.C+25).map(o=>o.C).sort((a,b)=>a-b)[0];
    const left=sp.C-2;
    const f={};let last=null;
    for(let L=sp.L;L<Math.min(lines.length,sp.L+10);L++){
      if(L>sp.L&&speeds.some(o=>o.L===L&&Math.abs(o.C-sp.C)<10))break;
      const seg=(lines[L]||'').slice(Math.max(0,left),right?right-1:undefined);
      if(!seg.trim()){ if(L>sp.L+1&&Object.keys(f).length>=5)break; continue;}
      const ms=[...seg.matchAll(labRe)];
      if(!ms.length){ if(last&&/^(Handles?|Sponge|Colours)$/.test(last))f[last]+=' '+seg.trim(); else if(L>sp.L)break; continue;}
      ms.forEach((m,k)=>{const v=seg.slice(m.index+m[0].length,k+1<ms.length?ms[k+1].index:undefined).trim();f[m[1]]=v;last=m[1];});
    }
    it.L=f;
  });
  items.forEach((it,i)=>{if(!it.L)problems.push(page+': '+it.name+' không khớp');});
});
for(const it of cat){const f=it.L||{};
  console.log(it.page,'|',it.name,'|',it.kind==='blade'?[f.Speed,f.Control,f.Weight,f.Plies,f.Strategy,f.Handles||f.Handle].join(' ; '):[f.Speed,f.Control,f.Spin,f.Sponge,f['Sp. hardness'],f.Strategy,f.Colours].join(' ; '));}
console.log(problems);
fs.writeFileSync(__dirname+'/catalog.json',JSON.stringify(cat,null,1));
