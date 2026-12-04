#!/usr/bin/env node
/* Kéo dữ liệu công khai (sản phẩm, combo, bài viết, danh mục, hãng, banner) từ bongbanviet.com về DB local.
 * Mặc định chỉ in thống kê. Thêm --apply để ghi (DB được sao lưu trước khi ghi).
 *   node scripts/pull-production.js            # xem trước
 *   node scripts/pull-production.js --apply    # ghi vào DB local
 * Không đụng tới: đơn hàng, mật khẩu admin, phiên đăng nhập, chatbot, bảng giá.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const SITE = (process.env.PUBLIC_SITE_URL || 'https://bongbanviet.com').replace(/\/+$/, '');
const DB_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'db');
const DB_FILE = path.join(DB_DIR, 'bongbanviet.db');
const APPLY = process.argv.includes('--apply');

async function get(p) {
  const r = await fetch(SITE + p, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
  return r.json();
}
const local = (s) => (typeof s === 'string' && s.startsWith(SITE + '/images/')) ? s.slice(SITE.length) : s;
const J = (v, fb) => JSON.stringify(v ?? fb);

(async () => {
  if (!fs.existsSync(DB_FILE)) throw new Error('Không thấy DB local: ' + DB_FILE);
  const [products, combos, articles, categories, brands, settings] = await Promise.all([
    get('/api/products?limit=500'), get('/api/combos'), get('/api/articles?limit=1000'), get('/api/categories'), get('/api/brands'), get('/api/settings').catch(() => ({})),
  ]);
  const db = new Database(DB_FILE);
  // Combo được seed riêng ở mỗi môi trường nên id khác nhau: ghép theo slug, giữ id local.
  for (const c of combos) { const row = db.prepare('SELECT id FROM combos WHERE slug=?').get(c.slug); if (row) c.id = row.id; }
  const has = (t, id) => !!db.prepare(`SELECT 1 FROM ${t} WHERE id=?`).get(id);
  const stat = (rows, t) => ({ total: rows.length, update: rows.filter(r => has(t, r.id)).length, insert: rows.filter(r => !has(t, r.id)).length });
  console.log('Nguồn:', SITE);
  console.log('Sản phẩm:', stat(products, 'products'));
  console.log('Combo   :', stat(combos, 'combos'));
  console.log('Bài viết:', stat(articles, 'articles'));
  console.log('Danh mục:', categories.length, '· Hãng:', brands.length, '· Banner:', Object.keys(settings).filter(k => /^banner_|^home_/.test(k)).length);
  const localOnly = db.prepare('SELECT id, name FROM products').all().filter(r => !products.some(p => p.id === r.id));
  if (localOnly.length) console.log(`Chỉ có ở local (giữ nguyên, không xoá): ${localOnly.length}`, localOnly.slice(0, 5).map(r => r.name));
  if (!APPLY) { console.log('\nChưa ghi gì. Chạy lại với --apply để cập nhật DB local.'); return; }

  const backup = DB_FILE.replace(/\.db$/, `.backup-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  await db.backup(backup);
  console.log('Đã sao lưu:', backup);

  const upP = db.prepare(`INSERT INTO products (id, slug, name, category_slug, brand_slug, gear_subcategory, description, specs, images, featured, condition, badge, sort_order, price, in_stock, variants, created_at, updated_at)
    VALUES (@id,@slug,@name,@category_slug,@brand_slug,@gear_subcategory,@description,@specs,@images,@featured,@condition,@badge,@sort_order,@price,@in_stock,@variants,@created_at,@updated_at)
    ON CONFLICT(id) DO UPDATE SET slug=excluded.slug, name=excluded.name, category_slug=excluded.category_slug, brand_slug=excluded.brand_slug, gear_subcategory=excluded.gear_subcategory,
      description=excluded.description, specs=excluded.specs, images=excluded.images, featured=excluded.featured, condition=excluded.condition, badge=excluded.badge,
      sort_order=excluded.sort_order, price=excluded.price, in_stock=excluded.in_stock, variants=excluded.variants, updated_at=excluded.updated_at`);
  const upC = db.prepare(`INSERT INTO combos (id, slug, name, level, blade, rubber_fh, rubber_bh, description, images, badge, sort_order, price, in_stock)
    VALUES (@id,@slug,@name,@level,@blade,@rubber_fh,@rubber_bh,@description,@images,@badge,@sort_order,@price,@in_stock)
    ON CONFLICT(id) DO UPDATE SET slug=excluded.slug, name=excluded.name, level=excluded.level, blade=excluded.blade, rubber_fh=excluded.rubber_fh, rubber_bh=excluded.rubber_bh,
      description=excluded.description, images=excluded.images, badge=excluded.badge, sort_order=excluded.sort_order, price=excluded.price, in_stock=excluded.in_stock`);
  const upA = db.prepare(`INSERT INTO articles (id, slug, title, excerpt, content, cover_image, category, tags, published_at)
    VALUES (@id,@slug,@title,@excerpt,@content,@cover_image,@category,@tags,@published_at)
    ON CONFLICT(id) DO UPDATE SET slug=excluded.slug, title=excluded.title, excerpt=excluded.excerpt, content=excluded.content, cover_image=excluded.cover_image,
      category=excluded.category, tags=excluded.tags, published_at=excluded.published_at`);
  const upS = db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`);

  db.transaction(() => {
    for (const p of products) upP.run({
      id: p.id, slug: p.slug, name: p.name, category_slug: p.category_slug, brand_slug: p.brand_slug || null, gear_subcategory: p.gear_subcategory || null,
      description: p.description || '', specs: J(p.specs, {}), images: J((p.images || []).map(local), []), featured: p.featured ? 1 : 0, condition: p.condition || 'new',
      badge: p.badge || null, sort_order: Number(p.sort_order) || 0, price: p.price || '', in_stock: p.in_stock ? 1 : 0,
      variants: J((p.variants || []).map(v => (v && v.image ? { ...v, image: local(v.image) } : v)), []), created_at: p.created_at || null, updated_at: p.updated_at || null,
    });
    for (const c of combos) upC.run({
      id: c.id, slug: c.slug, name: c.name, level: c.level || 'beginner', blade: c.blade || '', rubber_fh: c.rubber_fh || '', rubber_bh: c.rubber_bh || '',
      description: c.description || '', images: J((c.images || []).map(local), []), badge: c.badge || null, sort_order: Number(c.sort_order) || 0, price: c.price || '', in_stock: c.in_stock ? 1 : 0,
    });
    for (const a of articles) upA.run({
      id: a.id, slug: a.slug, title: a.title, excerpt: a.excerpt || '', content: a.content || '', cover_image: local(a.cover_image || ''), category: a.category || 'kien-thuc',
      tags: J(a.tags, []), published_at: a.published_at || null,
    });
    for (const [k, v] of Object.entries(settings)) if (/^banner_|^home_/.test(k) && typeof v === 'string') upS.run(k, local(v));
  })();
  console.log('Đã cập nhật DB local. Khởi động lại server để chatbot đồng bộ kho tri thức.');
})().catch((e) => { console.error('Lỗi:', e.message); process.exit(1); });
