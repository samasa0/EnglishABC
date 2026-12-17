import { useEffect, useState } from 'react';

/* Toàn bộ hiệu ứng động đã được tắt theo phong cách tĩnh Fintora Ice Blue */
export function Reveal({ children, className = '', as: Tag = 'div' }) {
  return <Tag className={className}>{children}</Tag>;
}

export function CountUp({ to = 0, format }) {
  return <span>{format ? format(to) : to}</span>;
}

export function Tilt({ children, className = '' }) {
  return <div className={className}>{children}</div>;
}

export function useSpotlight() {}

export function ScrollProgress() {
  return null;
}

export function BackToTop() {
  const s = useScrolled(700);
  if (!s) return null;
  return (
    <button
      type="button"
      aria-label="Lên đầu trang"
      onClick={() => scrollTo({ top: 0 })}
      className="fixed bottom-6 right-6 z-40 grid size-11 cursor-pointer place-items-center rounded-none border border-[#c6d9fc] bg-white text-lg font-bold text-[#132347] shadow-soft hover:bg-[#eef4ff]"
    >
      ↑
    </button>
  );
}

export function Marquee({ items }) {
  return (
    <div className="my-4 border-y border-[#dfe7f5] bg-[#eef4ff] py-3" aria-hidden="true">
      <div className="mx-auto flex max-w-6xl flex-wrap justify-center gap-x-6 gap-y-1 px-4 text-sm font-semibold text-[#364769]">
        {items.map((t, i) => <span key={i}>{t}</span>)}
      </div>
    </div>
  );
}

export function useScrolled(px = 12) {
  const [s, setS] = useState(false);
  useEffect(() => {
    const f = () => setS(scrollY > px);
    f();
    addEventListener('scroll', f, { passive: true });
    return () => removeEventListener('scroll', f);
  }, [px]);
  return s;
}

export function AmbientAura() {
  return null;
}

export function confetti() {}
