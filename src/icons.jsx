import {
  ArrowLeft, ArrowRight, ArrowsClockwise, ArrowCounterClockwise, Bell, BookOpen, Bookmarks, Bank, CalendarBlank, CalendarCheck, CalendarDots, CaretRight,
  ChalkboardTeacher, ChartLineUp, ChartPieSlice, ChatsCircle, CheckCircle, ClipboardText, Coins, CreditCard, DownloadSimple,
  EnvelopeOpen, FileCsv, FileXls, FileText, Globe, GraduationCap, HourglassMedium, Info, Key, Lightbulb, ListChecks, Lock, MapPin,
  Megaphone, PencilSimpleLine, PenNib, Path, Plus, Printer, PuzzlePiece, Question, ShieldCheck, SignOut, SlidersHorizontal, Sparkle,
  Star, Student, Target, Trash, UploadSimple, User, Users, UsersThree, Warning, WarningCircle, X, List,
  Phone, Clock, Envelope, FacebookLogo, YoutubeLogo, TiktokLogo, Quotes, Images, Trophy, Exam, MapTrifold, ChatCircleDots, SealCheck, Certificate, NavigationArrow, Eye, EyeSlash,
} from '@phosphor-icons/react';

/* Bộ biểu tượng nét mảnh đồng nhất (Phosphor – kiểu regular rõ nét ở kích thước nhỏ).
 * Tên giữ theo quy ước cũ (vd 'arrow-right', 'fa-bell') nên mã gọi không cần đổi. */
const MAP = {
  'arrow-left': ArrowLeft, 'arrow-right': ArrowRight, 'arrows-rotate': ArrowsClockwise, 'rotate-left': ArrowCounterClockwise,
  'arrow-right-from-bracket': SignOut, bell: Bell, 'book-open': BookOpen, building: Bank, bullhorn: Megaphone, bullseye: Target,
  'calendar-check': CalendarCheck, 'calendar-days': CalendarDots, 'calendar-week': CalendarBlank, 'chalkboard-user': ChalkboardTeacher,
  'chart-line': ChartLineUp, 'chart-pie': ChartPieSlice, 'chevron-right': CaretRight, 'circle-check': CheckCircle,
  'circle-exclamation': WarningCircle, 'circle-info': Info, 'circle-question': Question, 'clipboard-check': ClipboardText,
  comments: ChatsCircle, 'credit-card': CreditCard, download: DownloadSimple, 'envelope-open-text': EnvelopeOpen, 'file-csv': FileCsv, 'file-xls': FileXls,
  'file-signature': FileText, globe: Globe, 'graduation-cap': GraduationCap, 'hourglass-half': HourglassMedium, key: Key,
  lightbulb: Lightbulb, 'list-check': ListChecks, 'location-dot': MapPin, lock: Lock, 'pen-nib': PenNib, 'pen-to-square': PencilSimpleLine,
  plus: Plus, print: Printer, 'puzzle-piece': PuzzlePiece, route: Path, 'sack-dollar': Coins, 'shield-halved': ShieldCheck,
  sliders: SlidersHorizontal, star: Star, 'trash-can': Trash, 'triangle-exclamation': Warning, upload: UploadSimple, user: User,
  'user-graduate': Student, users: Users, 'users-gear': UsersThree, 'wand-magic-sparkles': Sparkle, xmark: X, bars: List, bookmarks: Bookmarks,
  phone: Phone, clock: Clock, envelope: Envelope, facebook: FacebookLogo, youtube: YoutubeLogo, tiktok: TiktokLogo, quote: Quotes, images: Images,
  trophy: Trophy, exam: Exam, map: MapTrifold, chat: ChatCircleDots, 'seal-check': SealCheck, certificate: Certificate, directions: NavigationArrow, eye: Eye, 'eye-slash': EyeSlash,
};

export function Icon({ name, className = '', weight = 'regular', size = '1.15em', ...p }) {
  const C = MAP[String(name).replace(/^fa-/, '')];
  return C ? <C aria-hidden="true" size={size} weight={weight} className={`inline-block shrink-0 ${className}`} {...p} /> : null;
}
