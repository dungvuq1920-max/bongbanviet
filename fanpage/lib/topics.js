// Kế hoạch nội dung: 10 mảng đề tài, mỗi mảng có nguồn chính thống, loại dữ kiện cần lấy và cách lấy ảnh thật.
// image: 'link'    → đăng kèm link bài gốc của nguồn chính thống; Facebook tự hiện ảnh của chính nguồn đó (có ghi tên miền)
//        'product' → ảnh sản phẩm thật (kho ảnh cửa hàng / ảnh trên bongbanviet.com)
//        'own'     → ảnh/video thật cửa hàng tự chụp/quay trong Kho media; không có thì dùng link nguồn
// Không bao giờ dùng ảnh do AI tạo hay ảnh tải lại từ báo (bản quyền).

const VN_PRESS = 'thethaovanhoa.vn, vnexpress.net, tuoitre.vn, thanhnien.vn, dantri.com.vn, nhandan.vn, baochinhphu.vn, tienphong.vn, hanoimoi.vn, tdtt.gov.vn (Cục Thể dục thể thao)';
const INTL = 'worldtabletennis.com (WTT), ittf.com (ITTF), olympics.com';
const BRANDS = 'butterfly.tt / butterfly-online.com, tibhar.info / tibhar.com, trang chính thức Yinhe, Unrex (hoachau.vn), Stiga, DHS, Nittaku, Xiom, Donic';

const TOPICS = {
  'ky-thuat': {
    label: 'Kỹ thuật', pillar: 'kien-thuc', image: 'own', weight: 2, days: 60,
    find: 'một kỹ thuật cụ thể (giật, bạt, cắt, giao bóng, bước chân, đỡ giao bóng…): yếu điểm thường gặp ở người chơi phong trào, cách sửa, bài tập',
    sources: `ittf.com (ITTF Education & Coaching), worldtabletennis.com, trang huấn luyện của Butterfly, Table Tennis England, USA Table Tennis; video kênh chính thức WTT/ITTF`,
  },
  'chien-thuat': {
    label: 'Chiến thuật', pillar: 'kien-thuc', image: 'link', weight: 1, days: 60,
    find: 'một mẫu chiến thuật (phối hợp giao bóng – tấn công thứ ba, đánh vào khuỷu tay, đổi nhịp…) minh hoạ bằng một trận/pha bóng có thật của tay vợt hàng đầu',
    sources: `${INTL}, bài phân tích của WTT/ITTF, video chính thức kênh WTT`,
  },
  'lich-su': {
    label: 'Quá trình phát triển', pillar: 'kien-thuc', image: 'link', weight: 1, days: 365,
    find: 'một mốc lịch sử có thật: thay đổi luật (bóng 40mm, bóng nhựa, giao bóng che, 11 điểm), lịch sử dụng cụ (mút, keo tăng lực), các thế hệ tay vợt, lịch sử bóng bàn Việt Nam',
    sources: `ittf.com (History, ITTF Museum), olympics.com, Britannica, ${VN_PRESS}`,
  },
  'tran-kinh-dien': {
    label: 'Trận kinh điển', pillar: 'tin-tuc', image: 'link', weight: 1, days: 365,
    find: 'một trận đấu kinh điển có thật (Olympic, giải vô địch thế giới, WTT, SEA Games có tay vợt Việt Nam): tỷ số từng ván, bước ngoặt, chiến thuật, ý nghĩa',
    sources: `${INTL}, báo cáo trận của ITTF/WTT, video chính thức kênh WTT/ITTF/Olympics; ${VN_PRESS} cho trận có tay vợt Việt Nam`,
  },
  'van-dong-vien': {
    label: 'Vận động viên', pillar: 'tin-tuc', image: 'link', weight: 2, days: 45,
    find: 'hồ sơ một tay vợt (thế giới hoặc Việt Nam): thứ hạng hiện tại, thành tích lớn, lối chơi, dụng cụ đang dùng theo công bố của hãng tài trợ',
    sources: `trang hồ sơ tay vợt và bảng xếp hạng trên worldtabletennis.com / ittf.com, olympics.com, trang hãng tài trợ (${BRANDS}); ${VN_PRESS} cho tay vợt Việt Nam`,
  },
  'giai-trong-nuoc': {
    label: 'Giải trong nước', pillar: 'tin-tuc', image: 'link', weight: 2, days: 10,
    find: 'giải đấu ở Việt Nam sắp diễn ra hoặc vừa kết thúc (giải vô địch quốc gia, giải trẻ, Cúp Hà Nội, giải phong trào lớn, đội tuyển quốc gia): thời gian, địa điểm, kết quả, nhà vô địch',
    sources: `${VN_PRESS}, trang Liên đoàn Bóng bàn Việt Nam, Sở VHTT Hà Nội`,
  },
  'giai-quoc-te': {
    label: 'Giải quốc tế', pillar: 'tin-tuc', image: 'link', weight: 2, days: 7,
    find: 'giải quốc tế đang/sắp/vừa diễn ra (WTT Grand Smash, Champions, Finals, giải vô địch thế giới, châu Á, Đông Nam Á): lịch, kết quả, bất ngờ, kỷ lục',
    sources: `${INTL}, trang ATTU (bóng bàn châu Á), ${VN_PRESS} khi có tay vợt Việt Nam`,
  },
  'dung-cu': {
    label: 'Trang thiết bị thi đấu', pillar: 'kien-thuc', image: 'product', weight: 1, days: 90,
    find: 'kiến thức dụng cụ có căn cứ: quy định ITTF về mặt vợt/cốt/bóng/bàn (danh sách dụng cụ được phép, độ dày mút, màu mặt vợt), cấu tạo cốt (gỗ, carbon), mút Đức/Trung Quốc, cách bảo quản',
    sources: `ittf.com (Equipment, danh sách mặt vợt được phép LARC, bóng & bàn được phép), trang hãng (${BRANDS})`,
  },
  'san-pham-moi': {
    label: 'Sản phẩm mới', pillar: 'tin-tuc', image: 'product', weight: 1, days: 45,
    find: 'sản phẩm mới ra mắt của các hãng (ưu tiên hãng cửa hàng có bán): ngày ra mắt, thông số theo hãng, công nghệ, tay vợt dùng',
    sources: `chỉ trang chính thức của hãng (${BRANDS}) và thông cáo của hãng`,
  },
  'danh-gia': {
    label: 'Đánh giá chi tiết', pillar: 'review', image: 'product', weight: 1, days: 90,
    find: 'đánh giá chi tiết một mặt hàng cửa hàng ĐANG BÁN: thông số theo hãng (tốc độ, độ xoáy, độ cứng, trọng lượng, cấu tạo lớp gỗ), so sánh với sản phẩm cùng phân khúc bằng số liệu hãng công bố, hợp lối chơi nào',
    sources: `trang hãng (${BRANDS}), ittf.com (danh sách được phép); cảm nhận thực tế chỉ lấy từ ghi chú ảnh/video cửa hàng tự quay`,
  },
};

function weightOf(id) {
  const { get } = require('./db');
  const v = Number(get('topic_w_' + id));
  return Number.isFinite(v) && get('topic_w_' + id) !== '' ? v : TOPICS[id].weight;
}

// Chọn các mảng cho đợt nghiên cứu: mảng đang thiếu ý tưởng còn hạn được ưu tiên
function pickForResearch(n = 6) {
  const { db } = require('./db');
  const now = new Date().toISOString();
  const have = Object.fromEntries(db.prepare(`SELECT topic, COUNT(*) n FROM ideas WHERE status='new' AND (expires_at IS NULL OR expires_at > ?) GROUP BY topic`).all(now).map(r => [r.topic, r.n]));
  return Object.keys(TOPICS).filter(id => weightOf(id) > 0)
    .map(id => ({ id, score: weightOf(id) / (1 + (have[id] || 0)) + Math.random() * 0.3 }))
    .sort((a, b) => b.score - a.score).slice(0, n).map(x => x.id);
}

module.exports = { TOPICS, pickForResearch, weightOf };
