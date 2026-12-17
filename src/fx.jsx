import { useEffect, useRef, useState } from 'react';

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function Reveal({ children, className = '', delay = 0, y = 24, as: Tag = 'div' }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(reducedMotion);

  useEffect(() => {
    if (shown || !ref.current || typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold: 0.1, rootMargin: '0px 0px -36px 0px' },
    );
    io.observe(ref.current);
    return () => io.disconnect();
  }, [shown]);

  return (
    <Tag
      ref={ref}
      className={className}
      style={
        reducedMotion()
          ? undefined
          : {
              opacity: shown ? 1 : 0,
              transform: shown ? 'translate3d(0,0,0)' : `translate3d(0,${y}px,0)`,
              transition: `opacity 680ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms, transform 680ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms`,
              willChange: shown ? 'auto' : 'opacity, transform',
            }
      }
    >
      {children}
    </Tag>
  );
}

export function CountUp({ to = 0, duration = 1200, format }) {
  const ref = useRef(null);
  const [val, setVal] = useState(() => (reducedMotion() ? to : 0));
  const [started, setStarted] = useState(reducedMotion);

  useEffect(() => {
    if (started || !ref.current || typeof IntersectionObserver === 'undefined') {
      setStarted(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setStarted(true);
          io.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    io.observe(ref.current);
    return () => io.disconnect();
  }, [started]);

  useEffect(() => {
    if (!started) return undefined;
    if (reducedMotion()) {
      setVal(to);
      return undefined;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 4);
      setVal(Math.round(to * eased));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [started, to, duration]);

  return <span ref={ref}>{format ? format(val) : val}</span>;
}

export function Tilt({ children, className = '', max = 5 }) {
  const ref = useRef(null);

  const onMove = (e) => {
    if (reducedMotion() || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    ref.current.style.transform = `perspective(1100px) rotateX(${(-py * max * 2).toFixed(2)}deg) rotateY(${(px * max * 2).toFixed(2)}deg) translateZ(0)`;
  };

  const onLeave = () => {
    if (!ref.current) return;
    ref.current.style.transform = 'perspective(1100px) rotateX(0deg) rotateY(0deg) translateZ(0)';
  };

  return (
    <div
      ref={ref}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      className={className}
      style={{ transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)' }}
    >
      {children}
    </div>
  );
}

export function useSpotlight() {
  useEffect(() => {
    if (reducedMotion()) return undefined;
    const onMove = (e) => {
      const card = e.target.closest?.('.abc-spot');
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--spot-x', `${e.clientX - r.left}px`);
      card.style.setProperty('--spot-y', `${e.clientY - r.top}px`);
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    return () => document.removeEventListener('pointermove', onMove);
  }, []);
}

export function ScrollProgress() {
  const [p, setP] = useState(0);
  useEffect(() => {
    const update = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setP(max > 80 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] bg-transparent">
      <div
        className="h-full origin-left bg-gradient-to-r from-[#e54d2e] via-[#f59e0b] to-[#0f766e]"
        style={{ transform: `scaleX(${p})`, transition: 'transform 80ms linear' }}
      />
    </div>
  );
}

export function BackToTop() {
  const s = useScrolled(600);
  return (
    <button
      type="button"
      aria-label="Lên đầu trang"
      onClick={() => window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' })}
      className={`fixed bottom-6 right-6 z-40 grid size-11 cursor-pointer place-items-center rounded-full border border-stone-200 bg-white text-base font-bold text-[#111c38] shadow-lg transition-all duration-300 hover:-translate-y-1 hover:border-[#e54d2e] hover:text-[#e54d2e] ${
        s ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-4 opacity-0'
      }`}
    >
      ↑
    </button>
  );
}

export function Marquee({ items }) {
  const doubled = [...items, ...items];
  return (
    <div className="abc-marquee-wrap overflow-hidden border-y border-stone-200/80 bg-[#111c38] py-3.5 text-white" aria-hidden="true">
      <div className="abc-marquee-track flex w-max items-center gap-8 px-4 text-[13px] font-bold tracking-wide">
        {doubled.map((t, i) => (
          <span key={i} className="inline-flex items-center gap-8 whitespace-nowrap">
            <span>{t}</span>
            <span className="size-1.5 rounded-full bg-[#f59e0b]" />
          </span>
        ))}
      </div>
    </div>
  );
}

export function useScrolled(px = 12) {
  const [s, setS] = useState(false);
  useEffect(() => {
    const f = () => setS(window.scrollY > px);
    f();
    window.addEventListener('scroll', f, { passive: true });
    return () => window.removeEventListener('scroll', f);
  }, [px]);
  return s;
}

export function AmbientAura() {
  return null;
}

export function confetti() {
  if (reducedMotion() || typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9999';
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }
  const colors = ['#e54d2e', '#f59e0b', '#111c38', '#0d9488', '#2563eb'];
  const pieces = Array.from({ length: 42 }, () => ({
    x: canvas.width * (0.35 + Math.random() * 0.3),
    y: canvas.height * 0.45,
    vx: (Math.random() - 0.5) * 11,
    vy: -6 - Math.random() * 8,
    size: 5 + Math.random() * 5,
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.25,
    color: colors[Math.floor(Math.random() * colors.length)],
  }));
  let frame = 0;
  const tick = () => {
    frame++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.32;
      p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, 1 - frame / 65);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
      ctx.restore();
    }
    if (frame < 65) requestAnimationFrame(tick);
    else canvas.remove();
  };
  requestAnimationFrame(tick);
}
