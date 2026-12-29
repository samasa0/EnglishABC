import { useState } from 'react';
import { useStore } from '../store.jsx';
import { R, U } from '../lib/rules.js';
import { by, dmy, readTableFile } from '../lib/util.js';
import { parseLeadRows } from '../lib/leads-import.js';
import { Area, Badge, Btn, Fld, Filter, Form, H3, In, LinkBtn, Note, Row2, Sel, Table } from '../ui.jsx';
import { PlacementClassSuggestions, PlacementForm, RegisterStudentForm } from '../forms.jsx';
import { Head } from './pages.jsx';
import { branchOfUser, leadBranch } from '../lib/access.js';

const options = (values) => values.map((x) => [x, x]);
const staffOptions = (db, branchId) => R.leadStaff(db, branchId).map((u) => [u.id, u.name]);
const ownerName = (db, id) => (db.leadStaff || db.users).find((u) => u.id === id)?.name || '';
const appointmentTime = (a) => `${dmy(a.date)} · ${a.start}–${a.end}`;

function LeadForm({ id, onDone }) {
  const { db, user } = useStore(), lead = by(db, 'leads', id);
  const scope = branchOfUser(user);
  const [branchId, setBranchId] = useState(scope || leadBranch(db, lead));
  const match = (items, key) => lead[key + 'Id'] || items.find((x) => x.name === lead[key])?.id || '';
  const needs = [...new Set([...R.LEAD_NEEDS, lead.need].filter(Boolean))];
  const staff = staffOptions(db, branchId);
  if (lead.ownerId && branchId === leadBranch(db, lead) && !staff.some(([id]) => id === lead.ownerId)) {
    staff.push([lead.ownerId, ownerName(db, lead.ownerId) || 'Người phụ trách hiện tại']);
  }
  return (
    <Form title={id ? `Sửa thông tin · ${lead.name}` : 'Thêm khách tư vấn'} onDone={onDone} onSubmit={(fd) => {
      const raw = Object.fromEntries(fd);
      return R.saveLead(db, user, id, { ...raw,
        course: !lead.courseId && !match(db.courses, 'course') ? lead.course : '',
        branch: !lead.branchId && !match(db.branches, 'branch') ? lead.branch : '',
      });
    }}>
      <Row2>
        <Fld label="Họ và tên"><In required name="name" defaultValue={lead.name} /></Fld>
        <Fld label="Điện thoại"><In required name="phone" type="tel" defaultValue={lead.phone} /></Fld>
        <Fld label="Nhu cầu"><Sel name="need" ph="Chưa xác định" defaultValue={lead.need || ''} options={options(needs)} /></Fld>
        <Fld label="Nguồn khách"><In required name="source" placeholder="Ví dụ Facebook, giới thiệu, tại quầy" defaultValue={lead.source} /></Fld>
        <Fld label="Khóa quan tâm"><Sel name="courseId" ph={lead.course && !match(db.courses, 'course') ? lead.course : 'Chưa chọn'} defaultValue={match(db.courses, 'course')} options={db.courses.map((c) => [c.id, c.name])} /></Fld>
        <Fld label="Chi nhánh"><Sel name="branchId" ph={scope ? undefined : lead.branch && !match(db.branches, 'branch') ? lead.branch : 'Chưa chọn'} value={branchId} onChange={(e) => setBranchId(e.target.value)} options={db.branches.map((b) => [b.id, b.name])} /></Fld>
      </Row2>
      <Fld label="Người phụ trách"><Sel key={branchId} name="ownerId" ph="Chưa phân công" defaultValue={lead.ownerId || (!id ? user.id : '')} options={staff} /></Fld>
      <Fld label="Ghi chú"><Area name="note" maxLength={500} defaultValue={lead.note} /></Fld>
    </Form>
  );
}

function ContactForm({ lead, onDone }) {
  const { db, user } = useStore();
  return <Form title={`Ghi liên hệ · ${lead.name}`} onDone={onDone} onSubmit={(fd) => R.recordLeadContact(db, user, lead.id, Object.fromEntries(fd))}>
    <Fld label="Kênh liên hệ"><Sel name="channel" options={options(R.CONTACT_CHANNELS)} /></Fld>
    <Fld label="Kết quả liên hệ"><Area required name="note" maxLength={500} /></Fld>
  </Form>;
}

function AppointmentForm({ lead, appointment, onDone }) {
  const { db, user } = useStore();
  const a = appointment || {};
  return (
    <Form title={`${appointment ? 'Đổi lịch hẹn' : 'Đặt lịch hẹn'} · ${lead.name}`} onDone={onDone}
      onSubmit={(fd) => R.saveLeadAppointment(db, user, lead.id, a.id, Object.fromEntries(fd))}>
      <Row2>
        <Fld label="Loại lịch hẹn"><Sel name="type" defaultValue={a.type} options={options(R.APPOINTMENT_TYPES)} /></Fld>
        <Fld label="Ngày hẹn"><In required type="date" name="date" min={U.today()} defaultValue={a.date >= U.today() ? a.date : U.today()} /></Fld>
        <Fld label="Giờ bắt đầu"><In required type="time" name="start" defaultValue={a.start || '09:00'} /></Fld>
        <Fld label="Giờ kết thúc"><In required type="time" name="end" defaultValue={a.end || '09:30'} /></Fld>
      </Row2>
      <Fld label="Người phụ trách lịch hẹn"><Sel required name="ownerId" ph="Chọn nhân viên" defaultValue={a.ownerId || lead.ownerId || user.id} options={staffOptions(db, leadBranch(db, lead))} /></Fld>
      <Fld label="Địa điểm hoặc ghi chú"><Area name="note" maxLength={500} defaultValue={a.note} /></Fld>
    </Form>
  );
}

function AppointmentResult({ lead, appointment, onDone }) {
  const { db, user } = useStore();
  const [status, setStatus] = useState('');
  const available = R.appointmentEnded(appointment) ? R.APPOINTMENT_RESULTS : ['Đã hủy'];
  return (
    <Form title={`${appointment.type} · ${appointmentTime(appointment)}`} onDone={onDone}
      onSubmit={(fd) => R.resolveLeadAppointment(db, user, lead.id, appointment.id, status, fd.get('note'))}>
      <Fld label="Kết quả"><Sel required value={status} onChange={(e) => setStatus(e.target.value)} ph="Chọn kết quả" options={options(available)} /></Fld>
      {appointment.type === 'Kiểm tra đầu vào' && status === 'Hoàn thành' && <Note>Lưu điểm kiểm tra trong hồ sơ tư vấn trước khi xác nhận hoàn thành.</Note>}
      <Fld label={status === 'Đã hủy' ? 'Lý do hủy' : 'Ghi chú kết quả'}><Area name="note" required={status === 'Đã hủy'} maxLength={500} /></Fld>
    </Form>
  );
}

function ConvertLead({ lead, onDone }) {
  const { db, user } = useStore();
  const [existing, setExisting] = useState('');
  const normTel = (v) => String(v || '').replace(/[^\d]/g, '').replace(/^84(?=\d{9,10}$)/, '0');
  const samePhone = (s) => normTel(s.phone) === normTel(lead.phone);
  const students = db.students.filter((s) => s.status === 'Hoạt động').sort((a, b) => Number(samePhone(b)) - Number(samePhone(a)) || a.name.localeCompare(b.name, 'vi'));
  return (
    <Form title={`Liên kết hồ sơ học viên · ${lead.name}`} ok={existing ? 'Liên kết hồ sơ' : 'Tạo hồ sơ'} onDone={onDone}
      onSubmit={(fd) => R.convertLead(db, user, lead.id, Object.fromEntries(fd))}>
      <Fld label="Hồ sơ học viên"><Sel name="studentId" value={existing} onChange={(e) => setExisting(e.target.value)}
        ph="Tạo hồ sơ mới" options={students.map((s) => [s.id, `${s.name} · ${s.code}${samePhone(s) ? ' · Cùng số điện thoại' : ''}`])} /></Fld>
      {!existing && <>
        <Row2>
          <Fld label="Họ và tên"><In name="name" required defaultValue={lead.name} /></Fld>
          <Fld label="Điện thoại"><In name="phone" type="tel" required defaultValue={lead.phone} /></Fld>
          <Fld label="Ngày sinh"><In name="dob" required type="date" max={U.today()} /></Fld>
          <Fld label="Email"><In name="email" type="email" /></Fld>
          <Fld label="Tên phụ huynh"><In name="parentName" /></Fld>
          <Fld label="Điện thoại phụ huynh"><In name="parentPhone" type="tel" /></Fld>
        </Row2>
        {lead.placement ? <p className="text-sm text-slate-600">Trình độ theo kết quả kiểm tra {lead.placement.level}</p>
          : <Fld label="Trình độ"><Sel name="level" options={options(R.LEVELS)} /></Fld>}
      </>}
    </Form>
  );
}

function LeadDetails({ id }) {
  const { db, user, openModal, closeModal } = useStore();
  const lead = by(db, 'leads', id), canEdit = R.can(user, 'lead'), status = R.leadStatus(db, lead);
  const back = () => openModal(<LeadDetails id={id} />);
  const appointments = (lead.appointments || []).slice().sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const p = lead.placement;
  const needsClass = !['Đã ghi danh', 'Chờ đóng phí'].includes(status);
  const register = (classId) => openModal(<RegisterStudentForm studentId={lead.studentId} leadId={id} classId={classId} onDone={back} />);
  const selectClass = (classId) => {
    if (lead.studentId) register(classId);
    else openModal(<ConvertLead lead={lead} onDone={() => register(classId)} />);
  };
  return (
    <Form lg title={lead.name}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <a href={`tel:${lead.phone}`} className="font-semibold text-blue-600">{lead.phone}</a>
        <Badge t={status} /><span>{ownerName(db, lead.ownerId) || 'Chưa phân công'}</span>
      </div>
      <p className="mt-2 text-sm text-slate-600">{[lead.source, lead.need, lead.course, lead.branch, lead.note].filter(Boolean).join(' · ')}</p>
      {canEdit && <div className="my-4 flex flex-wrap gap-2">
        <Btn sm v="ghost" onClick={() => openModal(<LeadForm id={id} onDone={back} />)}>Sửa khách</Btn>
        <Btn sm v="ghost" onClick={() => openModal(<ContactForm lead={lead} onDone={back} />)}>Ghi liên hệ</Btn>
        <Btn sm v="ghost" onClick={() => openModal(<AppointmentForm lead={lead} onDone={back} />)}>Đặt lịch hẹn</Btn>
        <Btn sm v="ghost" onClick={() => openModal(<PlacementForm col="leads" id={id} onDone={back} />)}>{p ? 'Sửa điểm đầu vào' : 'Nhập điểm đầu vào'}</Btn>
        {!lead.studentId && status !== 'Đã ghi danh' && <Btn sm onClick={() => openModal(<ConvertLead lead={lead} onDone={back} />)}>Tạo hoặc liên kết hồ sơ</Btn>}
        {lead.studentId && status === 'Đã tạo hồ sơ' && <Btn sm onClick={() => register()}>Đăng ký lớp</Btn>}
        {status === 'Chờ đóng phí' && <LinkBtn sm href="#/app/enrollments" onClick={closeModal}>Xem đăng ký chờ thu phí</LinkBtn>}
      </div>}
      {p && <>
        <H3>Kết quả kiểm tra đầu vào</H3>
        <p className="text-sm text-slate-600">{dmy(p.day)} · {p.level} · Tổng {p.score ?? '—'}/{p.max} · {R.SKILLS.map(([k, l]) => `${l} ${p.skills[k] ?? '—'}`).join(' · ')}</p>
        {(p.courseId || p.note) && <p className="mb-4 text-sm text-slate-600">{[by(db, 'courses', p.courseId).name, p.note].filter(Boolean).join(' · ')}</p>}
        {needsClass && <PlacementClassSuggestions studentId={lead.studentId} placement={p} branchId={leadBranch(db, lead)}
          onSelect={R.can(user, 'enroll') ? selectClass : undefined} />}
      </>}
      <H3>Lịch hẹn</H3>
      <Table head={['Thời gian', 'Nội dung', 'Phụ trách', 'Kết quả', '']} rows={appointments.map((a) => <tr key={a.id}>
        <td>{appointmentTime(a)}</td><td>{a.type}{a.note && <p className="text-[13px] text-[#64748b]">{a.note}</p>}</td><td>{ownerName(db, a.ownerId) || '—'}</td>
        <td><Badge t={a.status} />{a.result && <p className="text-[13px] text-[#64748b]">{a.result}</p>}</td>
        <td>{canEdit && a.status === 'Đã hẹn' && <div className="flex gap-1">
          <Btn sm v="ghost" onClick={() => openModal(<AppointmentForm lead={lead} appointment={a} onDone={back} />)}>Đổi lịch</Btn>
          <Btn sm v="ghost" onClick={() => openModal(<AppointmentResult lead={lead} appointment={a} onDone={back} />)}>Ghi kết quả</Btn>
        </div>}</td>
      </tr>)} />
      <H3>Lịch sử liên hệ</H3>
      <Table head={['Thời gian', 'Kênh', 'Nhân viên', 'Nội dung']} rows={(lead.contacts || []).slice().reverse().map((c) => <tr key={c.id}>
        <td>{new Date(c.at).toLocaleString('vi-VN')}</td><td>{c.channel}</td><td>{c.by}</td><td className="whitespace-pre-wrap">{c.note}</td>
      </tr>)} />
    </Form>
  );
}

export function Leads({ id }) {
  const { db, user, act, openModal, closeModal, toast } = useStore();
  const [query, setQuery] = useState(''), [status, setStatus] = useState(''), [ownerId, setOwnerId] = useState('');
  if (!R.canView(user, 'lead')) return <Note>Không có quyền truy cập.</Note>;
  const canEdit = R.can(user, 'lead');
  const index = R.leadEnrollmentIndex(db);
  const statusOf = (lead) => R.leadStatus(db, lead, index);
  const matches = (l) => (!id || l.id === id) && (!ownerId || l.ownerId === ownerId);
  const rows = db.leads.filter((l) => matches(l) && (!status || statusOf(l) === status)
    && [l.name, l.phone, l.course, l.branch, l.need, l.source].join(' ').toLowerCase().includes(query.toLowerCase().trim())).slice().reverse();
  const upcoming = db.leads.filter(matches).flatMap((lead) => (lead.appointments || []).filter((a) => a.status === 'Đã hẹn').map((a) => ({ a, lead })))
    .sort((x, y) => (x.a.date + x.a.start).localeCompare(y.a.date + y.a.start));
  const importFile = async (file) => {
    try {
      const { add, dup, errors } = parseLeadRows(await readTableFile(file), db, branchOfUser(user));
      if (add.length && !act(() => R.importLeads(db, user, add))) return;
      if (dup || errors.length || !add.length) toast(`Nhập ${add.length} khách · ${dup} dòng trùng · ${errors.length} dòng lỗi. ${errors.slice(0, 2).join(' ')}`, add.length || !errors.length ? 'ok' : 'err');
    } catch (e) { toast(e.message || String(e), 'err'); }
  };
  const details = (lid) => openModal(<LeadDetails id={lid} />);
  return (
    <>
      <Head title="Tư vấn tuyển sinh">
        {id && <LinkBtn v="ghost" href="#/app/leads" onClick={closeModal}>Xem tất cả</LinkBtn>}
        {canEdit && <>
          <label className="cursor-pointer rounded-none border border-[#dce4f2] bg-white px-4 py-2 text-sm font-semibold text-[#132347] hover:border-[#b9cef9] hover:bg-[#f2f6ff]">
            <input type="file" hidden accept=".xlsx,.csv" onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importFile(f); }} />
            Nhập Excel hoặc CSV
          </label>
          <Btn onClick={() => openModal(<LeadForm />)}>Thêm khách</Btn>
        </>}
      </Head>
      <div className="mb-4 flex flex-wrap gap-2.5">
        <In aria-label="Tìm khách tư vấn" className="max-w-sm" placeholder="Tìm tên, số điện thoại, khóa hoặc nguồn" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Filter aria-label="Trạng thái tư vấn" value={status} onChange={(e) => setStatus(e.target.value)} ph="Mọi trạng thái" options={options(['Mới', 'Đã liên hệ', 'Đã tạo hồ sơ', 'Chờ đóng phí', 'Đã ghi danh'])} />
        <Filter aria-label="Người phụ trách tư vấn" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} ph="Mọi người phụ trách" options={staffOptions(db)} />
      </div>
      <Table head={['Khách', 'Nhu cầu', 'Khóa / Chi nhánh', 'Nguồn', 'Phụ trách', 'Trạng thái', '']} rows={rows.map((l) => <tr key={l.id}>
        <td><b>{l.name}</b><br /><a href={`tel:${l.phone}`} className="text-[#3458c4] font-medium">{l.phone}</a> <a href={`https://zalo.me/${String(l.phone || '').replace(/\D/g, '')}`} target="_blank" rel="noopener" className="text-[13px] font-semibold text-[#5c6f91] hover:text-[#3458c4]">Zalo</a></td>
        <td>{l.need || '—'}</td><td>{[l.course, l.branch].filter(Boolean).join(' · ') || '—'}</td><td>{l.source || '—'}</td>
        <td>{ownerName(db, l.ownerId) || '—'}</td><td><Badge t={statusOf(l)} /></td><td><Btn v="ghost" sm onClick={() => details(l.id)}>Mở hồ sơ</Btn></td>
      </tr>)} />
      <H3>Lịch hẹn đang chờ</H3>
      <Table head={['Ngày giờ', 'Khách', 'Loại hẹn', 'Phụ trách', '']} rows={upcoming.map(({ a, lead }) => <tr key={a.id}>
        <td>{appointmentTime(a)}{R.appointmentEnded(a) && <Badge t="Quá hẹn" c="amber" />}</td><td>{lead.name}</td><td>{a.type}</td>
        <td>{ownerName(db, a.ownerId) || '—'}</td><td><Btn v="ghost" sm onClick={() => details(lead.id)}>Mở hồ sơ</Btn></td>
      </tr>)} />
    </>
  );
}
