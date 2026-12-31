// Chấm công theo tháng (như Bảng công của app lịch công việc): lưới T2–CN cả tháng, mỗi ngày một ô màu + chữ, bấm ô để chấm.
// Lương tháng: chấm theo ngày: Đủ công, Nửa ngày, Nghỉ có phép có lương, Nghỉ có phép không lương (+ tick ăn trưa).
// Lương theo giờ: giờ vào / ra ca chính, giờ live trưa / tối, trực page cả ngày (ngày nghỉ ca); nhân viên bấm Vào ca / Ra ca.
// - "Chấm công của tôi": trang riêng của nhân viên — chấm nhanh hôm nay, lưới tháng của mình, công + lương tạm tính, phiếu lương.
// - "Bảng chấm công": người có quyền chấm công xem cả nhóm (Tổng hợp + từng người); người quản lý lương thấy thêm lương tạm tính
//   và tab Doanh thu & hoa hồng: doanh thu đơn bán đã giao (bỏ được từng đơn không tính thưởng) + phần nhập tay, quỹ hoa hồng
//   bậc thang có trần, đặt tỷ trọng hoa hồng cho từng người.
import React, { useEffect, useState } from 'react';
import { useApp, useAction, useRpcData } from '../lib/store.jsx';
import { money, qty as fq, dmy, todayVN, addDays, addMonths, match } from '../lib/format.js';
import { exportXlsx } from '../lib/excel.js';
import { printPayslip, printPayCard } from '../lib/payslip.js';
import {
  Btn, Icon, Pill, Field, Input, NumInput, Check, Tabs, Search, ErrorBox, Note, Table, Modal, Loading, MonthInput, DateInput, ConfirmBtn, usePageTab, Select,
} from '../components/ui.jsx';

const ST = {
  di_lam: { label: 'Đủ công', cell: 'Đủ công', cls: 'work', hint: 'Tính 1 công' },
  nua_ngay: { label: 'Nửa ngày', cell: 'Nửa ngày', cls: 'half', hint: 'Tính ½ công' },
  nghi_phep: { label: 'Có phép, có lương', cell: 'Phép có lương', cls: 'paid', hint: 'Nghỉ, vẫn tính công' },
  nghi_khong_phep: { label: 'Có phép, không lương', cell: 'Phép không lương', cls: 'off', hint: 'Nghỉ, không tính công' },
};
const WORKING = ['di_lam', 'nua_ngay'];
const WD_LONG = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const dow = (iso) => new Date(iso + 'T00:00:00Z').getUTCDay();
const dayName = (iso) => `${WD_LONG[dow(iso)]}, ${iso.slice(8)}/${iso.slice(5, 7)}`;
const pctText = (v) => `${fq(v || 0)}%`;
const isHourly = (emp) => emp?.type === 'gio';
const hoursText = (h) => { const m = Math.round((+h || 0) * 60); const H = Math.floor(m / 60); const M = m % 60; return `${H} giờ${M ? ` ${M} phút` : ''}`; };
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

// ---------- dữ liệu tháng ----------
function useMonth() {
  const [month, setMonth] = useState(() => { try { return sessionStorage.getItem('att-month') || todayVN().slice(0, 7); } catch (e) { return todayVN().slice(0, 7); } });
  useEffect(() => { try { sessionStorage.setItem('att-month', month); } catch (e) { /* bỏ qua */ } }, [month]);
  const q = useRpcData('att_month', { month });
  return { month, setMonth, q, data: q.data };
}
const entriesOf = (data, empId, date) => (data?.entries || []).filter((t) => t.employee_id === empId && t.work_date === date);
const lockOf = (data, empId, date) => (data?.locks || []).find((l) => l.employee_id === empId && date >= l.period_from && date <= l.period_to);
// Ngày phải đi làm: mọi ngày trừ Chủ nhật
const expected = (date) => dow(date) !== 0;
const missingDays = (data, empId) => {
  let n = 0;
  for (let d = data.from; d <= data.to && d <= data.today; d = addDays(d, 1)) if (expected(d) && !entriesOf(data, empId, d).length) n += 1;
  return n;
};
// Ngày mặc định khi nhập doanh thu: hôm nay nếu đang xem tháng này, không thì ngày cuối tháng đang xem
const revDefaultDate = (data) => (data.today <= data.to ? data.today : data.to);

function MonthNav({ month, setMonth }) {
  const cur = todayVN().slice(0, 7);
  return (
    <div className="row gap-s att-nav">
      <Btn small icon="back" aria-label="Tháng trước" onClick={() => setMonth(addMonths(month + '-01', -1).slice(0, 7))} />
      <div style={{ minWidth: 150 }}><MonthInput value={month} onChange={(v) => v && setMonth(v.slice(0, 7))} /></div>
      <Btn small icon="chev" aria-label="Tháng sau" onClick={() => setMonth(addMonths(month + '-01', 1).slice(0, 7))} />
      {month !== cur && <Btn small onClick={() => setMonth(cur)}>Tháng này</Btn>}
    </div>
  );
}

// ---------- lưới tháng ----------
function cellInfo(data, emp, date) {
  const rows = entriesOf(data, emp.id, date);
  if (!rows.length) {
    if (date > data.today) return { cls: 'future', text: '' };
    return expected(date) ? { cls: 'none', text: 'Chưa chấm' } : { cls: 'rest', text: 'Nghỉ' };
  }
  const main = rows.find((r) => WORKING.includes(r.status)) || rows[0];
  const flags = { self: rows.some((r) => r.self_marked), note: rows.some((r) => r.note), ot: rows.reduce((s, r) => s + (r.ot_hours || 0), 0), late: rows.some((r) => r.late) };
  if (isHourly(emp)) {
    if (main.check_in) return { cls: main.check_out ? 'work' : 'half', text: main.check_out ? `${fq(Math.round(main.hours * 10) / 10)} giờ` : `Vào ${main.check_in}`, ...flags };
    if (main.page_duty || main.live?.length) return { cls: 'paid', text: main.page_duty ? 'Trực page' : 'Live', ...flags };
  }
  return { cls: ST[main.status].cls, text: ST[main.status].cell, ...flags };
}

function MonthGrid({ data, emp, onPick }) {
  const first = `${data.month}-01`;
  const lead = (dow(first) + 6) % 7;
  const days = [];
  for (let d = first; d <= data.to; d = addDays(d, 1)) days.push(d);
  return (
    <div className="att-grid" role="grid" aria-label={`Bảng công ${emp.name}`}>
      {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((w) => <div key={w} className={`att-wd${w === 'CN' ? ' sun' : ''}`} role="columnheader">{w}</div>)}
      {Array.from({ length: lead }, (_, i) => <div key={'b' + i} className="att-blank" />)}
      {days.map((d) => {
        const c = cellInfo(data, emp, d); const lk = lockOf(data, emp.id, d);
        const marked = Object.values(ST).some((s) => s.cls === c.cls);
        return (
          <button key={d} type="button" role="gridcell" disabled={d > data.today}
            className={`att-cell st-${c.cls}${d === data.today ? ' today' : ''}${dow(d) === 0 ? ' sun' : ''}`}
            aria-label={`${dayName(d)}: ${c.text || 'chưa tới'}${c.late ? ', đi muộn' : ''}${c.ot ? `, làm thêm ${fq(c.ot)} giờ` : ''}${c.self ? ', nhân viên tự chấm' : ''}${lk ? ', kỳ lương đã chốt' : ''}`}
            onClick={() => onPick(d)}>
            <span className="att-top">
              <span className="att-day">{Number(d.slice(8))}{lk && <Icon name="lock" size={11} />}</span>
              <span className="att-flags" aria-hidden="true">{c.self && <i className="f-self" title="Nhân viên tự chấm">T</i>}{c.late && <i className="f-late" title="Đi muộn">M</i>}{c.ot > 0 && <i title={`Làm thêm ${fq(c.ot)} giờ`}>+{fq(c.ot)}g</i>}{c.note && <i title="Có ghi chú">…</i>}</span>
            </span>
            {marked && <span className="att-mark" aria-hidden="true" />}
            <span className="att-text">{c.text}</span>
          </button>
        );
      })}
    </div>
  );
}

function Legend() {
  return (
    <div className="att-legend small muted">
      {Object.values(ST).map((s) => <span key={s.cls} className={`st-${s.cls}`}><span className="att-mark" />{s.cell}</span>)}
      <span><i className="f-self">T</i> nhân viên tự chấm</span><span><i className="f-late">M</i> đi muộn (quỹ trà sữa)</span><span><i>+2g</i> giờ làm thêm</span><span><Icon name="lock" size={11} /> kỳ lương đã chốt</span>
    </div>
  );
}

// ---------- chấm một ngày ----------
function DayEditor(props) {
  return isHourly(props.emp) ? <HourDayEditor {...props} /> : <StatusDayEditor {...props} />;
}

// Lương theo giờ: nhập giờ vào / ra ca chính, live trưa / tối, trực page cả ngày; bấm Lưu
function HourDayEditor({ data, emp, date, onClose }) {
  const { rpc, refresh, toast } = useApp();
  const lk = lockOf(data, emp.id, date);
  const cur = entriesOf(data, emp.id, date)[0] || null;
  const liveOf = (t) => (cur?.live || []).find((x) => x.t === t) || {};
  const [f, setF] = useState({ check_in: cur?.check_in || '', check_out: cur?.check_out || '', dIn: liveOf('D').in || '', dOut: liveOf('D').out || '',
    nIn: liveOf('N').in || '', nOut: liveOf('N').out || '', page_duty: !!cur?.page_duty, note: cur?.note || '', ot: cur?.ot_hours || null, late: !!cur?.late });
  const otEdit = !!data.can_manage;
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const send = async (body, msg) => {
    setBusy(true); setErr('');
    try { await rpc('att_save_day', { employee_id: emp.id, work_date: date, ...body }); refresh(); toast(msg); onClose(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const save = () => send({ status: 'di_lam', check_in: f.check_in || null, check_out: f.check_out || null, page_duty: f.page_duty, note: f.note || null,
    late: f.late, ...(otEdit ? { ot_hours: f.ot || 0 } : {}), live: [{ t: 'D', in: f.dIn, out: f.dOut }, { t: 'N', in: f.nIn, out: f.nOut }] }, 'Đã lưu giờ làm');
  const T = (k, label) => <Field label={label}><Input type="time" value={f[k]} disabled={!!lk} onChange={(v) => set(k, v)} /></Field>;
  return (
    <Modal title={dayName(date)} subtitle={`${emp.name} · lương theo giờ${cur ? ` · ${cur.self_marked ? 'nhân viên tự chấm' : 'quản lý chấm'}` : ' · chưa chấm'}`} onClose={onClose} size="sm"
      footer={!lk && <>
        {cur && <ConfirmBtn kind="danger" icon="trash" busy={busy} onConfirm={() => send({ status: 'xoa' }, 'Đã xóa chấm công ngày này')}>Xóa</ConfirmBtn>}
        <span className="grow" /><Btn onClick={onClose}>Thôi</Btn><Btn kind="primary" busy={busy} onClick={save}>Lưu</Btn>
      </>}>
      <div className="stack">
        {lk && <Note tone="warn">Ngày này thuộc bảng lương {lk.code} đã chốt — không sửa được.</Note>}
        <div className="grid">{T('check_in', 'Vào ca')}{T('check_out', 'Ra ca')}</div>
        {emp.opts?.live && <div className="grid">{T('dIn', 'Live trưa: bắt đầu')}{T('dOut', 'Live trưa: kết thúc')}{T('nIn', 'Live tối: bắt đầu')}{T('nOut', 'Live tối: kết thúc')}</div>}
        {emp.opts?.page && <Check checked={f.page_duty} disabled={!!lk} onChange={(v) => set('page_duty', v)}>Trực page cả ngày <span className="muted small">— ngày nghỉ ca (không vào ca) vẫn trực page từ sáng</span></Check>}
        <LateCheck data={data} value={f.late} disabled={!!lk} onChange={(v) => set('late', v)} />
        <OtField emp={emp} value={f.ot} edit={otEdit} disabled={!!lk} onChange={(v) => set('ot', v)} />
        <Field label="Ghi chú"><Input value={f.note} onChange={(v) => set('note', v)} disabled={!!lk} placeholder="vd. đổi ca, về sớm…" /></Field>
        <div className="small muted">Để trống giờ ra nếu chưa ra ca. Live trùng giờ ca chính chỉ trả phần chênh lệch giá live so với lương giờ.</div>
        {err && <Note tone="bad">{err}</Note>}
      </div>
    </Modal>
  );
}

// Đi muộn: nhân viên tự tick (quản lý cũng tick được), mỗi ngày đi muộn góp quỹ trà sữa (không trừ lương)
function LateCheck({ data, value, disabled, onChange }) {
  const fee = money(data.settings?.milk_fee || 50000);
  return (
    <div className="att-lunch"><Check checked={value} disabled={disabled} onChange={onChange}>Đi muộn <span className="muted small">— góp quỹ trà sữa <b>{fee} đ</b></span></Check>
      <div className="small muted">Đi muộn được tính sau 9h10</div></div>
  );
}

// Quỹ trà sữa của một người trong tháng
function MilkCard({ data, emp }) {
  const s = emp.summary;
  return (
    <section className="card stack-s">
      <div className="row att-payline"><span className="grow"><b>Quỹ trà sữa tháng {Number(data.month.slice(5))}</b>
        <div className="small muted">{s.late_days ? `Đi muộn ${s.late_days} lần × ${money(data.settings?.milk_fee || 50000)} đ — thu tiền mặt, không trừ lương` : 'Chưa đi muộn lần nào'}</div></span>
        <b>{money(s.milk_fund || 0)}</b></div>
    </section>
  );
}

// Giờ làm thêm của ngày: người quản lý lương nhập, nhân viên chỉ xem; tiền = giờ × lương giờ × 1,5
function OtField({ emp, value, edit, disabled, onChange, onBlur }) {
  const rate = emp.summary?.ot_rate;
  const hint = rate ? `× ${money(rate)} đ/giờ × 1,5${value ? ` = ${money(Math.round(value * rate * 1.5))} đ` : ''}` : 'Tính lương × 1,5 lương giờ';
  if (!edit) return value ? <div className="small muted">Làm thêm {fq(value)} giờ</div> : null;
  return (
    <div onBlur={onBlur}><Field label="Giờ làm thêm" hint={hint}>
      <NumInput money={false} value={value} onChange={onChange} disabled={disabled} min={0} max={24} suffix="giờ" placeholder="vd. 2 hoặc 1,5" />
    </Field></div>
  );
}

function StatusDayEditor({ data, emp, date, onClose }) {
  const { rpc, refresh, toast } = useApp();
  const self = emp.id === data.me_id && !data.can_manage;
  const lk = lockOf(data, emp.id, date);
  const rows = entriesOf(data, emp.id, date);
  const cur = rows.find((r) => WORKING.includes(r.status)) || rows[0] || null;
  const [note, setNote] = useState(cur?.note || '');
  // Ăn trưa mặc định không tick: quản lý tick những ngày được hỗ trợ
  const lunchOf = (r) => !!r && WORKING.includes(r.status) && !r.no_lunch;
  const [lunch, setLunch] = useState(lunchOf(cur));
  const [ot, setOt] = useState(cur?.ot_hours || null);
  useEffect(() => { setNote(cur?.note || ''); setLunch(lunchOf(cur)); setOt(cur?.ot_hours || null); }, [cur?.id]);
  const lunchRate = emp.summary.lunch_rate || 0;
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [undo, setUndo] = useState(null);
  const working = !cur || WORKING.includes(cur.status);
  const save = async (patch, msg) => {
    setBusy(true); setErr('');
    const before = cur;
    try {
      await rpc('att_save_day', { employee_id: emp.id, work_date: date, status: cur?.status || 'di_lam', note: note || null,
        ...(self ? {} : { lunch }), ...patch });
      refresh(); setUndo({ before, msg });
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const doUndo = async () => {
    const b = undo.before; setUndo(null);
    await save(b ? { status: b.status, note: b.note, ...(self ? {} : { lunch: !b.no_lunch }) } : { status: 'xoa' });
    setUndo(null); toast('Đã hoàn tác');
  };
  const toggleLunch = (v) => { setLunch(v); if (cur && WORKING.includes(cur.status)) save({ lunch: v }, v ? 'Có hỗ trợ ăn trưa' : 'Bỏ hỗ trợ ăn trưa'); };
  return (
    <Modal title={dayName(date)} subtitle={`${emp.name}${cur ? ` · ${cur.self_marked ? 'nhân viên tự chấm' : 'quản lý chấm'}` : ' · chưa chấm'}`} onClose={onClose} size="sm">
      <div className="stack">
        {lk && <Note tone="warn">Ngày này thuộc bảng lương {lk.code} đã chốt — không sửa được.</Note>}
        <div className="field" role="group" aria-label="Chấm công"><span className="field-label">Bấm để chấm (lưu ngay)</span>
          <div className="att-choices">
            {Object.entries(ST).map(([k, s]) => (
              <button key={k} type="button" disabled={!!lk || busy} className={`att-choice st-${s.cls}${cur?.status === k ? ' on' : ''}`} aria-pressed={cur?.status === k}
                onClick={() => save({ status: k }, s.label)}>
                <span className="att-mark" /><span><b>{k.startsWith('nghi') ? 'Nghỉ ' : ''}{s.label}</b><small>{s.hint}</small></span>
                {cur?.status === k && <Icon name="check" size={16} className="att-choice-tick" />}
              </button>
            ))}
          </div>
        </div>
        {lunchRate > 0 && working && (self
          ? cur && <div className="small muted">{cur.no_lunch ? 'Ngày này không tính hỗ trợ ăn trưa' : `Ngày này có hỗ trợ ăn trưa (${money(lunchRate)} đ)`}</div>
          : <div className="att-lunch"><Check checked={lunch} disabled={!!lk || busy} onChange={toggleLunch}>Hỗ trợ ăn trưa <b>({money(lunchRate)} đ)</b></Check></div>)}
        <LateCheck data={data} value={!!cur?.late} disabled={!!lk || busy}
          onChange={(v) => save({ late: v }, v ? 'Đi muộn — góp quỹ trà sữa' : 'Bỏ đi muộn')} />
        <OtField emp={emp} value={ot} edit={!!data.can_manage} disabled={!!lk} onChange={setOt}
          onBlur={() => { if ((+ot || 0) !== (cur?.ot_hours || 0)) save({ ot_hours: +ot || 0 }, ot ? `Làm thêm ${fq(+ot)} giờ` : 'Bỏ giờ làm thêm'); }} />
        <Field label="Ghi chú" hint={cur ? 'Lưu khi rời ô' : 'Lưu cùng lúc bấm chấm'}>
          <Input value={note} onChange={setNote} disabled={!!lk} placeholder="vd. đi khám, việc riêng…"
            onBlur={() => { if (cur && (note || '') !== (cur.note || '')) save({}, 'Ghi chú'); }} />
        </Field>
        <div className="row gap-s small">
          {undo ? <><Icon name="check" size={14} /><span>Đã lưu: {undo.msg}</span><button type="button" className="link-btn" onClick={doUndo}>Hoàn tác</button></> : <span />}
          <span className="grow" />
          {cur && !lk && <button type="button" className="link-btn" disabled={busy} onClick={() => save({ status: 'xoa' }, 'Xóa chấm công')}>Xóa chấm công ngày này</button>}
        </div>
        {err && <Note tone="bad">{err}</Note>}
      </div>
    </Modal>
  );
}

// ---------- tổng hợp công & lương ----------
function Kpis({ data, emp }) {
  const s = emp.summary;
  if (isHourly(emp)) return (
    <div className="kpis kpis-4 att-kpis">
      <div className="kpi key"><span className="kpi-label">Giờ ca chính</span><span className="kpi-value">{hoursText(s.hours)}</span><span className="kpi-sub">{s.work_days} ngày đi ca{s.open ? ` · ${s.open} ca chưa ra` : ''}</span></div>
      <div className="kpi"><span className="kpi-label">Giờ live</span><span className="kpi-value">{fq(s.live_day_hours + s.live_night_hours)}</span><span className="kpi-sub">trưa {fq(s.live_day_hours)} · tối {fq(s.live_night_hours)}</span></div>
      <div className="kpi"><span className="kpi-label">Nghỉ ca vẫn trực page</span><span className="kpi-value">{s.page_off_days ?? '—'}</span><span className="kpi-sub">ngày</span></div>
      {s.revenue != null
        ? <div className="kpi"><span className="kpi-label">Doanh thu chung</span><span className="kpi-value">{money(s.revenue)}</span><span className="kpi-sub">tỷ trọng hoa hồng {pctText(s.share)}</span></div>
        : <div className="kpi"><span className="kpi-label">Ngày chưa chấm</span><span className="kpi-value">{missingDays(data, emp.id)}</span><span className="kpi-sub">đến hôm nay</span></div>}
    </div>
  );
  return (
    <div className="kpis kpis-4 att-kpis">
      <div className="kpi key"><span className="kpi-label">Công tính lương</span><span className="kpi-value">{fq(s.paid_days)}</span>
        <span className="kpi-sub">{fq(s.days)} ngày đi làm{s.half_days ? ` (${s.half_days} nửa ngày)` : ''} · chuẩn {s.std_days}</span></div>
      <div className="kpi"><span className="kpi-label">Nghỉ có lương</span><span className="kpi-value">{s.leave_days}</span><span className="kpi-sub">vẫn tính công</span></div>
      <div className="kpi"><span className="kpi-label">Nghỉ không lương</span><span className="kpi-value">{s.absent_days}</span><span className="kpi-sub">không tính công</span></div>
      {s.revenue != null
        ? <div className="kpi"><span className="kpi-label">Doanh thu chung</span><span className="kpi-value">{money(s.revenue)}</span><span className="kpi-sub">tỷ trọng hoa hồng {pctText(s.share)}</span></div>
        : <div className="kpi"><span className="kpi-label">Ngày chưa chấm</span><span className="kpi-value">{missingDays(data, emp.id)}</span><span className="kpi-sub">đến hôm nay</span></div>}
    </div>
  );
}

// Hoa hồng theo giai đoạn ngay dưới dòng Hoa hồng (người quản lý lương): % từ đầu tháng, các mức đổi từ ngày trong tháng,
// và ngày chốt doanh thu (để trống = cả tháng). Quỹ tháng chia theo doanh thu từng giai đoạn.
function CommissionBox({ emp, data }) {
  const { run, busy } = useAction();
  const plan = emp.pay.share_plan || { start: emp.summary.share || 0, steps: [] };
  const init = () => ({ start: plan.start, steps: plan.steps.map((x) => ({ ...x })), rev_to: emp.pay.rev_to || '' });
  const key = JSON.stringify([plan, emp.pay.rev_to]);
  const [f, setF] = useState(init);
  useEffect(() => setF(init()), [key]);
  const dirty = JSON.stringify(f) !== JSON.stringify(init());
  const upd = (i, k, v) => setF((s) => ({ ...s, steps: s.steps.map((x, j) => (j === i ? { ...x, [k]: v } : x)) }));
  const save = () => run('set_commission_periods', { employee_id: emp.id, from: data.from, to: data.to, start_share: Number(f.start) || 0,
    steps: f.steps.map((x) => ({ from: x.from, share: Number(x.share) || 0 })), rev_to: f.rev_to || null }, `Đã lưu hoa hồng theo giai đoạn cho ${emp.name}`);
  const pctBox = (v, on, label) => <NumInput money={false} suffix="%" min={0} max={100} value={v} onChange={on} style={{ width: 96 }} aria-label={label} />;
  return (
    <div className="stack-s att-revto">
      <b className="small">Hoa hồng theo giai đoạn</b>
      <div className="row gap-s wrap"><span className="small" style={{ minWidth: 150 }}>Từ {dmy(data.from)}</span>{pctBox(f.start, (v) => setF((s) => ({ ...s, start: v })), 'Tỷ trọng từ đầu tháng')}</div>
      {f.steps.map((x, i) => (
        <div key={i} className="row gap-s wrap">
          <span className="small">Từ ngày</span>
          <DateInput value={x.from || ''} min={addDays(data.from, 1)} max={data.to} onChange={(v) => upd(i, 'from', v || '')} style={{ maxWidth: 150 }} />
          {pctBox(x.share, (v) => upd(i, 'share', v), 'Tỷ trọng giai đoạn')}
          <Btn small kind="danger" icon="trash" aria-label="Bỏ giai đoạn này" onClick={() => setF((s) => ({ ...s, steps: s.steps.filter((_, j) => j !== i) }))} />
        </div>
      ))}
      <div><Btn small icon="plus" onClick={() => setF((s) => ({ ...s, steps: [...s.steps, { from: '', share: null }] }))}>Thêm giai đoạn</Btn></div>
      <div className="row gap-s wrap"><span className="small" style={{ minWidth: 150 }}>Tính doanh thu đến ngày</span>
        <DateInput value={f.rev_to} onChange={(v) => setF((s) => ({ ...s, rev_to: v || '' }))} style={{ maxWidth: 150 }} />
        {f.rev_to && <Btn small onClick={() => setF((s) => ({ ...s, rev_to: '' }))}>Bỏ, tính cả tháng</Btn>}</div>
      <div className="small muted">Vd. 01–20/12 hưởng 30%, từ 21/12 hưởng 40%: điền 30 ở dòng đầu, bấm "Thêm giai đoạn", chọn 21/12, nhập 40. Quỹ tháng chia theo doanh thu từng giai đoạn. Ngày chốt doanh thu để trống = cả tháng.</div>
      {dirty && <div className="row gap-s"><Btn small kind="primary" busy={busy} onClick={save}>Lưu hoa hồng</Btn><Btn small onClick={() => setF(init())}>Thôi</Btn></div>}
    </div>
  );
}

function PayCard({ emp, data, title = 'Lương tạm tính tháng này', onReward, revEdit }) {
  const { book, toast } = useApp();
  const p = emp.pay; const s = emp.summary;
  if (!p) return null;
  const leave = s.leave_days ? ` (gồm ${s.leave_days} ngày nghỉ có lương)` : '';
  const hourly = p.type === 'gio';
  const lines = [
    hourly ? ['Lương theo giờ', p.base, `${hoursText(s.hours)} × ${money(p.hourly)} đ`, true]
      : ['Lương theo công', p.base, `${money(p.rate)} ÷ ${s.std_days} công × ${fq(s.paid_days)} công${leave}`, true],
    ['Live', p.live, `trưa ${fq(s.live_day_hours)} giờ · tối ${fq(s.live_night_hours)} giờ`, hourly && (p.live > 0 || emp.opts?.live)],
    ['Phụ cấp fanpage', p.page, s.page_off ? `${money(s.page_base)} đ + ${s.page_off_days} ngày nghỉ ca trực page (${fq(s.page_off_hours)} giờ × ${money(s.page_rate)} đ)` : `${money(s.page_base)} đ / tháng`, p.page > 0],
    ['Làm thêm giờ', p.overtime, `${fq(s.ot_hours)} giờ × ${money(s.ot_rate)} đ × 1,5`, p.overtime > 0],
    ['Hoa hồng', p.commission, s.share_parts ? `${s.share_parts.map((x) => `${dmy(x.from).slice(0, 5)}–${dmy(x.to).slice(0, 5)}: ${pctText(x.share)} × ${money(x.fund)} đ`).join(' · ')} (quỹ tháng ${money(s.fund_paid)} đ, doanh thu chung ${money(s.revenue)} đ)` : `${pctText(s.share)} × quỹ ${money(s.fund_paid)} đ (doanh thu chung${s.rev_to ? ` đến ${dmy(s.rev_to)}` : ''} ${money(s.revenue)} đ${s.capped ? ', quỹ chạm trần' : ''})`, s.share > 0 || !!s.share_parts || !!revEdit],
    ['Hỗ trợ ăn trưa', p.lunch, `${s.lunch_days} ngày T2–T6 × ${money(s.lunch_rate)} đ`, s.lunch_rate > 0],
    ...(p.rewards || []).map((r) => [`Thưởng ${dmy(r.reward_date)}`, r.amount, r.note || '', true, r.id, r]),
    ...(p.spends || []).map((x) => [`Chi trước ${dmy(x.spend_date)}`, x.amount, x.note || '', true, x.id]),
    ...(p.deductions || []).map((d) => [`${DED_KINDS[d.kind]} ${dmy(d.ded_date)}`, -d.amount, d.note || '', true, d.id]),
  ].filter((l) => l[3]);
  return (
    <section className="card stack-s att-pay">
      <div className="att-pay-head"><span className="small muted">{title}</span><span className="att-total">{money(p.total)} đ</span></div>
      {data && <div><Btn small icon="print" onClick={() => {
        if (!printPayCard({ rows: lines.map(([l, v, sub]) => [l, v, sub]), total: p.total, who: { name: emp.name, code: emp.code }, month: data.month, from: data.from, to: data.to }, { shop: book?.name })) toast('Trình duyệt chặn cửa sổ in — hãy cho phép cửa sổ bật lên', 'err');
      }}>In thẻ lương</Btn></div>}
      {onReward && <div><Btn small icon="plus" onClick={() => onReward({})}>Thưởng</Btn></div>}
      {lines.map(([l, v, sub, , k, rw]) => (rw && onReward
        ? <button key={k} type="button" className="row att-payline att-ded" onClick={() => onReward(rw)}><span className="grow">{l}<div className="small muted">{sub}</div></span><b className="good">{money(v)}</b></button>
        : <React.Fragment key={k || l}>
          <div className="row att-payline"><span className="grow">{l}<div className="small muted">{sub}</div></span><b className={v < 0 ? 'bad' : rw ? 'good' : undefined}>{money(v)}</b></div>
          {l === 'Hoa hồng' && revEdit && <CommissionBox emp={emp} data={revEdit} />}
        </React.Fragment>
      ))}
      {!p.rewards?.length && <div className="row att-payline"><span className="grow">Thưởng<div className="small muted">{onReward ? 'Chưa có — chủ cửa hàng bấm "Thêm thưởng" để điền' : 'Chưa có thưởng trong tháng'}</div></span><b>0</b></div>}
      {onReward && <div className="row gap-s"><Btn small kind="primary" icon="plus" onClick={() => onReward({})}>Thêm thưởng</Btn><span className="small muted">Chỉ chủ cửa hàng điền; bấm vào dòng thưởng để sửa / xóa</span></div>}
      <div className="small muted">Tạm tính theo chấm công và doanh thu đến hôm nay; số chính thức theo bảng lương được chốt.</div>
    </section>
  );
}

// ---------- ỨNG TRƯỚC / KHOẢN TRỪ LƯƠNG ----------
// Mỗi lần ứng một dòng, trừ vào lương của kỳ chứa ngày ứng; nhân viên xem được danh sách của mình, người quản lý lương thêm / sửa / xóa.
const DED_KINDS = { ung_truoc: 'Ứng trước', khau_tru: 'Khoản trừ' };
function DeductionCard({ data, emp, onEdit, self }) {
  const list = emp.pay?.deductions || [];
  return (
    <section className="card stack-s">
      <div className="row gap-s"><b className="grow">Ứng trước & khoản trừ tháng {Number(data.month.slice(5))}</b>
        {onEdit && <Btn small icon="plus" onClick={() => onEdit({})}>Thêm</Btn>}</div>
      {list.length ? list.map((d) => (
        React.createElement(onEdit && (!self || d.kind === 'ung_truoc') ? 'button' : 'div', { key: d.id, type: 'button', className: `row att-payline${onEdit ? ' att-ded' : ''}`, onClick: onEdit && (!self || d.kind === 'ung_truoc') ? () => onEdit(d) : undefined },
          <span className="grow">{DED_KINDS[d.kind]} · {dmy(d.ded_date)}{d.note && <div className="small muted">{d.note}</div>}</span>, <b className="bad">{money(-d.amount)}</b>)
      )) : <div className="small muted">Chưa có lần ứng / khoản trừ nào trong tháng.</div>}
      {list.length > 1 && <div className="row att-payline"><span className="grow">Tổng trừ vào lương</span><b className="bad">{money(-emp.pay.deduction)}</b></div>}
      {onEdit && <div className="small muted">{self ? 'Tự ghi mỗi lần ứng tiền một dòng; trừ vào lương tháng có ngày ứng. Bấm vào dòng ứng để sửa / xóa.' : 'Mỗi lần ứng ghi một dòng; trừ vào lương của kỳ chứa ngày ứng và hiện từng dòng trên bảng lương.'}</div>}
    </section>
  );
}

// ---------- CHI TRƯỚC ----------
// Nhân viên bỏ tiền túi chi hộ cửa hàng: mỗi lần một dòng, cộng vào lương của kỳ chứa ngày chi; nhân viên tự ghi, người quản lý lương ghi cho mọi người.
function SpendCard({ data, emp, onEdit, self }) {
  const list = emp.pay?.spends || [];
  return (
    <section className="card stack-s">
      <div className="row gap-s"><b className="grow">Chi trước tháng {Number(data.month.slice(5))}</b>
        {onEdit && <Btn small icon="plus" onClick={() => onEdit({})}>Thêm</Btn>}</div>
      {list.length ? list.map((x) => (
        React.createElement(onEdit ? 'button' : 'div', { key: x.id, type: 'button', className: `row att-payline${onEdit ? ' att-ded' : ''}`, onClick: onEdit ? () => onEdit(x) : undefined },
          <span className="grow">Chi trước · {dmy(x.spend_date)}{x.note && <div className="small muted">{x.note}</div>}</span>, <b className="good">{money(x.amount)}</b>)
      )) : <div className="small muted">Chưa có khoản chi trước nào trong tháng.</div>}
      {list.length > 1 && <div className="row att-payline"><span className="grow">Tổng cộng vào lương</span><b className="good">{money(emp.pay.spend)}</b></div>}
      {onEdit && <div className="small muted">{self ? 'Bỏ tiền túi chi hộ cửa hàng (mua đồ, trả ship…) thì ghi mỗi lần một dòng; cộng vào lương tháng có ngày chi. Bấm vào dòng để sửa / xóa.' : 'Khoản nhân viên chi hộ cửa hàng; cộng vào lương của kỳ chứa ngày chi và hiện từng dòng trên bảng lương.'}</div>}
    </section>
  );
}

function SpendForm({ data, emp, row, onClose, self }) {
  const { run, busy } = useAction();
  const [f, setF] = useState({ spend_date: row.spend_date || revDefaultDate(data), amount: row.amount ?? null, note: row.note || '' });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  return (
    <Modal title={`${row.id ? 'Sửa' : 'Thêm'} chi trước`} subtitle={emp.name} onClose={onClose} size="sm"
      footer={<>
        {row.id && <ConfirmBtn kind="danger" icon="trash" busy={busy} onConfirm={async () => { if (await run(self ? 'att_delete_spend' : 'delete_pay_spend', { id: row.id }, 'Đã xóa')) onClose(); }}>Xóa</ConfirmBtn>}
        <span className="grow" /><Btn onClick={onClose}>Thôi</Btn>
        <Btn kind="primary" busy={busy} onClick={async () => { if (await run(self ? 'att_save_spend' : 'save_pay_spend', { id: row.id || null, employee_id: emp.id, ...f }, 'Đã lưu')) onClose(); }}>Lưu</Btn>
      </>}>
      <div className="stack">
        <div className="grid">
          <Field label="Ngày chi" required><DateInput value={f.spend_date} onChange={(v) => set('spend_date', v)} /></Field>
          <Field label="Số tiền" required><NumInput min={0} value={f.amount} onChange={(v) => set('amount', v)} /></Field>
        </div>
        <Field label="Chi cho việc gì"><Input value={f.note} onChange={(v) => set('note', v)} placeholder="vd. mua băng dính, trả ship đơn BH0123" /></Field>
      </div>
    </Modal>
  );
}

// Thưởng (chủ cửa hàng): ngày, số tiền, lý do
function RewardForm({ data, emp, row, onClose }) {
  const { run, busy } = useAction();
  const [f, setF] = useState({ reward_date: row.reward_date || revDefaultDate(data), amount: row.amount ?? null, note: row.note || '' });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  return (
    <Modal title={`${row.id ? 'Sửa' : 'Thêm'} thưởng`} subtitle={emp.name} onClose={onClose} size="sm"
      footer={<>
        {row.id && <ConfirmBtn kind="danger" icon="trash" busy={busy} onConfirm={async () => { if (await run('delete_pay_reward', { id: row.id }, 'Đã xóa thưởng')) onClose(); }}>Xóa</ConfirmBtn>}
        <span className="grow" /><Btn onClick={onClose}>Thôi</Btn>
        <Btn kind="primary" busy={busy} onClick={async () => { if (await run('save_pay_reward', { id: row.id || null, employee_id: emp.id, ...f }, 'Đã lưu thưởng')) onClose(); }}>Lưu</Btn>
      </>}>
      <div className="stack">
        <div className="grid">
          <Field label="Ngày" required><DateInput value={f.reward_date} onChange={(v) => set('reward_date', v)} /></Field>
          <Field label="Số tiền thưởng" required><NumInput min={0} value={f.amount} onChange={(v) => set('amount', v)} /></Field>
        </div>
        <Field label="Lý do"><Input value={f.note} onChange={(v) => set('note', v)} placeholder="vd. vượt doanh số tháng 12" /></Field>
      </div>
    </Modal>
  );
}

function DeductionForm({ data, emp, row, onClose, self }) {
  const { run, busy } = useAction();
  const [f, setF] = useState({ ded_date: row.ded_date || revDefaultDate(data), kind: row.kind || 'ung_truoc', amount: row.amount ?? null, note: row.note || '' });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  return (
    <Modal title={`${row.id ? 'Sửa' : 'Thêm'} ${self ? 'ứng trước' : 'ứng trước / khoản trừ'}`} subtitle={emp.name} onClose={onClose} size="sm"
      footer={<>
        {row.id && <ConfirmBtn kind="danger" icon="trash" busy={busy} onConfirm={async () => { if (await run(self ? 'att_delete_advance' : 'delete_pay_deduction', { id: row.id }, 'Đã xóa')) onClose(); }}>Xóa</ConfirmBtn>}
        <span className="grow" /><Btn onClick={onClose}>Thôi</Btn>
        <Btn kind="primary" busy={busy} onClick={async () => { if (await run(self ? 'att_save_advance' : 'save_pay_deduction', { id: row.id || null, employee_id: emp.id, ...f }, 'Đã lưu')) onClose(); }}>Lưu</Btn>
      </>}>
      <div className="stack">
        {!self && <div className="row gap-s">{Object.entries(DED_KINDS).map(([k, l]) => <Btn key={k} kind={f.kind === k ? 'primary' : 'ghost'} onClick={() => set('kind', k)}>{l}</Btn>)}</div>}
        <div className="grid">
          <Field label="Ngày" required><DateInput value={f.ded_date} onChange={(v) => set('ded_date', v)} /></Field>
          <Field label="Số tiền" required><NumInput min={0} value={f.amount} onChange={(v) => set('amount', v)} /></Field>
        </div>
        <Field label="Ghi chú"><Input value={f.note} onChange={(v) => set('note', v)} placeholder={f.kind === 'ung_truoc' ? 'vd. ứng tiền mặt' : 'vd. mua dép Crocs của cửa hàng'} /></Field>
      </div>
    </Modal>
  );
}

// Link trang chấm công để nhân viên lưu lại / chủ gửi cho nhân viên (đăng nhập xong mở thẳng trang này)
export const attLink = () => `${location.origin}${location.pathname}#cham-cong-cua-toi`;
export function CopyAttLink({ label = 'Link chấm công' }) {
  const { toast } = useApp();
  const link = attLink();
  const box = React.useRef(null);
  // Cách cũ (chọn chữ trong ô + lệnh copy) khi trình duyệt chặn API bộ nhớ tạm (trang http, khung nhúng, chưa cấp quyền)
  const legacyCopy = () => { const el = box.current; if (!el) return false; el.focus(); el.select(); try { return document.execCommand('copy'); } catch (e) { return false; } };
  const copy = async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(link); ok = true; } catch (e) { ok = legacyCopy(); }
    toast(ok ? 'Đã chép link chấm công' : 'Trình duyệt chặn chép tự động — bấm vào ô link rồi Ctrl+C', ok ? undefined : 'err');
  };
  return (
    <div className="att-link">
      <span className="small muted">{label}</span>
      <input ref={box} readOnly value={link} aria-label={label} onFocus={(e) => e.target.select()} />
      <Btn small icon="copy" onClick={copy}>Sao chép</Btn>
    </div>
  );
}

// ---------- TRANG CỦA NHÂN VIÊN ----------
// Chấm nhanh hôm nay: một chạm Đủ công / Nửa ngày; nghỉ hoặc ghi chú thì mở popup của ngày
function TodayCard({ data, emp, onPick }) {
  const { run, busy } = useAction();
  const rows = entriesOf(data, emp.id, data.today);
  if (isHourly(emp)) {
    const t = rows[0]; const lk = lockOf(data, emp.id, data.today);
    const punch = (k) => run('att_save_day', { employee_id: emp.id, work_date: data.today, status: 'di_lam', check_in: k === 'in' ? nowHM() : t?.check_in,
      check_out: k === 'out' ? nowHM() : null, live: t?.live || [], page_duty: !!t?.page_duty, note: t?.note ?? null }, k === 'in' ? 'Đã chấm vào ca' : 'Đã chấm ra ca');
    return (
      <section className="card att-today">
        <div className="grow stack-s">
          <div className="small muted">Hôm nay · {dayName(data.today)}</div>
          {t?.check_in
            ? <div className="att-today-st st-work"><span className="att-mark" />Vào {t.check_in}{t.check_out ? ` · Ra ${t.check_out} · ${hoursText(t.hours)}` : ''}</div>
            : <div className="att-today-st muted">Bạn chưa vào ca hôm nay</div>}
        </div>
        {!lk && (
          <div className="row gap-s att-today-btns">
            {!t?.check_in && <Btn kind="primary" className="att-big" busy={busy} icon="check" onClick={() => punch('in')}>Vào ca</Btn>}
            {t?.check_in && !t.check_out && <Btn kind="primary" className="att-big" busy={busy} onClick={() => punch('out')}>Ra ca</Btn>}
            <Btn className="att-big" onClick={() => onPick(data.today)}>Sửa giờ / live…</Btn>
          </div>
        )}
      </section>
    );
  }
  const main = rows.find((r) => WORKING.includes(r.status)) || rows[0];
  const locked = lockOf(data, emp.id, data.today);
  const mark = (status) => run('att_save_day', { employee_id: emp.id, work_date: data.today, status }, `Đã chấm hôm nay: ${ST[status].label}`);
  return (
    <section className="card att-today">
      <div className="grow stack-s">
        <div className="small muted">Hôm nay · {dayName(data.today)}</div>
        {main
          ? <div className={`att-today-st st-${ST[main.status].cls}`}><span className="att-mark" />{main.status.startsWith('nghi') ? 'Nghỉ ' : ''}{ST[main.status].label}</div>
          : <div className="att-today-st muted">Bạn chưa chấm công hôm nay</div>}
      </div>
      {!locked && (
        <div className="row gap-s att-today-btns">
          <Btn kind={main?.status === 'di_lam' ? 'primary' : 'ghost'} className="att-big" busy={busy} icon="check" onClick={() => mark('di_lam')}>Đủ công</Btn>
          <Btn kind={main?.status === 'nua_ngay' ? 'primary' : 'ghost'} className="att-big" busy={busy} onClick={() => mark('nua_ngay')}>Nửa ngày</Btn>
          <Btn className="att-big" onClick={() => onPick(data.today)}>Nghỉ / khác…</Btn>
        </div>
      )}
    </section>
  );
}

export function MyAttendancePage() {
  const { book, toast } = useApp();
  const { month, setMonth, q, data } = useMonth();
  const [pick, setPick] = useState(null); const [ded, setDed] = useState(null); const [spd, setSpd] = useState(null);
  const emp = data?.employees.find((e) => e.id === data.me_id);
  return (
    <div className="stack">
      <div className="page-head"><div className="grow"><h1 className="page-title">Chấm công của tôi</h1></div><MonthNav month={month} setMonth={setMonth} /></div>
      <ErrorBox error={q.error} />
      {!data ? <Loading /> : !data.linked ? (
        <Note tone="warn">Tài khoản của bạn chưa gắn với hồ sơ nhân viên nào nên chưa chấm công được. Nhờ chủ cửa hàng mở Nhân viên › Danh sách nhân viên, chọn tên bạn và gắn ô “Tài khoản đăng nhập”.</Note>
      ) : (
        <>
          {month === data.today.slice(0, 7) && <TodayCard data={data} emp={emp} onPick={setPick} />}
          <div className="att-layout">
            <section className="card stack-s">
              <div className="row"><b className="grow">Bảng công tháng {Number(month.slice(5))}/{month.slice(0, 4)}</b><span className="small muted">Bấm vào ngày để chấm hoặc sửa</span></div>
              <MonthGrid data={data} emp={emp} onPick={setPick} />
              <Legend />
            </section>
            <div className="stack">
              <PayCard emp={emp} data={data} title={month === data.today.slice(0, 7) ? 'Lương tạm tính tháng này' : `Lương tạm tính tháng ${Number(month.slice(5))}`} />
              <DeductionCard data={data} emp={emp} onEdit={setDed} self />
              <SpendCard data={data} emp={emp} onEdit={setSpd} self />
              <MilkCard data={data} emp={emp} />
              <Kpis data={data} emp={emp} />
            </div>
          </div>
          <section className="card stack-s">
            <b>Phiếu lương tháng {Number(month.slice(5))}/{month.slice(0, 4)}</b>
            <Table dense rows={data.payslips} empty="Chưa có bảng lương của tháng này" columns={[
              { key: 'c', label: 'Bảng lương', render: (l) => <><div className="cell-main">{l.name}</div><div className="cell-sub">{l.code} · {dmy(l.period_from)} – {dmy(l.period_to)}</div></> },
              { key: 'b', label: 'Lương chính', align: 'right', render: (l) => money(l.base) },
              { key: 'o', label: 'Live', align: 'right', render: (l) => money(l.ot) },
              { key: 'ot', label: 'Làm thêm', align: 'right', render: (l) => (l.bonus ? money(l.bonus) : '—') },
              { key: 'r', label: 'Hoa hồng', align: 'right', render: (l) => money(l.commission) },
              { key: 'a', label: 'Phụ cấp', align: 'right', render: (l) => money(l.allowance) },
              { key: 'd', label: 'Ứng / trừ', align: 'right', render: (l) => (l.deduction ? <><span className="bad">{money(-l.deduction)}</span>
                {(l.breakdown?.deductions || []).map((d) => <div key={d.id} className="cell-sub">{DED_KINDS[d.kind]} {dmy(d.ded_date)}: {money(d.amount)}{d.note ? ` · ${d.note}` : ''}</div>)}</> : '—') },
              { key: 'j', label: 'Cộng / trừ thêm', align: 'right', render: (l) => (l.adjust ? <>{money(l.adjust)}{l.breakdown?.adjust_note && <div className="cell-sub">{l.breakdown.adjust_note}</div>}</> : '—') },
              { key: 'w', label: 'Thưởng', align: 'right', render: (l) => (l.reward ? <>{money(l.reward)}{(l.breakdown?.rewards || []).map((x) => <div key={x.id} className="cell-sub">{dmy(x.reward_date)}{x.note ? ` · ${x.note}` : ''}</div>)}</> : '—') },
              { key: 'sp', label: 'Chi trước', align: 'right', render: (l) => (l.spend ? <><span className="good">{money(l.spend)}</span>{(l.breakdown?.spends || []).map((x) => <div key={x.id} className="cell-sub">{dmy(x.spend_date)}: {money(x.amount)}{x.note ? ` · ${x.note}` : ''}</div>)}</> : '—') },
              { key: 't', label: 'Thực nhận', align: 'right', render: (l) => <b>{money(l.total)}</b> },
              { key: 's', label: 'Trạng thái', render: (l) => (l.status === 'tam' ? <Pill tone="warn">Tạm tính</Pill> : l.unpaid > 0 ? <Pill tone="info">Chờ trả {money(l.unpaid)}</Pill> : <Pill tone="good">Đã trả</Pill>) },
              { key: 'p', label: '', render: (l) => <Btn small icon="print" onClick={() => { if (!printPayslip(l, l, { name: emp.name, code: emp.code }, { shop: book?.name })) toast('Trình duyệt chặn cửa sổ in — hãy cho phép cửa sổ bật lên', 'err'); }}>In</Btn> },
            ]} />
          </section>
          <CopyAttLink label="Link chấm công của bạn (lưu lại để mở nhanh)" />
        </>
      )}
      {pick && emp && <DayEditor data={data} emp={emp} date={pick} onClose={() => setPick(null)} />}
      {ded && emp && <DeductionForm data={data} emp={emp} row={ded} self onClose={() => setDed(null)} />}
      {spd && emp && <SpendForm data={data} emp={emp} row={spd} self onClose={() => setSpd(null)} />}
    </div>
  );
}

// ---------- DOANH THU CHUNG CỦA NHÓM (người quản lý lương) ----------
const sharePct = (data) => data.employees.filter((e) => e.active).reduce((s, e) => s + (e.summary.share || 0), 0);

function RevenueForm({ data, row, onClose }) {
  const { run, busy } = useAction();
  const [f, setF] = useState({ rev_date: row.rev_date || revDefaultDate(data), amount: row.amount ?? null, note: row.note || '' });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  return (
    <Modal title={row.id ? 'Sửa doanh thu chung' : 'Nhập doanh thu chung'} onClose={onClose} size="sm"
      footer={<>
        {row.id && <ConfirmBtn kind="danger" icon="trash" busy={busy} onConfirm={async () => { if (await run('delete_team_revenue', { id: row.id }, 'Đã xóa doanh thu')) onClose(); }}>Xóa</ConfirmBtn>}
        <span className="grow" /><Btn onClick={onClose}>Thôi</Btn>
        <Btn kind="primary" busy={busy} onClick={async () => { if (await run('save_team_revenue', { id: row.id || null, ...f }, 'Đã lưu doanh thu chung')) onClose(); }}>Lưu</Btn>
      </>}>
      <div className="stack">
        <div className="grid">
          <Field label="Ngày" required><DateInput value={f.rev_date} onChange={(v) => set('rev_date', v)} /></Field>
          <Field label="Doanh thu chung của nhóm" required><NumInput value={f.amount} onChange={(v) => set('amount', v)} autoFocus /></Field>
        </div>
        <Field label="Ghi chú"><Input value={f.note} onChange={(v) => set('note', v)} placeholder="vd. doanh thu tuần 1, đơn công trình…" /></Field>
        <div className="small muted">Doanh thu nhập tay cộng vào doanh thu chung để tính quỹ hoa hồng của tháng.</div>
      </div>
    </Modal>
  );
}

// Ô đặt tỷ trọng hoa hồng ngay trên bảng: sửa xong bấm Lưu
function PctCell({ emp }) {
  const { run, busy } = useAction();
  const [v, setV] = useState(emp.summary.share || 0);
  useEffect(() => setV(emp.summary.share || 0), [emp.summary.share]);
  const dirty = Number(v || 0) !== Number(emp.summary.share || 0);
  return (
    <div className="row gap-s att-pct" onClick={(e) => e.stopPropagation()}>
      <NumInput money={false} suffix="%" min={0} max={100} value={v} onChange={setV} style={{ width: 96 }} aria-label={`Tỷ trọng hoa hồng của ${emp.name}`} />
      {dirty && <Btn small kind="primary" busy={busy} onClick={() => run('set_commission_share', { employee_id: emp.id, share: Number(v) || 0 }, `Đã đặt tỷ trọng hoa hồng ${pctText(v)} cho ${emp.name}`)}>Lưu</Btn>}
    </div>
  );
}

// Người có hưởng hoa hồng trong tháng đang xem (tỷ trọng đầu tháng hoặc một giai đoạn trong tháng > 0)
const inCommission = (e) => (e.pay?.share_plan ? e.pay.share_plan.start > 0 || e.pay.share_plan.steps.some((x) => x.share > 0) : (e.summary.share || 0) > 0) || (e.pay?.commission || 0) > 0;

// Bỏ một người khỏi bảng hoa hồng: tỷ trọng về 0% từ đầu tháng đang xem (các tháng trước giữ nguyên)
function ShareRemove({ emp, data }) {
  const { run, busy } = useAction();
  return <ConfirmBtn small icon="trash" busy={busy} title={`Bỏ ${emp.name} khỏi hoa hồng`} confirmText="Bấm lần nữa để bỏ"
    onConfirm={() => run('set_commission_periods', { employee_id: emp.id, from: data.from, to: data.to, start_share: 0, steps: [] }, `Đã bỏ ${emp.name} khỏi hoa hồng từ tháng ${Number(data.month.slice(5))}`)} />;
}

// Thêm nhân viên vào bảng hoa hồng: chọn người chưa hưởng, nhập tỷ trọng (áp dụng từ đầu tháng đang xem)
function ShareAdd({ data, emps, onClose }) {
  const { run, busy } = useAction();
  const [id, setId] = useState(emps[0]?.id || '');
  const [v, setV] = useState(null);
  const emp = emps.find((e) => e.id === id);
  return (
    <Modal title="Thêm nhân viên hưởng hoa hồng" onClose={onClose} size="sm"
      footer={<><span className="grow" /><Btn onClick={onClose}>Thôi</Btn>
        <Btn kind="primary" busy={busy} disabled={!emp || !(Number(v) > 0)} onClick={async () => {
          if (await run('set_commission_periods', { employee_id: emp.id, from: data.from, to: data.to, start_share: Number(v), steps: [] }, `Đã thêm ${emp.name} hưởng ${pctText(v)} hoa hồng`)) onClose();
        }}>Thêm</Btn></>}>
      {emps.length ? <div className="stack">
        <Field label="Nhân viên" required><Select value={id} onChange={setId} options={emps.map((e) => ({ value: e.id, label: `${e.name}${e.title ? ` · ${e.title}` : ''}` }))} /></Field>
        <Field label="Tỷ trọng hoa hồng" required><NumInput money={false} suffix="%" min={0} max={100} value={v} onChange={setV} autoFocus /></Field>
        <div className="small muted">Áp dụng từ {dmy(data.from)} trở đi. Đổi tỷ trọng giữa tháng thì bấm tên nhân viên ở tab Tổng hợp, sửa ở mục Hoa hồng theo giai đoạn.</div>
      </div> : <div className="muted">Mọi nhân viên đang làm việc đều đã có trong bảng hoa hồng. Thêm người mới ở Nhân viên.</div>}
    </Modal>
  );
}

// Ô lương ở bảng hoa hồng: mức lương tháng (hoặc lương giờ) của tháng đang xem + các lần đổi trong tháng; bấm để đổi
const rateUnit = (type) => (type === 'gio' ? '/ giờ' : '/ tháng');
function RateCell({ emp, onEdit }) {
  const p = emp.pay?.pay_plan;
  if (!p) return <span className="muted">—</span>;
  return (
    <button type="button" className="link-btn" onClick={() => onEdit(emp)} title="Tăng / giảm lương">
      <div>{money(p.start)} <span className="muted small">{rateUnit(p.type)}</span> <Icon name="edit" size={13} /></div>
      {p.steps.map((x) => <div key={x.from} className="small">từ {dmy(x.from).slice(0, 5)}: {money(x.amount)}</div>)}
    </button>
  );
}

// Đổi mức lương theo từng đợt: mức ban đầu + các lần đổi, mỗi lần áp dụng từ ngày đó trở đi (bảng lương đã chốt giữ nguyên)
function RateForm({ emp, data, onClose }) {
  const { run, busy } = useAction();
  const p = emp.pay.pay_plan;
  const [base, setBase] = useState(p.base);
  const [steps, setSteps] = useState(p.all.length ? p.all.map((x) => ({ ...x })) : [{ from: data.from > todayVN() ? data.from : todayVN(), amount: null }]);
  const upd = (i, k, v) => setSteps((l) => l.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const keep = steps.filter((x) => x.from || x.amount != null);
  const label = p.type === 'gio' ? 'Lương giờ' : 'Lương tháng';
  return (
    <Modal title={`Mức lương · ${emp.name}`} onClose={onClose} size="sm"
      footer={<><span className="grow" /><Btn onClick={onClose}>Thôi</Btn>
        <Btn kind="primary" busy={busy} onClick={async () => {
          if (await run('set_pay_steps', { employee_id: emp.id, base: Number(base) || 0, steps: keep.map((x) => ({ from: x.from, amount: Number(x.amount) || 0 })) }, `Đã lưu mức lương của ${emp.name}`)) onClose();
        }}>Lưu</Btn></>}>
      <div className="stack">
        <Field label={`${label} ban đầu`} hint="Mức hưởng trước lần đổi đầu tiên"><NumInput min={0} value={base} onChange={setBase} /></Field>
        <b className="small">Các lần tăng / giảm lương</b>
        {steps.map((x, i) => (
          <div key={i} className="row gap-s">
            <Field label="Từ ngày"><DateInput value={x.from || ''} onChange={(v) => upd(i, 'from', v || '')} /></Field>
            <Field label={`${label} mới`}><NumInput min={0} value={x.amount} onChange={(v) => upd(i, 'amount', v)} /></Field>
            <Btn small kind="danger" icon="trash" aria-label="Bỏ lần đổi này" onClick={() => setSteps((l) => l.filter((_, j) => j !== i))} />
          </div>
        ))}
        <div><Btn small icon="plus" onClick={() => setSteps((l) => [...l, { from: '', amount: null }])}>Thêm lần đổi</Btn></div>
        <div className="small muted">{p.type === 'gio'
          ? 'Giờ làm từ ngày đổi trở đi tính theo lương giờ mới, giờ trước đó vẫn theo mức cũ.'
          : 'Vd. từ 15/01 lương 8.000.000: chọn 15/01, nhập 8.000.000. Tháng đổi giữa chừng thì công trước ngày đổi tính mức cũ, từ ngày đổi tính mức mới.'} Bảng lương đã chốt không đổi.</div>
      </div>
    </Modal>
  );
}

// Ô "Tính thưởng" của một đơn: bỏ chọn thì doanh thu của đơn không cộng vào doanh thu chung chia cho nhân viên
function BonusCell({ order }) {
  const { run, busy } = useAction();
  return (
    <Check checked={!order.no_bonus} disabled={busy}
      onChange={(v) => run('set_order_bonus', { order_id: order.id, exclude: !v }, v ? `Đã tính ${order.code} vào doanh thu chia thưởng` : `Đã bỏ ${order.code} khỏi doanh thu chia thưởng`)} />
  );
}

// Sửa các mốc hoa hồng: mỗi mốc = từ mức doanh thu nào, tính bao nhiêu % cho phần doanh thu thuộc mốc đó
function TiersForm({ comm, revenue, onClose }) {
  const { run, busy } = useAction();
  const [tiers, setTiers] = useState(comm.tiers.map((t) => ({ ...t })));
  const [cap, setCap] = useState(comm.cap_pct);
  const setT = (i, k, v) => setTiers((l) => l.map((t, j) => (j === i ? { ...t, [k]: v } : t)));
  const nums = tiers.map((t, i) => ({ from: i === 0 ? 0 : Number(t.from) || 0, rate: Number(t.rate) || 0 }));
  const bad = nums.some((t, i) => i > 0 && t.from <= nums[i - 1].from);
  const preview = commissionPreview(nums, revenue);
  return (
    <Modal title="Mốc quỹ hoa hồng" onClose={onClose} size="sm"
      footer={<><span className="grow" /><Btn onClick={onClose}>Thôi</Btn>
        <Btn kind="primary" busy={busy} disabled={bad} onClick={async () => { if (await run('save_staff_settings', { settings: { comm: { tiers: nums, cap_pct: Number(cap) || 0 } } }, 'Đã lưu mốc hoa hồng')) onClose(); }}>Lưu</Btn></>}>
      <div className="stack">
        {tiers.map((t, i) => (
          <div key={i} className="row gap-s">
            <div className="grow">{i === 0 ? <div className="muted small">Từ 0 đ</div> : <NumInput min={0} value={t.from} onChange={(v) => setT(i, 'from', v)} aria-label={`Mốc ${i + 1} từ doanh thu`} />}</div>
            <NumInput money={false} suffix="%" min={0} max={100} value={t.rate} onChange={(v) => setT(i, 'rate', v)} style={{ width: 96 }} aria-label={`Tỷ lệ mốc ${i + 1}`} />
            <Btn small icon="trash" disabled={tiers.length < 2} onClick={() => setTiers((l) => l.filter((_, j) => j !== i))} aria-label={`Xóa mốc ${i + 1}`} />
          </div>
        ))}
        <div><Btn small icon="plus" disabled={tiers.length >= 10} onClick={() => setTiers((l) => [...l, { from: (Number(l[l.length - 1].from) || 0) + 50000000, rate: l[l.length - 1].rate }])}>Thêm mốc</Btn></div>
        {bad && <div className="small bad">Mốc sau phải lớn hơn mốc trước.</div>}
        <Field label="Trần quỹ (% lãi đóng góp)"><NumInput money={false} suffix="%" min={0} max={100} value={cap} onChange={setCap} /></Field>
        {!bad && <div className="small muted">Với doanh thu tháng này {money(revenue)} đ: quỹ theo mốc {money(preview)} đ.</div>}
      </div>
    </Modal>
  );
}
const commissionPreview = (tiers, revenue) => tiers.reduce((s, t, i) => s + Math.max(0, Math.min(revenue, tiers[i + 1]?.from ?? revenue) - t.from) * t.rate / 100, 0);

function RevenueBoard({ data, onEdit }) {
  const emps = data.employees.filter((e) => e.active);
  const inComm = emps.filter(inCommission);
  const others = emps.filter((e) => !inCommission(e));
  const [addOpen, setAddOpen] = useState(false);
  const [rateEdit, setRateEdit] = useState(null);
  const pct = sharePct(data);
  const cm = data.commission || {};
  const parts = data.revenue_parts || { sales: 0, manual: 0 };
  const skipped = data.orders.filter((o) => o.no_bonus);
  const [tierEdit, setTierEdit] = useState(false);
  return (
    <div className="stack">
      <div className="kpis kpis-3">
        <div className="kpi key"><span className="kpi-label">Doanh thu chung tháng {Number(data.month.slice(5))}</span><span className="kpi-value">{money(data.team_revenue)}</span><span className="kpi-sub">đơn bán {money(parts.sales)} + nhập tay {money(parts.manual)}</span></div>
        <div className="kpi"><span className="kpi-label">Quỹ hoa hồng</span><span className="kpi-value">{money(cm.paid)}</span>
          <span className="kpi-sub">theo mốc {money(cm.fund)} · trần {money(cm.cap)}{cm.capped ? ' (chạm trần)' : ''}</span></div>
        <div className="kpi"><span className="kpi-label">Tổng tỷ trọng</span><span className={`kpi-value${pct > 100 ? ' bad' : ''}`}>{pctText(pct)}</span><span className="kpi-sub">{pct > 100 ? 'vượt quá 100%' : 'cộng tỷ trọng của từng người'}</span></div>
      </div>
      {data.comm_settings && (
        <section className="card stack-s">
          <div className="row"><b className="grow">Mốc quỹ hoa hồng</b><Btn small icon="edit" onClick={() => setTierEdit(true)}>Sửa mốc</Btn></div>
          <Table rows={cm.parts || []} empty="Chưa có mốc" columns={[
            { key: 'f', label: 'Doanh thu từ', render: (t) => `${money(t.from)} đ` },
            { key: 't', label: 'Đến', render: (t) => (t.to == null ? 'trở lên' : `${money(t.to)} đ`) },
            { key: 'r', label: 'Tỷ lệ', align: 'right', render: (t) => pctText(t.rate) },
            { key: 'b', label: 'Doanh thu trong mốc', align: 'right', render: (t) => (t.base ? money(t.base) : <span className="muted">—</span>) },
            { key: 'a', label: 'Quỹ', align: 'right', render: (t) => (t.amount ? <b>{money(t.amount)}</b> : <span className="muted">—</span>) },
          ]} />
        </section>
      )}
      {tierEdit && <TiersForm comm={data.comm_settings} revenue={data.team_revenue || 0} onClose={() => setTierEdit(false)} />}
      <section className="card stack-s">
        <div className="row"><b className="grow">Đơn bán có doanh thu trong tháng</b>
          {skipped.length ? <Pill tone="warn">{skipped.length} đơn không tính thưởng · {money(skipped.reduce((s, o) => s + o.revenue, 0))}</Pill> : null}</div>
        <Table rows={data.orders} empty="Chưa có đơn nào thu đủ tiền trong tháng" columns={[
          { key: 'd', label: 'Ngày thu đủ', render: (o) => (o.first_date === o.last_date ? dmy(o.first_date) : `${dmy(o.first_date)} – ${dmy(o.last_date)}`) },
          { key: 'c', label: 'Đơn', render: (o) => <><div className="cell-main">{o.code}</div><div className="cell-sub">{o.customer || ''}</div></> },
          { key: 's', label: 'Người bán', render: (o) => o.staff || <span className="muted">—</span> },
          { key: 'r', label: 'Doanh thu', align: 'right', render: (o) => (o.no_bonus ? <span className="muted"><s>{money(o.revenue)}</s></span> : <b>{money(o.revenue)}</b>) },
          { key: 'b', label: 'Tính thưởng', render: (o) => <BonusCell order={o} /> },
        ]} />
        <div className="small muted">Doanh thu = tiền hàng (sau giảm giá, không gồm phí vận chuyển) trừ hàng trả lại, chỉ của đơn đã giao đủ và khách đã trả đủ tiền, tính vào tháng thu đủ. Đơn chưa thu đủ chưa tính. Hàng giao trước 01/12/2026 vẫn tính theo ngày giao như cũ. Bỏ chọn "Tính thưởng" để không chia đơn đó cho nhân viên; đơn trong kỳ lương đã chốt thì bị khóa.</div>
      </section>
      <div className="att-layout">
        <section className="card stack-s">
          <div className="row"><b className="grow">Doanh thu nhập tay (bán ngoài sổ)</b><Btn small kind="primary" icon="plus" onClick={() => onEdit({})}>Nhập doanh thu</Btn></div>
          <Table rows={data.revenues} empty="Không có doanh thu nhập tay trong tháng" onRow={(r) => onEdit(r)} columns={[
            { key: 'd', label: 'Ngày', render: (r) => dmy(r.rev_date) },
            { key: 'n', label: 'Ghi chú', render: (r) => r.note || <span className="muted">—</span> },
            { key: 'a', label: 'Doanh thu', align: 'right', render: (r) => <b>{money(r.amount)}</b> },
          ]} />
          <div className="small muted">Chỉ nhập phần bán không lập đơn trong sổ, để khỏi tính trùng với đơn bán. Bấm một dòng để sửa hoặc xóa; doanh thu trong kỳ lương đã chốt thì bị khóa.</div>
        </section>
        <section className="card stack-s">
          <div className="row"><b className="grow">Hoa hồng từng người</b><Btn small kind="primary" icon="plus" onClick={() => setAddOpen(true)}>Thêm nhân viên</Btn></div>
          <Table rows={inComm} empty="Chưa có ai hưởng hoa hồng" columns={[
            { key: 'n', label: 'Nhân viên', render: (e) => <><div className="cell-main">{e.name}</div><div className="cell-sub">{e.code}{e.title ? ` · ${e.title}` : ''}</div></> },
            { key: 'l', label: 'Mức lương', render: (e) => <RateCell emp={e} onEdit={setRateEdit} /> },
            { key: 'p', label: 'Tỷ trọng', render: (e) => <PctCell emp={e} /> },
            { key: 's', label: 'Hoa hồng', align: 'right', render: (e) => <b>{money(e.pay?.commission)}</b> },
            { key: 'x', label: '', render: (e) => <ShareRemove emp={e} data={data} /> },
          ]} />
          <div className="small muted">Quỹ = tổng theo các mốc trên doanh thu chung, không vượt trần % lãi đóng góp; mỗi người nhận tỷ trọng % của quỹ. Bấm vào mức lương để tăng / giảm lương từ một ngày. Nút thùng rác bỏ người đó khỏi hoa hồng từ tháng này (vẫn chấm công, nhận lương bình thường).</div>
          {addOpen && <ShareAdd data={data} emps={others} onClose={() => setAddOpen(false)} />}
          {rateEdit && <RateForm emp={rateEdit} data={data} onClose={() => setRateEdit(null)} />}
        </section>
      </div>
    </div>
  );
}

// ---------- TRANG CỦA CHỦ / NHÂN SỰ ----------
export function AttendanceBoardPage(props) {
  const { open, can } = useApp();
  const { month, setMonth, q, data } = useMonth();
  const [tab, setTab] = usePageTab(props, 'tong-hop');
  const [search, setSearch] = useState('');
  const [pick, setPick] = useState(null);
  const [setup, setSetup] = useState(false);
  const [rev, setRev] = useState(null);
  const [ded, setDed] = useState(null); const [rew, setRew] = useState(null); const [spd, setSpd] = useState(null);
  const emps = data?.employees || [];
  const emp = emps.find((e) => e.id === tab);
  const rows = emps.filter((e) => match(`${e.code} ${e.name} ${e.title || ''}`, search));
  const pay = !!data?.can_pay;
  const view = emp ? 'nguoi' : pay && tab === 'doanh-thu' ? 'doanh-thu' : 'tong-hop';
  const xlsx = () => exportXlsx(`bang-cong-${month}.xlsx`, [{ name: `Công ${month}`, rows: emps.map((e) => ({ code: e.code, name: e.name, ...e.summary, missing: missingDays(data, e.id), commission: e.pay?.commission, overtime: e.pay?.overtime, live: e.pay?.live, page: e.pay?.page, spend: e.pay?.spend, total: e.pay?.total })), columns: [
    { key: 'code', label: 'Mã' }, { key: 'name', label: 'Nhân viên' }, { key: 'days', label: 'Ngày đi làm' }, { key: 'half_days', label: 'Trong đó nửa ngày' },
    { key: 'leave_days', label: 'Nghỉ có phép có lương' }, { key: 'absent_days', label: 'Nghỉ có phép không lương' }, { key: 'paid_days', label: 'Công tính lương' }, { key: 'missing', label: 'Ngày chưa chấm' },
    { key: 'hours', label: 'Giờ ca (lương giờ)' }, { key: 'live_day_hours', label: 'Giờ live trưa' }, { key: 'live_night_hours', label: 'Giờ live tối' }, { key: 'ot_hours', label: 'Giờ làm thêm' }, { key: 'late_days', label: 'Số lần đi muộn' }, { key: 'milk_fund', label: 'Quỹ trà sữa' },
    ...(pay ? [{ key: 'share', label: 'Tỷ trọng hoa hồng %' }, { key: 'commission', label: 'Hoa hồng' }, { key: 'live', label: 'Tiền live' }, { key: 'overtime', label: 'Tiền làm thêm' }, { key: 'page', label: 'Phụ cấp fanpage' },
      { key: 'lunch_amount', label: 'Ăn trưa' }, { key: 'spend', label: 'Chi trước' }, { key: 'total', label: 'Lương tạm tính' }] : [])] }]);
  return (
    <div className="stack">
      <div className="page-head"><div className="grow"><h1 className="page-title">Bảng chấm công</h1></div>
        <MonthNav month={month} setMonth={setMonth} />
        <Btn icon="dl" disabled={!data} onClick={xlsx}>Xuất Excel</Btn>
        {pay && <Btn icon="gear" onClick={() => setSetup(true)}>Thiết lập</Btn>}
        {pay && <Btn kind="primary" icon="cash" onClick={() => open('paysheet-new', {})}>Lập bảng lương</Btn>}
      </div>
      <ErrorBox error={q.error} />
      {!data ? <Loading /> : (
        <>
          <Tabs value={view === 'nguoi' ? tab : view} onChange={setTab} tabs={[{ value: 'tong-hop', label: 'Tổng hợp' }, ...(pay ? [{ value: 'doanh-thu', label: 'Doanh thu & hoa hồng', gap: true }] : []),
            ...emps.map((e, i) => ({ value: e.id, label: e.name, gap: i === 0 }))]} />
          {view === 'doanh-thu' ? <RevenueBoard data={data} onEdit={setRev} /> : view === 'tong-hop' ? (
            <>
              <div className="kpis kpis-4">
                <div className="kpi"><span className="kpi-label">Quỹ trà sữa</span><span className="kpi-value">{money(data.milk_total || 0)}</span><span className="kpi-sub">{emps.reduce((s, e) => s + (e.summary.late_days || 0), 0)} lượt đi muộn · {emps.filter((e) => e.active).length} nhân viên</span></div>
                <div className="kpi"><span className="kpi-label">Ngày chưa chấm</span><span className="kpi-value">{emps.reduce((s, e) => s + missingDays(data, e.id), 0)}</span><span className="kpi-sub">cả nhóm, đến hôm nay</span></div>
                {pay && <div className="kpi"><span className="kpi-label">Doanh thu chung</span><span className="kpi-value">{money(data.team_revenue)}</span><span className="kpi-sub">tháng {Number(month.slice(5))}</span></div>}
                {pay && <div className="kpi key"><span className="kpi-label">Lương tạm tính</span><span className="kpi-value">{money(emps.reduce((s, e) => s + (e.pay?.total || 0), 0))}</span><span className="kpi-sub">cả nhóm, đến hôm nay</span></div>}
              </div>
              <section className="card stack-s">
                <div className="row gap"><Search value={search} onChange={setSearch} placeholder="Tìm nhân viên" /></div>
                <Table rows={rows} empty="Chưa có nhân viên — thêm ở Nhân viên › Danh sách nhân viên" onRow={(e) => setTab(e.id)} columns={[
                  { key: 'n', label: 'Nhân viên', render: (e) => <><div className="cell-main">{e.name}{!e.active && <> <Pill tone="mute">đã nghỉ</Pill></>}</div>
                    <div className="cell-sub">{e.code}{e.title ? ` · ${e.title}` : ''}{!e.linked ? ' · chưa gắn tài khoản' : ''}</div></> },
                  { key: 'c', label: 'Công / giờ', align: 'right', render: (e) => (isHourly(e) ? <><b>{hoursText(e.summary.hours)}</b><div className="cell-sub">{e.summary.work_days} ngày đi ca</div></>
                    : <><b>{fq(e.summary.paid_days)} công</b>{e.summary.half_days ? <div className="cell-sub">{e.summary.half_days} nửa ngày</div> : null}</>) },
                  { key: 'p', label: 'Nghỉ có lương', align: 'right', render: (e) => e.summary.leave_days || '—' },
                  { key: 'k', label: 'Nghỉ không lương', align: 'right', render: (e) => e.summary.absent_days || '—' },
                  { key: 'l', label: 'Đi muộn', align: 'right', render: (e) => (e.summary.late_days ? <>{e.summary.late_days} lần<div className="cell-sub">quỹ {money(e.summary.milk_fund)}</div></> : '—') },
                  { key: 'o', label: 'Làm thêm', align: 'right', render: (e) => (e.summary.ot_hours ? <>{fq(e.summary.ot_hours)} giờ{pay && <div className="cell-sub">{money(e.pay.overtime)}</div>}</> : '—') },
                  { key: 'm', label: 'Chưa chấm', align: 'right', render: (e) => { const n = missingDays(data, e.id); return n ? <span className="bad">{n} ngày</span> : <span className="good">Đủ</span>; } },
                  ...(pay ? [{ key: 'r', label: 'Hoa hồng', align: 'right', render: (e) => (e.summary.share ? <>{money(e.pay.commission)}<div className="cell-sub">{pctText(e.summary.share)}</div></> : '—') },
                    { key: 'sp', label: 'Chi trước', align: 'right', render: (e) => (e.pay.spend ? <><span className="good">{money(e.pay.spend)}</span><div className="cell-sub">{e.pay.spends.length} lần</div></> : '—') },
                    { key: 't', label: 'Lương tạm tính', align: 'right', render: (e) => <b>{money(e.pay.total)}</b> }] : []),
                ]} />
                <div className="small muted">Bấm vào một người để xem lưới công từng ngày, chấm và xem từng khoản chi trước. “Chưa chấm” = ngày T2–T7 đến hôm nay mà chưa chấm.</div>
                <CopyAttLink label="Link chấm công gửi cho nhân viên" />
              </section>
            </>
          ) : (
            <div className="att-layout">
              <section className="card stack-s">
                <div className="row gap-s"><b className="grow">{emp.name} · tháng {Number(month.slice(5))}/{month.slice(0, 4)}</b>
                  {!emp.linked && <Pill tone="warn">Chưa gắn tài khoản — chưa tự chấm được</Pill>}</div>
                <MonthGrid data={data} emp={emp} onPick={setPick} />
                <Legend />
              </section>
              <div className="stack">
                {pay && <PayCard emp={emp} data={data} title="Lương tạm tính" onReward={can('owner') ? setRew : undefined} revEdit={data} />}
                {pay && <DeductionCard data={data} emp={emp} onEdit={setDed} />}
                {pay && <SpendCard data={data} emp={emp} onEdit={setSpd} />}
                <MilkCard data={data} emp={emp} />
                <Kpis data={data} emp={emp} />
              </div>
            </div>
          )}
        </>
      )}
      {pick && emp && <DayEditor data={data} emp={emp} date={pick} onClose={() => setPick(null)} />}
      {setup && data && <SetupForm data={data} onClose={() => setSetup(false)} />}
      {rev && data && <RevenueForm data={data} row={rev} onClose={() => setRev(null)} />}
      {ded && emp && <DeductionForm data={data} emp={emp} row={ded} onClose={() => setDed(null)} />}
      {spd && emp && <SpendForm data={data} emp={emp} row={spd} onClose={() => setSpd(null)} />}
      {rew && emp && <RewardForm data={data} emp={emp} row={rew} onClose={() => setRew(null)} />}
    </div>
  );
}

// Thiết lập nhanh ngay trên Bảng chấm công: mức hỗ trợ ăn trưa và cách tính công (cùng dữ liệu với Nhân viên › Thiết lập nhân viên)
function SetupForm({ data, onClose }) {
  const { loadBooks } = useApp();
  const { run, busy } = useAction();
  const [f, setF] = useState({ ...data.settings });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  return (
    <Modal title="Thiết lập chấm công & lương" onClose={onClose} size="sm"
      footer={<><Btn onClick={onClose}>Thôi</Btn><Btn kind="primary" busy={busy} onClick={async () => {
        if (await run('save_staff_settings', { settings: { std_days: Number(f.std_days) || 26, lunch_rate: Number(f.lunch_rate) || 0 } }, 'Đã lưu thiết lập')) { loadBooks(); onClose(); }
      }}>Lưu</Btn></>}>
      <div className="stack">
        <Field label="Hỗ trợ ăn trưa (đ / ngày đi làm)" hint="Tính cho mỗi ngày đủ công hoặc nửa ngày có tick ăn trưa. 0 = không hỗ trợ. Mức riêng từng người đặt ở hồ sơ nhân viên › Thiết lập lương">
          <NumInput min={0} value={f.lunch_rate} onChange={(v) => set('lunch_rate', v)} /></Field>
        <Field label="Ngày công chuẩn / tháng" hint="Lương tháng ÷ số này = tiền mỗi công. Từng người đặt riêng được ở Thiết lập lương">
          <NumInput money={false} min={1} max={31} value={f.std_days} onChange={(v) => set('std_days', v)} /></Field>
        <div className="small muted">Ngày nghỉ có phép có lương luôn tính công; nghỉ có phép không lương không tính.</div>
      </div>
    </Modal>
  );
}
