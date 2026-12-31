// Diễn giải dòng bảng lương + in thẻ lương A5 (Nhân viên › Bảng lương và Chấm công của tôi › Phiếu lương)
import { money, qty as fq, dmy } from './format.js';

export const partsText = (parts) => (parts || []).map((x) => `${dmy(x.from).slice(0, 5)}–${dmy(x.to).slice(0, 5)}: ${fq(x.share)}% × ${money(x.fund)}`).join('; ');

export const breakdownText = (b) => [
  ...(b.type === 'gio'
    ? [`${fq(b.hours ?? 0)} giờ × ${money(b.hourly)}`, b.live_day_hours || b.live_night_hours ? `live trưa ${fq(b.live_day_hours)} giờ, tối ${fq(b.live_night_hours)} giờ` : '',
      b.page_base ? `fanpage ${money(b.page_base)}${b.page_off ? ` + ${b.page_off_days} ngày nghỉ trực page ${money(b.page_off)}` : ''}` : '']
    : [`${fq(b.days ?? 0)} ngày công${b.half_days ? ` (${b.half_days} nửa ngày)` : ''} / ${b.std_days}`,
      b.leave_days ? `${b.leave_days} ngày nghỉ có lương` : '', b.absent_days ? `${b.absent_days} ngày nghỉ không lương` : '']),
  b.rate_parts ? `đổi lương: ${b.rate_parts.map((x) => `${dmy(x.from).slice(0, 5)}–${dmy(x.to).slice(0, 5)} mức ${money(x.rate)} = ${money(x.base)}`).join('; ')}` : '',
  b.share_parts ? `hoa hồng ${partsText(b.share_parts)} (quỹ ${money(b.fund_paid)}, doanh thu chung ${money(b.revenue)})` : (b.share ?? b.revenue_pct) ? `hoa hồng ${fq(b.share ?? b.revenue_pct)}% × quỹ ${money(b.fund_paid ?? b.revenue)} (doanh thu chung${b.rev_to ? ` đến ${dmy(b.rev_to)}` : ''} ${money(b.revenue)})` : '',
  b.late_days ? `đi muộn ${b.late_days} lần (quỹ trà sữa ${money(b.milk_fund)}, không trừ lương)` : '',
  b.ot_hours ? `làm thêm ${fq(b.ot_hours)} giờ × ${money(b.ot_rate)} × 1,5` : '',
  b.lunch_amount ? `ăn trưa ${b.lunch_days} ngày` : '', b.adjust_note ? `ghi chú: ${b.adjust_note}` : '',
].filter(Boolean).join(' · ');

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DED = { ung_truoc: 'Ứng trước', khau_tru: 'Khoản trừ' };

// l: dòng bảng lương (base, ot, bonus, commission, allowance, deduction, adjust, reward, spend, total, paid, unpaid, breakdown)
// sheet: { code, name, period_from, period_to, status }; who: { name, code }
export function printPayslip(l, sheet, who, { shop = '' } = {}) {
  const b = l.breakdown || {};
  const gio = b.type === 'gio';
  const rows = [
    ['Lương chính', l.base, gio ? `${fq(b.hours ?? 0)} giờ × ${money(b.hourly)} đ`
      : `${fq(b.days ?? 0)} / ${b.std_days ?? ''} công${b.leave_days ? ` (gồm ${b.leave_days} ngày nghỉ có lương)` : ''}${b.absent_days ? ` · ${b.absent_days} ngày nghỉ không lương` : ''}`, true],
    ['Live', l.ot, b.live_day_hours || b.live_night_hours ? `trưa ${fq(b.live_day_hours)} giờ · tối ${fq(b.live_night_hours)} giờ` : '', l.ot],
    ['Làm thêm giờ', l.bonus, b.ot_hours ? `${fq(b.ot_hours)} giờ × ${money(b.ot_rate)} đ × 1,5` : '', l.bonus],
    ['Hoa hồng', l.commission, b.share_parts ? partsText(b.share_parts) : (b.share ?? b.revenue_pct) ? `${fq(b.share ?? b.revenue_pct)}% × quỹ ${money(b.fund_paid ?? b.revenue)} đ` : '', l.commission],
    ['Phụ cấp', l.allowance, [b.lunch_amount ? `ăn trưa ${b.lunch_days} ngày: ${money(b.lunch_amount)} đ` : '', b.page_base ? `fanpage ${money(b.page_base)} đ` : ''].filter(Boolean).join(' · '), l.allowance],
    ...(b.rewards?.length ? b.rewards.map((x) => [`Thưởng ${dmy(x.reward_date)}`, x.amount, x.note, true]) : [['Thưởng', l.reward, '', l.reward]]),
    ...(b.spends?.length ? b.spends.map((x) => [`Chi trước ${dmy(x.spend_date)}`, x.amount, x.note, true]) : [['Chi trước', l.spend, '', l.spend]]),
    ['Cộng / trừ thêm', l.adjust, b.adjust_note, l.adjust],
    ...(b.deductions?.length ? b.deductions.map((d) => [`${DED[d.kind] || 'Khoản trừ'} ${dmy(d.ded_date)}`, -d.amount, d.note, true]) : [['Ứng trước / khoản trừ', -l.deduction, '', l.deduction]]),
  ].filter((r) => r[3]);
  const chot = sheet.status === 'chot';
  return printCard({
    shop, who, rows, total: l.total, title: `${who.name} ${sheet.code || ''}`,
    period: `${esc(sheet.name || '')}<br>Kỳ ${dmy(sheet.period_from)} – ${dmy(sheet.period_to)} · ${esc(sheet.code || '')}`,
    extra: [chot && l.paid ? ['Đã trả', l.paid] : null, chot && l.unpaid > 0 ? ['Còn cần trả', l.unpaid] : null].filter(Boolean),
    note: sheet.status === 'tam' ? 'Bảng lương đang tạm tính, chưa chốt' : '',
  });
}

// Thẻ lương tạm tính của tháng (khung "Lương tạm tính" ở Bảng chấm công / Chấm công của tôi); rows: [nhãn, số tiền, diễn giải]
export function printPayCard({ rows, total, who, month, from, to }, { shop = '' } = {}) {
  return printCard({
    shop, who, rows, total, title: `${who.name} tháng ${month}`,
    period: `Tháng ${Number(month.slice(5))}/${month.slice(0, 4)}${from && to ? `<br>Từ ${dmy(from)} đến ${dmy(to)}` : ''}`,
    note: 'Lương tạm tính theo chấm công và doanh thu đến ngày in; số chính thức theo bảng lương được chốt.',
  });
}

function printCard({ shop, who, rows, total, title, period, extra = [], note = '' }) {
  const body = rows.map(([lb, v, sub]) => `<tr><td>${esc(lb)}${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</td><td class="n">${money(v)}</td></tr>`).join('');
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Thẻ lương ${esc(title)}</title><style>
    @page { size: A5 portrait; margin: 10mm } * { box-sizing: border-box }
    body { margin: 0; font-family: Arial, sans-serif; font-size: 10.5pt; color: #000 }
    .shop { font-weight: bold; font-size: 11pt; text-transform: uppercase } h1 { font-size: 15pt; text-align: center; margin: 5mm 0 1mm }
    .per { text-align: center; margin-bottom: 4mm } .info { margin-bottom: 3mm }
    table { width: 100%; border-collapse: collapse } td { border-bottom: 1px solid #bbb; padding: 1.6mm 1mm; vertical-align: top }
    td.n { text-align: right; white-space: nowrap; width: 32mm } .sub { font-size: 8.5pt; color: #444 }
    tr.tot td { border-top: 2px solid #000; border-bottom: 2px solid #000; font-weight: bold; font-size: 12pt }
    .pay td { border: 0; font-size: 9.5pt } .tam { text-align: center; font-style: italic; font-size: 9pt; margin-top: 2mm }
    .sign { display: flex; justify-content: space-around; text-align: center; margin-top: 7mm } .sign div { width: 45% } .sign i { display: block; font-size: 8.5pt; margin-bottom: 18mm }
  </style></head><body>
    <div class="shop">${esc(shop)}</div>
    <h1>THẺ LƯƠNG</h1>
    <div class="per">${period}</div>
    <div class="info">Nhân viên: <b>${esc(who.name)}</b>${who.code ? ` (${esc(who.code)})` : ''}</div>
    <table>${body}<tr class="tot"><td>Thực nhận</td><td class="n">${money(total)} đ</td></tr>
      ${extra.map(([lb, v]) => `<tr class="pay"><td>${esc(lb)}</td><td class="n">${money(v)} đ</td></tr>`).join('')}</table>
    ${note ? `<div class="tam">${esc(note)}</div>` : ''}
    <div class="sign"><div><b>Người lập</b><i>(Ký, ghi rõ họ tên)</i></div><div><b>Nhân viên</b><i>(Ký, ghi rõ họ tên)</i></div></div>
    <script>window.onload = () => { window.print(); }</script></body></html>`);
  w.document.close();
  return true;
}
