// Ghép sản phẩm catalogue với tibhar.info và tải ảnh về images/products/tb-<key>-NN.webp
const fs=require('fs'),path=require('path'),sharp=require('sharp');
const cat=require('./catalog.json'),site=require('./site.json');
const key=s=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,'');
const ALIAS={FELIXLEBRUNHYPERCARBONINNER:'FELIXLEBRUNHYPERCARBON',ZODIACLIBRAZAC:'LIBRAZACZODIACSERIES',LEBESSON:'ELEBESSON',VOLCANO:'VOLCANO'};
const pool=site.filter(x=>x.cats.includes('hoelzer')||x.cats.includes('belaege'));
const bySite=Object.fromEntries(pool.map(x=>[key(x.name),x]));
const OUT=path.join(__dirname,'..','..','images','products');
const slug=s=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/\+/g,' plus ').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
(async()=>{
  const miss=[];
  for(const it of cat){
    const names=it.name?it.name.split(/(?=QUANTUM X PRO SOFT (?:BLUE|PINK))/).map(s=>s.trim()):[];
    it.key=slug(it.name||('quantum-x-pro-colours'));
    const k=key(names[0]||''); const s=bySite[ALIAS[k]||k];
    if(!s){miss.push(it.page+':'+it.name);it.images=[];continue;}
    it.site=s.url; it.images=[];
    for(let i=0;i<s.images.length;i++){
      const file=`tb-${it.key}-${String(i+1).padStart(2,'0')}.webp`, dest=path.join(OUT,file);
      if(!fs.existsSync(dest)){
        const r=await fetch(s.images[i],{headers:{'User-Agent':'Mozilla/5.0'}}); if(!r.ok){console.log('ERR',s.images[i],r.status);continue;}
        const buf=Buffer.from(await r.arrayBuffer());
        const img=sharp(buf).rotate(); const m=await img.metadata();
        await img.resize({width:1500,height:1500,fit:'inside',withoutEnlargement:true}).flatten({background:'#fff'}).webp({quality:88}).toFile(dest);
        console.log(file,m.width+'x'+m.height,Math.round(buf.length/1024)+'KB');
      }
      it.images.push('/images/products/'+file);
    }
  }
  fs.writeFileSync(__dirname+'/catalog.json',JSON.stringify(cat,null,1));
  console.log('THIẾU ẢNH:',miss);
  const usedKeys=new Set(cat.filter(c=>c.site).map(c=>c.site));
  console.log('Trên web nhưng không dùng:',pool.filter(x=>!usedKeys.has(x.url)).map(x=>x.name).join(' | '));
})();
