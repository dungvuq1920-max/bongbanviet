/* Mô tả sản phẩm: chữ thường có tiêu đề/gạch đầu dòng → HTML.
 * Dùng chung cho trình duyệt (js/product.js) và máy chủ (seo-pages.js) để hai nơi luôn ra cùng một kết quả. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.BBV_DESC = make();
})(this, function () {
  'use strict';
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  return function formatDesc(text) {
    var t = String(text || '');
    if (/<\s*(p|ul|ol|h\d|br)\b/i.test(t)) t = t.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '');
    var lines = t.split(/\r?\n/).map(function (l) { return l.trim(); });
    var out = [], list = null;
    function close() { if (list) { out.push('<ul>' + list.join('') + '</ul>'); list = null; } }
    lines.forEach(function (l) {
      if (!l) { close(); return; }
      var bullet = l.match(/^(?:[•*\-–]|\d+[.)])\s+(.*)$/);
      if (bullet) { (list = list || []).push('<li>' + esc(bullet[1]) + '</li>'); return; }
      close();
      var letters = l.replace(/[^\p{L}]/gu, '');
      var isHead = /:$/.test(l) && l.length < 90 || (letters.length > 6 && letters === letters.toUpperCase() && l.length < 90);
      if (isHead) {
        var h = l.replace(/:$/, '');
        if (letters === letters.toUpperCase()) h = h.toLowerCase().replace(/(^|\s)(\p{L})/u, function (m, s, c) { return s + c.toUpperCase(); });
        out.push('<h3>' + esc(h) + '</h3>');
      } else out.push('<p>' + esc(l) + '</p>');
    });
    close();
    return out.join('');
  };
});
