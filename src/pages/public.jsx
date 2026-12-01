import { useState } from 'react';
import { Api } from '../lib/api.js';
import { useStore } from '../store.jsx';
import { Fld, In, Sel } from '../ui.jsx';
import { Reveal, CountUp, confetti } from '../fx.jsx';
import { R, U, CFG } from '../lib/rules.js';
import { by, vnd, dmy, ROLE } from '../lib/util.js';
export const SLOGAN = 'Learn Today, Lead Tomorrow.';
const Ic = ({name, className = ''}) => <i className={`fa-solid fa-${name} ${className}`} aria-hidden="true" />;
const Logo = () => <a href="#/" className="flex items-center gap-3 no-underline"><span className="abc-logo">A</span><span><b className="block text-lg text-blue-900">ABC English</b><small className="text-slate-500">Learn Today, Lead Tomorrow.</small></span></a>;
const nav = [['ve-chung-toi','Giới thiệu'],['hoc-vien','Thành tích'],['khoa-hoc','Khóa học'],['lop-mo','Lịch khai giảng'],['giang-vien','Giáo viên'],['chi-nhanh','Cơ sở']];
const scrollTo = id => document.getElementById(id)?.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
const SectionTitle = ({eyebrow,title,desc}) => <Reveal className="mb-8 max-w-2xl"><p className="abc-eyebrow">{eyebrow}</p><h2 className="abc-heading">{title}</h2>{desc && <p className="mt-3 text-slate-600 leading-relaxed">{desc}</p>}</Reveal>;
function LeadForm({selection}) {
  const {db,commit,toast} = useStore();
  const [course,setCourse] = useState(selection.course || '');
  const [branch,setBranch] = useState(selection.branch || '');
  const [err,setErr] = useState('');
  function submit(e){
    e.preventDefault(); const form=e.currentTarget, fd=new FormData(form);
    const name=String(fd.get('name')||'').trim(), phone=String(fd.get('phone')||'').replace(/\s/g,'');
    if(!name || !/^0[0-9]{9,10}$/.test(phone) || !db.courses.some(c=>c.name===course) || !db.branches.some(b=>b.name===branch)){setErr('Vui lòng kiểm tra họ tên, số điện thoại, khóa học và cơ sở.');return;}
    const note=[selection.classCode ? `Quan tâm lớp ${selection.classCode}` : '',String(fd.get('note')||'').trim()].filter(Boolean).join(' · ');
    db.leads.push({id:U.id('ld'),name,phone,course,branch,note,status:'Mới',createdAt:U.today()});
    if(commit('Gửi yêu cầu tư vấn')){form.reset();setCourse('');setBranch('');setErr('');toast('Đã lưu yêu cầu tư vấn trên trình duyệt này.','ok');confetti();}
  }
  return <form onSubmit={submit} className="abc-card p-6 md:p-8"><h3 className="text-xl font-bold text-blue-900 mb-5">Đăng ký nhận tư vấn</h3><Fld label="Họ và tên"><In name="name" required maxLength={100} placeholder="Nhập họ tên" /></Fld><Fld label="Số điện thoại"><In name="phone" required type="tel" placeholder="09xxxxxxxx" /></Fld><Fld label="Khóa học quan tâm"><Sel required value={course} onChange={e=>setCourse(e.target.value)} options={db.courses.map(c=>[c.name,c.name])} ph="Chọn khóa học" /></Fld><Fld label="Cơ sở"><Sel required value={branch} onChange={e=>setBranch(e.target.value)} options={db.branches.map(b=>[b.name,b.name])} ph="Chọn cơ sở" /></Fld>{selection.classCode && <p className="mb-3 text-sm text-blue-800">Lớp quan tâm: {selection.classCode} (chưa giữ chỗ)</p>}<Fld label="Mục tiêu học tập (không bắt buộc)"><In name="note" maxLength={500} placeholder="Bạn muốn cải thiện kỹ năng nào?" /></Fld>{err && <p role="alert" className="mb-3 text-sm text-red-700">{err}</p>}<button className="abc-primary w-full" type="submit">Gửi yêu cầu tư vấn <Ic name="paper-plane" /></button><p className="mt-3 text-xs text-slate-500">Bản demo: dữ liệu chỉ lưu trên trình duyệt này, không gửi đến máy chủ. Vui lòng dùng thông tin mẫu.</p></form>;
}
export function Landing(){
 const {db,user}=useStore(); const [menu,setMenu]=useState(false), [selection,setSelection]=useState({key:0});
 const open=db.classes.filter(c=>c.status==='Mở đăng ký');
 const teachers=db.teachers.filter(t=>t.status==='Đang dạy');
 const stats=[[db.branches.length,'Cơ sở đào tạo','building'],[db.courses.length,'Chương trình học','book-open'],[teachers.length,'Giáo viên đang dạy','chalkboard-user'],[db.enrollments.filter(e=>e.status==='Hoàn thành').length,'Lượt hoàn thành khóa','trophy']];
 const consult=(course='',branch='',classCode='')=>{setSelection(s=>({key:s.key+1,course,branch,classCode}));scrollTo('tu-van');};
 const jump=(id)=>(e)=>{e.preventDefault();setMenu(false);scrollTo(id);};
 return <div className="abc-public animate-fade-in">
 <header className="abc-header"><div className="abc-wrap flex min-h-18 items-center justify-between gap-4"><Logo/><nav aria-label="Điều hướng chính" className="hidden lg:flex items-center gap-5 text-sm font-semibold">{nav.map(([id,label])=><a key={id} href={`#${id}`} onClick={jump(id)}>{label}</a>)}</nav><div className="flex items-center gap-2"><a className="abc-primary text-sm" href={user?'#/app':'#/login'}>{user?'Vào hệ thống':'Đăng nhập'}</a><button className="abc-secondary lg:hidden" aria-label="Menu" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Ic name={menu?'xmark':'bars'}/></button></div></div>{menu&&<nav className="abc-wrap grid gap-3 pb-4 lg:hidden" aria-label="Điều hướng di động">{nav.map(([id,label])=><a key={id} href={`#${id}`} onClick={jump(id)}>{label}</a>)}</nav>}</header>
 <section className="abc-hero" id="ve-chung-toi"><div className="abc-wrap grid items-center gap-10 py-16 md:py-24 lg:grid-cols-2"><div className="animate-fade-up"><p className="abc-eyebrow">✦ Mỗi ngày một bước tiến</p><h1 className="abc-hero-title">Learn Today,<br/><span>Lead Tomorrow.</span></h1><p className="mt-4 text-lg font-semibold text-blue-900">Học hôm nay – Dẫn đầu ngày mai.</p><p className="mt-4 max-w-xl text-slate-600 leading-relaxed">Khơi mở tiềm năng tiếng Anh qua lộ trình phù hợp, lớp học tương tác tối đa {CFG.maxStudents} học viên và sự đồng hành của giáo viên.</p><div className="mt-7 flex flex-wrap gap-3"><button className="abc-primary" onClick={()=>consult()}>Nhận tư vấn <Ic name="arrow-right"/></button><a href="#khoa-hoc" onClick={jump('khoa-hoc')} className="abc-secondary">Khám phá khóa học</a></div><p className="mt-6 text-sm text-slate-500">Lớp nhỏ · Lộ trình rõ ràng · Học bù theo quy định</p></div><div className="abc-hero-art animate-fade-up" aria-label="Minh họa học tiếng Anh"><div className="abc-orbit"/><div className="abc-book"><span>ABC</span><Ic name="book-open"/><small>English adventure</small></div><div className="abc-float abc-float-a"><Ic name="star"/> Your goals</div><div className="abc-float abc-float-b"><Ic name="graduation-cap"/> Keep growing!</div><div className="abc-float abc-float-c"><Ic name="comment-dots"/> Hello!</div></div></div></section>
 <section id="hoc-vien" className="abc-section"><div className="abc-wrap"><SectionTitle eyebrow="Dấu ấn ABC" title="Mỗi bước tiến đều đáng tự hào" desc="Các chỉ số được tính trực tiếp từ dữ liệu hệ thống. Dữ liệu khởi tạo là dữ liệu minh họa, không phải thành tích đã được xác minh."/><div className="grid gap-4 grid-cols-2 lg:grid-cols-4">{stats.map(([n,label,icon],i)=><Reveal key={label} delay={i*80}><div className={`abc-card abc-stat abc-tone-${i}`}><Ic name={icon}/><strong><CountUp to={n}/></strong><span>{label}</span></div></Reveal>)}</div></div></section>
 <section id="khoa-hoc" className="abc-section abc-soft"><div className="abc-wrap"><SectionTitle eyebrow="Chương trình đào tạo" title="Tìm khóa học dành riêng cho bạn" desc="Từ tiếng Anh thiếu nhi, giao tiếp đến luyện thi IELTS, lựa chọn theo mục tiêu và trình độ."/><div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{db.courses.map((c,i)=><Reveal key={c.id} delay={i%3*70} className="h-full"><article className="abc-card abc-hover h-full flex flex-col overflow-hidden"><div className={`abc-course-art abc-tone-${i%4}`}><Ic name={['puzzle-piece','comments','globe','book-open','pen-nib','graduation-cap'][i%6]}/><span>{c.code}</span></div><div className="p-6 flex flex-col flex-1"><h3 className="font-bold text-lg text-blue-900">{c.name}</h3><p className="text-sm text-slate-600 mt-2 flex-1">{c.desc}</p><p className="text-sm mt-4 text-slate-500">{c.sessions} buổi · Học phí trọn khóa</p><div className="flex flex-wrap items-center justify-between gap-3 mt-3"><b className="text-blue-900 text-lg">{vnd(c.fee)}</b><button className="abc-secondary text-sm" onClick={()=>consult(c.name)}>Tư vấn</button></div></div></article></Reveal>)}</div></div></section>
 <section id="lop-mo" className="abc-section"><div className="abc-wrap"><SectionTitle eyebrow="Lịch khai giảng" title="Các lớp đang nhận đăng ký" desc={`Lớp mở khi đủ ${CFG.minStudents} học viên xác nhận; xác nhận chỗ khi đóng tối thiểu ${CFG.minPaidPct*100}% học phí.`}/><div className="abc-card overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr>{['Lớp','Khóa học','Cơ sở','Lịch học','Khai giảng','Chỗ trống','Học phí',''].map(h=><th key={h} className="p-4 bg-blue-50 whitespace-nowrap">{h}</th>)}</tr></thead><tbody>{open.map(c=>{const course=by(db,'courses',c.courseId), branch=by(db,'branches',c.branchId), seats=Math.max(0,CFG.maxStudents-R.live(db,c.id).length);return <tr key={c.id} className="border-t border-slate-100"><td className="p-4 font-bold">{c.code}</td><td className="p-4">{course.name}</td><td className="p-4">{branch.name}</td><td className="p-4 whitespace-nowrap">{R.scheduleText(c)}</td><td className="p-4">{dmy(c.startDate)}</td><td className="p-4">{seats}</td><td className="p-4 whitespace-nowrap">{vnd(course.fee)}</td><td className="p-4"><button className="abc-secondary text-xs whitespace-nowrap" disabled={!seats} onClick={()=>consult(course.name,branch.name,c.code)}>{seats?'Tư vấn lớp':'Hết chỗ'}</button></td></tr>})}{!open.length&&<tr><td colSpan={8} className="p-8 text-center text-slate-500">Chưa có lớp mở đăng ký. Bạn có thể gửi yêu cầu tư vấn.</td></tr>}</tbody></table></div></div></section>
 <section id="giang-vien" className="abc-section abc-soft"><div className="abc-wrap"><SectionTitle eyebrow="Người đồng hành" title="Đội ngũ giáo viên ABC" desc="Thông tin từ danh mục giáo viên của hệ thống demo."/><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{teachers.map((t,i)=><Reveal key={t.id} delay={i%3*70}><div className="abc-card abc-hover flex items-center gap-4 p-5"><span className={`abc-avatar abc-tone-${i%4}`}>{t.name.split(' ').at(-1)?.[0]}</span><div><h3 className="font-bold text-blue-900">{t.name}</h3><p className="mt-1 text-sm text-slate-600">{t.specialty}</p></div></div></Reveal>)}</div></div></section>
 <section id="tu-van" className="abc-section abc-hero"><div className="abc-wrap grid gap-8 items-center lg:grid-cols-2"><Reveal><p className="abc-eyebrow">Bắt đầu hành trình</p><h2 className="abc-heading">Tiếng Anh mở ra những cơ hội mới.</h2><p className="mt-4 text-slate-600">Chọn khóa học và cơ sở phù hợp với mục tiêu của bạn. Nhân viên ghi danh có thể xem yêu cầu trong bản demo trên cùng trình duyệt.</p><div className="mt-5 space-y-3 text-blue-900">{['Lộ trình theo trình độ','Lịch học rõ ràng','Hỗ trợ chuyển lớp, bảo lưu và học bù theo quy định'].map(x=><p key={x}><Ic name="circle-check" className="mr-2 text-emerald-700"/>{x}</p>)}</div></Reveal><LeadForm key={selection.key} selection={selection}/></div></section>
 <section id="chi-nhanh" className="abc-section"><div className="abc-wrap"><SectionTitle eyebrow="Cơ sở đào tạo" title="ABC gần bạn hơn" desc="Thông tin cơ sở được lấy từ danh mục demo."/><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{db.branches.map(b=><div key={b.id} className="abc-card p-5"><Ic name="location-dot" className="text-blue-700 text-xl"/><h3 className="font-bold mt-3 text-blue-900">{b.name}</h3><p className="text-sm mt-2 text-slate-600">{b.address}</p><p className="text-sm mt-2 text-slate-600">{b.phone}</p><button className="abc-secondary mt-4 text-xs" onClick={()=>consult('',b.name)}>Chọn cơ sở</button></div>)}</div></div></section>
 <footer className="bg-blue-950 text-white py-10"><div className="abc-wrap flex flex-wrap justify-between gap-6"><div><b className="text-lg">ABC English</b><p className="mt-2 text-blue-100">{SLOGAN}</p><p className="mt-2 text-xs text-blue-200">Đồ án DT06 · Dữ liệu minh họa · © {new Date().getFullYear()}</p></div><nav className="flex flex-wrap gap-4 text-sm">{nav.map(([id,label])=><a key={id} href={`#${id}`} onClick={jump(id)}>{label}</a>)}<a href="#/login">Cổng nội bộ</a></nav></div></footer>
 </div>;
}

export function Login() {
  const { db,setUser } = useStore();
  const [err, setErr] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setSubmitting(true);
    try {
      const fd = new FormData(e.target);
      const u = await Api.login(fd.get('u').trim(), fd.get('p'));
      setUser(u);
      location.hash = '#/app/dashboard';
    } catch (error) {
      setErr(error.message || 'Sai tên đăng nhập hoặc mật khẩu.');
    } finally {
      setSubmitting(false);
    }
  };

  const fill = (u) => {
    document.querySelector('[name=u]').value = u;
    document.querySelector('[name=p]').value = '123456';
    setErr('');
  };

  return (
    <div className="animate-fade-in grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      {/* ── Cột trái: Poster phong cách IELTS Fighter ── */}
      <div className="relative hidden overflow-hidden bg-blue-100 lg:flex lg:flex-col">
        <div
          className="absolute inset-y-0 right-0 w-[45%] bg-indigo-200"
          style={{ clipPath: 'polygon(30% 0, 100% 0, 100% 100%, 0% 100%)' }}
        />
        <div
          className="absolute inset-0 opacity-10"
          style={{ backgroundImage: 'radial-gradient(circle, #000 1.5px, transparent 1.5px)', backgroundSize: '24px 24px' }}
        />

        <div className="relative z-10 flex h-full flex-col justify-between p-12">
          <Logo />

          <div>
            <div className="mb-4 flex flex-col items-start gap-2">
              <div className="-rotate-1 rounded-lg bg-blue-700 px-5 py-2 shadow-lg">
                <span className="font-display text-lg font-black text-white uppercase tracking-wider">
                  HỆ THỐNG QUẢN LÝ ĐÀO TẠO
                </span>
              </div>
            </div>

            <h2 className="mt-2 font-display text-4xl font-black leading-tight text-slate-900">
              Learn Today,<br />Lead Tomorrow.
            </h2>
            <p className="mt-3 max-w-sm text-sm font-medium text-slate-700 leading-relaxed">
              Quản lý lớp học, điểm danh, xếp lịch dạy và học phí tập trung tại một nơi. Nhanh – Chuẩn – Minh bạch.
            </p>

            <div className="mt-8 rounded-2xl bg-white/90 p-5 shadow-sm max-w-sm"><p className="font-bold text-blue-800">Học hôm nay – Dẫn đầu ngày mai.</p><p className="mt-2 text-sm text-slate-600">Cổng nội bộ dành cho nhân viên và giáo viên. Đây là hệ thống demo lưu dữ liệu trên trình duyệt.</p></div>
          </div>

          <p className="text-xs text-slate-700 font-semibold opacity-75">
            © {new Date().getFullYear()} ABC English Center · All rights reserved.
          </p>
        </div>
      </div>

      {/* ── Cột phải: Form đăng nhập ── */}
      <div className="flex items-center justify-center bg-slate-50 p-6">
        <form onSubmit={submit} className="w-full max-w-md animate-pop">
          <div className="mb-6 lg:hidden">
            <Logo />
          </div>

          <div className="rounded-3xl bg-white p-8 shadow-xl shadow-slate-200/80 border border-slate-100">
            <div className="mb-6">
              <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-blue-700 shadow-lg shadow-blue-600/30 text-white">
                <Ic name="lock" className="text-xl" />
              </div>
              <h1 className="font-display text-3xl font-black text-slate-900">Đăng nhập</h1>
              <p className="mt-1 text-xs text-slate-500">Hệ thống quản lý nội bộ Trung tâm tiếng Anh ABC</p>
            </div>

            <Fld label="Tên đăng nhập">
              <div className="relative">
                <i className="fa-solid fa-user absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm" aria-hidden />
                <In required name="u" autoComplete="username" autoFocus placeholder="Nhập tên đăng nhập" className="pl-10 h-11" />
              </div>
            </Fld>
            <Fld label="Mật khẩu">
              <div className="relative">
                <i className="fa-solid fa-key absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm" aria-hidden />
                <In required name="p" type="password" autoComplete="current-password" placeholder="••••••••" className="pl-10 h-11" />
              </div>
            </Fld>

            {err && (
              <p key={err} className="mb-3 animate-pop flex items-center gap-2 rounded-xl bg-red-50 px-4 py-2.5 text-xs font-bold text-red-600 border border-red-100">
                <Ic name="circle-exclamation" /> {err}
              </p>
            )}

            <button
              type="submit"
              className="mt-2 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-blue-700 py-3.5 text-base font-black text-white shadow-lg shadow-blue-600/30 hover:bg-blue-800 active:scale-[.98] transition-all"
            >
              <Ic name="right-to-bracket" /> ĐĂNG NHẬP HỆ THỐNG
            </button>

            {/* Danh sách tài khoản demo */}
            <div className="mt-6 rounded-2xl border-2 border-dashed border-slate-200 p-4 bg-slate-50/50">
              <p className="mb-3 flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-500">
                <Ic name="circle-info" className="text-slate-400" />
                Tài khoản demo (mật khẩu: 123456)
              </p>
              <div className="space-y-2">
                {db.users.map((u) => (
                  <button
                    type="button"
                    key={u.id}
                    onClick={() => fill(u.username)}
                    className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-transparent bg-white px-3 py-2 text-left text-xs transition hover:border-red-200 hover:bg-red-50/40 shadow-2xs"
                  >
                    <span className="flex size-7 flex-shrink-0 items-center justify-center rounded-lg bg-blue-700 font-display text-xs font-black text-white">
                      {u.username[0]?.toUpperCase()}
                    </span>
                    <div>
                      <b className="text-slate-900">{u.username}</b>
                      <span className="text-slate-500"> · {ROLE[u.role]}{u.role === 'teacher' ? ` – ${u.name}` : ''}</span>
                    </div>
                    <Ic name="chevron-right" className="ml-auto text-xs text-slate-300" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <a href="#/" className="mt-5 inline-flex items-center gap-1.5 text-xs font-bold text-slate-400 hover:text-red-600 transition-colors">
            <Ic name="arrow-left" /> Quay lại trang giới thiệu
          </a>
        </form>
      </div>
    </div>
  );
}
