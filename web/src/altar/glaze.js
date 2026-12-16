// Đổi cả bộ ban thờ sang dòng men khác (hàm thuần, kiểm thử ở server/test/altar-glaze.test.js).
// Các dòng men đặt tên sản phẩm khác nhau (lam "Bát hương rồng kĩ", hoàng thổ "Bát hương rồng/sen", rạn "Bát hương"),
// nên ghép theo tên trùng trước, không có thì theo loại sản phẩm + kích thước (đánh dấu "gần đúng"); không đoán kích thước.
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/đ/g, 'd').replace(/[ø⌀∅]/g, 'd').replace(/\s+/g, ' ').trim();

// "S1 (H35)" và "H35" là một cỡ: ưu tiên chiều cao, không có thì cả chuỗi
const sizeKey = (s) => { const n = norm(s); return /\bh ?(\d+)/.exec(n)?.[0].replace(' ', '') || n.replace(/ /g, ''); };

const KINDS = [
  [/^chan bat huong|^de( su)? bat huong/, () => ['de-bat-huong']],
  [/^bat huong/, () => ['bat-huong']],
  [/^de su loc binh/, () => ['de-loc-binh']],
  [/^chan de (.+)/, (m) => [`chan-de ${m[1]}`]],
  [/^mam bong/, () => ['mam-bong']],
  [/^lo luon\/lo loc binh/, () => ['lo-luon', 'loc-binh']],
  [/^lo luon/, () => ['lo-luon']],
  [/^lo hue/, () => ['lo-hue']],
  [/^(lo )?loc binh/, () => ['loc-binh']],
  [/^choe/, () => ['choe']],
  [/^bo nam (\d)/, (m) => [`bo-nam-${m[1]}`]],
  [/^nam /, () => ['nam-ruou']],
  [/^ong huong/, () => ['ong-huong']],
  [/phat thu/, () => ['phat-thu']],
  [/^den /, () => ['den']],
  [/^bat (tra )?sam.*kem de/, () => ['bat-sam-de']],
  [/^bat (tra )?sam/, () => ['bat-sam']],
  [/^chen (k[iy]|tho)/, () => ['chen-tho']],
  [/^k[iy] .*?([35])/, (m) => [`ky-${/cong/.test(m.input) ? 'cong' : 'ngai'}-${m[1]}`]],
  [/^bo (am|tra)\D*([35])/, (m) => [`bo-tra-${m[2]}`]],
  [/^dia (bo )?tra/, (m) => [`dia-tra${/[35]/.exec(m.input)?.[0] || ''}`]],
  [/^khay trau\/chan nen/, () => ['khay-trau', 'chan-nen']],
  [/^(khay|dia) trau/, () => ['khay-trau']],
  [/^chan nen/, () => ['chan-nen']],
  [/^bat (com|cung)/, () => ['bat-com']],
  [/^bat (dung )?ga/, () => ['bat-ga']],
  [/mat troi|\bhmt\b/, () => ['mam-mat-troi']],
];
function kinds(name) {
  const n = norm(name);
  for (const [rx, f] of KINDS) { const m = rx.exec(n); if (m) return f(m); }
  return [n];
}

const words = (s) => new Set(norm(s).split(/[^a-z0-9]+/).filter(Boolean));
function score(a, b) {
  const x = words(a.name); const y = words(b.name);
  const same = [...x].filter((w) => y.has(w)).length;
  return same / (x.size + y.size - same || 1) + (norm(a.pattern) === norm(b.pattern) ? 0.01 : 0);
}

// Sản phẩm của dòng men `glaze` tương ứng với `src`: {p, exact} hoặc null. products đã xếp theo thứ tự bảng giá.
export function findInGlaze(src, glaze, products) {
  const pool = products.filter((p) => p.glaze === glaze && p.active !== false && sizeKey(p.size) === sizeKey(src.size));
  const best = (list) => list.reduce((a, b) => (!a || score(src, b) > score(src, a) ? b : a), null);
  const named = best(pool.filter((p) => norm(p.name) === norm(src.name)));
  if (named) return { p: named, exact: true };
  const mine = kinds(src.name);
  const near = best(pool.filter((p) => kinds(p.name).some((k) => mine.includes(k))));
  return near ? { p: near, exact: false } : null;
}

const KEEP = ['code', 'name', 'pattern', 'size', 'glaze', 'unit', 'price', 'manual', 'swapNote'];
const snapshot = (l) => Object.fromEntries(KEEP.filter((k) => l[k] !== undefined).map((k) => [k, l[k]]));

// Trả về danh sách dòng mới (không sửa danh sách cũ), số dòng ghép gần đúng và số dòng dòng men đó không có (giữ nguyên).
// Mỗi dòng nhớ lựa chọn của dòng men vừa rời (alt), nên chuyển qua rồi chuyển lại ra đúng bộ cũ, kể cả giá sửa tay.
export function switchGlaze(items, glaze, products) {
  const byCode = new Map(products.map((p) => [p.code, p]));
  let near = 0; let none = 0;
  const out = items.map((l) => {
    const kept = { ...l }; delete kept.swapNote;
    if (l.glaze === glaze) return kept;
    const alt = { ...l.alt, [l.glaze || '']: snapshot(l) };
    const base = Object.fromEntries(Object.entries(l).filter(([k]) => !KEEP.includes(k)));
    const old = alt[glaze];
    // đã thay tay sang loại sản phẩm khác thì không khôi phục lựa chọn cũ
    if (old && byCode.has(old.code) && kinds(old.name).some((k) => kinds(l.name).includes(k))) {
      if (old.swapNote?.near) near++;
      return { ...base, ...old, price: old.manual ? old.price : byCode.get(old.code).price ?? null, alt };
    }
    const src = byCode.get(l.code) || l;
    const hit = findInGlaze(src, glaze, products);
    if (!hit) { none++; return { ...kept, swapNote: { none: glaze } }; }
    if (!hit.exact) near++;
    const p = hit.p;
    return { ...base, code: p.code, name: p.name, pattern: p.pattern || '', size: p.size || '', glaze: p.glaze || '', unit: p.unit, price: p.price ?? null, alt, ...(hit.exact ? {} : { swapNote: { near: [l.name, l.size].filter(Boolean).join(' ') } }) };
  });
  return { items: out, near, none };
}
