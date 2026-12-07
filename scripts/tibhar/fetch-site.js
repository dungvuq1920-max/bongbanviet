// Lấy danh sách sản phẩm + ảnh từ tibhar.info (WooCommerce Store API, công khai)
const fs=require('fs');
(async()=>{const all=[];
for(let p=1;p<=6;p++){const r=await fetch(`https://tibhar.info/wp-json/wc/store/v1/products?per_page=100&page=${p}`,{headers:{'User-Agent':'Mozilla/5.0'}});
 if(!r.ok)break;const a=await r.json();if(!a.length)break;
 for(const x of a)all.push({id:x.id,name:x.name,slug:x.slug,url:x.permalink,cats:(x.categories||[]).map(c=>c.slug),images:(x.images||[]).map(i=>i.src)});}
fs.writeFileSync(__dirname+'/site.json',JSON.stringify(all,null,1));
const cats={};all.forEach(x=>x.cats.forEach(c=>cats[c]=(cats[c]||0)+1));console.log(all.length,cats);})();
