// Chấm công theo tháng (giao diện như app lịch công việc): nhân viên tự chấm trên trang riêng, chủ cửa hàng xem công và lương cả nhóm.
// Lương tháng: chấm theo ngày (đủ công / nửa ngày / nghỉ có phép có lương / nghỉ có phép không lương), không ca, không lịch.
// Lương theo giờ: ghi giờ vào / ra ca chính, giờ live trưa / tối và trực page cả ngày.
// Quyền: nhân viên chỉ thấy và chấm của chính mình (hồ sơ nhân viên gắn với tài khoản đăng nhập), không tự đổi tick ăn trưa;
// người có quyền "Chấm công" thấy và sửa của mọi người; chỉ chủ cửa hàng (Quản lý sổ) thấy lương của người khác.
// Dùng chung bản ghi chấm công với bảng lương: chốt bảng lương thì ngày trong kỳ bị khóa với tất cả mọi người.
import { ctx, fail, one, all, nz, today, json, addDays, addMonths, inList } from '../lib/context.js';
import { requirePerm, can } from './access.js';
import { calcPay, MILK_FEE, WORK_STATUSES, writeTimesheet, removeTimesheet, writeDeduction, removeDeduction, writeSpend, removeSpend, staffSettings, revenueParts, revenueOrders, commissionOf, sharePlan, payPlan } from './staff.js';

// Hồ sơ nhân viên của người đang đăng nhập trong sổ này (nếu có)
export const myEmployee = (b) => one(`select * from employees where book_id = ? and user_id = ? and active = 1 order by created_at limit 1`, b, ctx.uid);
const NOT_LINKED = 'Tài khoản của bạn chưa gắn với hồ sơ nhân viên — nhờ chủ cửa hàng gắn ở Nhân viên › Danh sách nhân viên (ô "Tài khoản đăng nhập")';

// Được ghi chấm công cho nhân viên này không: người quản lý lương (chấm cho mọi người), hoặc chính người đó khi có quyền chấm công của mình
function writer(b, employeeId) {
  requirePerm(b, null);
  if (can(b, 'quan_ly_luong')) return { self: false };
  if (!can(b, 'cham_cong')) fail('Bạn chưa được cấp quyền chấm công — nhờ chủ cửa hàng tick "Chấm công và xem bảng lương của mình"', 403);
  const me = myEmployee(b);
  if (me && me.id === employeeId) return { self: true };
  fail(me ? 'Bạn chỉ chấm công được cho chính mình' : NOT_LINKED, 403);
}

export function att_month(p) {
  const b = p.book_id;
  requirePerm(b, null);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(p.month || '') ? p.month : today().slice(0, 7);
  const from = `${month}-01`;
  const to = addDays(addMonths(from, 1), -1);
  const me = myEmployee(b);
  const owner = can(b, 'quan_ly_luong'); const manage = owner;
  if (!owner && !can(b, 'cham_cong')) fail('Bạn chưa được cấp quyền chấm công', 403);
  // Người quản lý thấy nhân viên đang làm + người đã nghỉ nhưng còn chấm công trong tháng
  const emps = manage
    ? all(`select * from employees e where book_id = ? and (active = 1 or exists (select 1 from timesheets t where t.employee_id = e.id and t.work_date between ? and ?))
      order by active desc, code`, b, from, to)
    : me ? [me] : [];
  const ids = emps.map((e) => e.id);
  const entries = ids.length ? all(`select id, employee_id, work_date, status, note, self_marked, no_lunch, check_in, check_out, hours, ot_hours, late, live, page_duty from timesheets
    where employee_id in ${inList(ids)} and work_date between ? and ? order by work_date`, ...ids, from, to).map((t) => ({ ...t, live: json(t.live, []) })) : [];
  const locks = ids.length ? all(`select l.employee_id, s.period_from, s.period_to, s.code from paysheet_lines l join paysheets s on s.id = l.paysheet_id
    where s.status = 'chot' and s.period_from <= ? and s.period_to >= ? and l.employee_id in ${inList(ids)}`, to, from, ...ids) : [];
  // Các lần nhập doanh thu chung trong tháng: chỉ người quản lý lương thấy chi tiết; nhân viên thấy tổng và phần được chia trong lương tạm tính
  const revenues = owner ? all(`select id, rev_date, amount, note from team_revenues where book_id = ? and rev_date between ? and ? order by rev_date desc, created_at desc`, b, from, to) : [];
  const orders = owner ? revenueOrders(b, from, to) : [];
  const parts = owner || me ? revenueParts(b, from, to) : null;
  const PAY_ONLY = ['rate', 'hourly', 'revenue', 'share', 'fund', 'cap', 'fund_paid', 'capped', 'page_rate', 'page_base', 'page_off', 'page', 'live_day', 'live_night', 'lunch_amount', 'deductions', 'spends', 'ot_rate', 'ot_amount', 'rate_parts'];
  const people = emps.map((e) => {
    const c = calcPay(b, e, from, to);
    const mine = entries.filter((t) => t.employee_id === e.id);
    const showPay = owner || e.id === me?.id;
    const summary = { ...c.detail, rate: undefined, self_count: mine.filter((t) => t.self_marked).length, marked_days: new Set(mine.map((t) => t.work_date)).size };
    if (!showPay) for (const k of PAY_ONLY) summary[k] = null;
    return {
      id: e.id, code: e.code, name: e.name, title: e.title, active: !!e.active, linked: !!e.user_id, is_me: e.id === me?.id, type: c.detail.type,
      // Lương theo giờ: có ô live / trực page khi chấm (không lộ số tiền)
      opts: { live: !!json(e.pay).live, page: !!json(e.pay).page },
      summary,
      pay: showPay ? { type: c.detail.type, rate: c.detail.rate, hourly: c.detail.hourly ?? null, base: c.base, live: c.ot, overtime: c.bonus, commission: c.commission,
        lunch: c.detail.lunch_amount, page: c.detail.page ?? 0, rev_to: json(e.pay).rev_to || null, share_plan: sharePlan(e.pay, from, to), pay_plan: payPlan(e.pay, from, to), deduction: c.deduction, deductions: c.detail.deductions, reward: c.reward, rewards: c.detail.rewards, spend: c.spend, spends: c.detail.spends, total: c.total } : null,
    };
  });
  // Phiếu lương của tháng đang xem (kỳ lương giao với tháng), không lẫn bảng lương tháng khác
  const payslips = me ? all(`select l.id, s.code, s.name, s.period_from, s.period_to, s.status, l.base, l.ot, l.bonus, l.commission, l.allowance, l.deduction, l.adjust, l.reward, l.spend,
      l.total, l.paid, l.unpaid, l.breakdown
    from v_paysheet_lines l join paysheets s on s.id = l.paysheet_id where l.employee_id = ? and s.status <> 'huy' and s.period_from <= ? and s.period_to >= ?
    order by s.period_from desc`, me.id, to, from)
    .map((x) => ({ ...x, breakdown: json(x.breakdown) })) : [];
  const st = staffSettings(b);
  return {
    month, from, to, today: today(), me_id: me?.id || null, can_manage: manage, can_pay: owner,
    linked: !!me, employees: people, entries, locks, revenues, orders, team_revenue: parts?.total ?? null, revenue_parts: owner ? parts : null,
    commission: owner ? commissionOf(b, from, to) : null,
    comm_settings: owner ? st.comm : null,
    payslips, settings: { lunch_rate: st.lunch_rate || 0, std_days: st.std_days, milk_fee: MILK_FEE },
    milk_total: people.reduce((t, e) => t + (e.summary.milk_fund || 0), 0),
  };
}

// Chấm một ngày (bấm ô trên lưới tháng). status 'xoa' = về "Chưa chấm".
export function att_save_day(p) {
  const b = p.book_id;
  const { self } = writer(b, p.employee_id);
  const d = p.work_date;
  const prev = one(`select * from timesheets where employee_id = ? and work_date = ? order by shift_id is not null limit 1`, p.employee_id, d);
  if (p.status === 'xoa') {
    if (prev) removeTimesheet(prev);
    return { removed: !!prev };
  }
  // Nhân viên không tự đổi tick ăn trưa (ảnh hưởng tiền lương): giữ nguyên như quản lý đã chấm; ngày mới mặc định không tick
  const keepLunch = !!prev && WORK_STATUSES.includes(prev.status) && !prev.no_lunch;
  const lunch = self || typeof p.lunch !== 'boolean' ? keepLunch : p.lunch;
  // Giờ làm thêm (ảnh hưởng tiền lương) chỉ người quản lý lương ghi; đi muộn (quỹ trà sữa) nhân viên tự tick
  return writeTimesheet(b, { employee_id: p.employee_id, work_date: d, status: p.status, note: p.note ?? prev?.note ?? null, lunch,
    ot_hours: self ? undefined : p.ot_hours, late: p.late, check_in: p.check_in, check_out: p.check_out, live: p.live, page_duty: p.page_duty });
}

// Ứng trước: nhân viên tự ghi / sửa / xóa lần ứng của chính mình (người quản lý lương ghi được cả khoản trừ)
export function att_save_advance(p) {
  const { self } = writer(p.book_id, p.employee_id);
  return writeDeduction(p.book_id, { ...p, kind: self ? 'ung_truoc' : p.kind }, self);
}

export function att_delete_advance(p) {
  const r = one(`select * from pay_deductions where id = ?`, p.id);
  if (!r) fail('Không tìm thấy khoản ứng / trừ');
  const { self } = writer(r.book_id, r.employee_id);
  if (self && r.kind !== 'ung_truoc') fail('Nhân viên chỉ xóa được ứng trước');
  return removeDeduction(r);
}

// Chi trước: nhân viên tự ghi / sửa / xóa khoản mình chi hộ cửa hàng
export function att_save_spend(p) {
  writer(p.book_id, p.employee_id);
  return writeSpend(p.book_id, p);
}

export function att_delete_spend(p) {
  const r = one(`select * from pay_spends where id = ?`, p.id);
  if (!r) fail('Không tìm thấy khoản chi trước');
  writer(r.book_id, r.employee_id);
  return removeSpend(r);
}

export function att_delete(p) {
  const t = one(`select * from timesheets where id = ?`, p.id);
  if (!t) fail('Không tìm thấy dòng chấm công');
  writer(t.book_id, t.employee_id);
  return removeTimesheet(t);
}
