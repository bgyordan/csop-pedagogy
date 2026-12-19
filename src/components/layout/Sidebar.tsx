'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Fragment, useState, useEffect, cloneElement, isValidElement } from 'react'
import {
  LayoutDashboard, Users, FileText, BookOpen, ScrollText,
  Calendar, Shield, UserCircle, LogOut,
  Building2, Menu, X, GitBranch, BarChart3,
  Inbox, ClipboardList, ListChecks, FileSignature, FilePen, Package, Star, Globe, CalendarClock, ChevronDown, Images, Sprout, HeartPulse, Settings, GraduationCap, CalendarDays, School, FolderOpen, UserX, ClipboardCheck, ArrowLeftRight, Dumbbell, Wrench, Activity, IdCard, Library, MessagesSquare, Calculator, ShieldAlert, MonitorSmartphone, Bell, CalendarCheck, Award, BookMarked, BookUser, Landmark, Search, Lightbulb, Cake, HeartHandshake } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { UserRole, ROLE_LABELS } from '@/types'
import WhatsNewModal from './WhatsNewModal'
import CommandPalette from './CommandPalette'
import NavProgress from './NavProgress'
import NotificationBell from './NotificationBell'
import InstallApp from './InstallApp'
import ThemeToggle from './ThemeToggle'
import NavModeToggle from './NavModeToggle'
import TopNav, { type TopEntry } from './TopNav'
import { useFavorites, rememberVisit, type NavEntry } from './nav-memory'
import MobileNav, { useMobileNav, MobileNavSwitchOn, type MobileTab, type MobileGroup } from './MobileNav'
import { cn } from '@/lib/utils'
const SIDEBAR_BG = 'var(--sb-bg)'
const SIDEBAR_HOVER = 'var(--sb-hover)'
const TEXT_PRIMARY = 'var(--sb-text)'
const TEXT_SECONDARY = 'var(--sb-text2)'
const TEXT_MUTED = 'var(--sb-muted)'
interface NavItem {
  href: string
  label: string
  icon: React.ReactNode
  roles?: UserRole[]
  coordinatorOnly?: boolean
  councilOnly?: boolean
  incidentsTeam?: boolean   // Координационен съвет + координиращ екип + управата
   hideFromCoordinator?: boolean
  requiresClass?: boolean
  section?: string
  children?: NavItem[]
  defaultOpen?: boolean   // групата е отворена по подразбиране
  notMgmt?: boolean       // не за управата (тя го има в своя група)
  also?: string[]         // други адреси, при които пунктът свети (напр. табовете на профила)
  workshopLeader?: boolean // само за водещите на „Работилници за родители“ (по заповедта за годината)
}
const navItems: NavItem[] = [
  { href: '/dashboard', label: 'Начало', icon: <LayoutDashboard size={16} /> },
  // Моят профил — всичко лично на едно място: данни, класове, оценяване, контролна дейност, проф. портфолио, документи
  { href: '/profile', label: 'Моят профил', icon: <IdCard size={16} />, also: ['/my-files'] },
  // Онлайн стаи (ОРЕС) — на видно място, не в „За часа“: стаите на паралелките и линковете за родителите
  { href: '/rooms', label: 'Онлайн стаи', icon: <MonitorSmartphone size={16} />, roles: ['coordinator', 'psychologist', 'speech_therapist', 'rehabilitator', 'class_teacher', 'teacher', 'educator', 'admin', 'zdud', 'director'] },
  // Генератор на заповеди — на видно място за ръководството (иначе е само вътре в „Заповеди“)
  { href: '/orders/generator', label: 'Генератор на заповеди', icon: <FilePen size={16} />, roles: ['admin', 'director', 'zdud'] },
  // ── УПРАВАТА: основните регистри в една група, отворена по подразбиране ──
  // (инструментите за децата — PECS, РЕМЕЛКА, материали, банка с уроци… — са в „За часа“, както при колегите)
  {
    href: '#school',
    label: 'Училище',
    icon: <School size={16} />,
    roles: ['admin', 'zdud', 'director'],
    defaultOpen: true,
    children: [
      { href: '/students', label: 'Ученици', icon: <Users size={14} />, roles: ['admin', 'zdud', 'director'] },
      { href: '/classes', label: 'Паралелки', icon: <BookOpen size={14} />, roles: ['admin', 'director', 'zdud'] },
      { href: '/staff', label: 'Служители', icon: <UserCircle size={14} />, roles: ['admin', 'director', 'zdud'] },
      // само ръководството и деловодството — колегите не виждат кой кога е роден
      { href: '/birthdays', label: 'Рождени и имени дни', icon: <Cake size={14} />, roles: ['admin', 'director', 'zdud'] },
      { href: '/reports/hub', label: 'Справки', icon: <BarChart3 size={14} />, roles: ['admin', 'zdud', 'director'] },
      // дневник на случаите (тормоз и поведение)
      { href: '/incidents', label: 'Дневник случаи', icon: <ShieldAlert size={14} />, roles: ['admin', 'zdud', 'director'] },
      // заседания на педагогическия съвет и общото събрание — дневен ред, кворум, решения, Книга с протоколи
      { href: '/meetings', label: 'ПС и Общо събрание', icon: <Landmark size={14} />, roles: ['admin', 'zdud', 'director'] },
      { href: '/facilities', label: 'Материална база', icon: <Wrench size={14} />, roles: ['admin', 'zdud', 'director'] },
    ],
  },
  // Контрол и развитие на персонала: посещения на час, проверки, ДТВ, атестиране, портфолио
  {
    href: '#control',
    label: 'Контрол и развитие',
    icon: <ClipboardCheck size={16} />,
    roles: ['admin', 'zdud', 'director'],
    children: [
      // посещения на час (контролна дейност) — учителите избират ден, управата вижда графика
      { href: '/visits', label: 'Посещения на час', icon: <CalendarCheck size={14} />, roles: ['admin', 'zdud', 'director'] },
      // контролна дейност — проверки, констативни протоколи, Книга (ЗДАСД вижда, ако директорът го е определил за проверяващ)
      { href: '/control', label: 'Контролна дейност', icon: <ClipboardCheck size={14} />, roles: ['admin', 'zdud', 'director'] },
      // оценяване на персонала — ДТВ за постигнати резултати и други оценки (карти, комисия, протоколи, суми)
      { href: '/evaluation', label: 'ДТВ и оценки', icon: <Award size={14} />, roles: ['admin', 'zdud', 'director'] },
      // атестиране по Наредба № 15 — кой подлежи (регистър), атестационна комисия, самооценка, карти
      { href: '/attestation', label: 'Атестиране', icon: <BookMarked size={14} />, roles: ['admin', 'zdud', 'director'] },
      // професионално портфолио на служителите (обобщение, квалификация) и моето
      { href: '/pro-portfolio', label: 'Проф. портфолио', icon: <BookUser size={14} />, roles: ['admin', 'zdud', 'director'] },
    ],
  },
  // ── КОЛЕГИТЕ (учители, възпитатели, терапевти): групи по това, за какво ползват менюто ──
  // Децата: учениците, паспортите, развитието, анкетите
  {
    href: '#kids',
    label: 'Децата',
    icon: <Users size={16} />,
    children: [
      { href: '/students', label: 'Ученици', icon: <Users size={14} />, roles: ['coordinator', 'psychologist', 'speech_therapist', 'rehabilitator', 'class_teacher', 'teacher', 'educator'] },
      // паспортите на децата, с които работя — за печат
      { href: '/passports', label: 'Паспорти', icon: <IdCard size={14} />, roles: ['coordinator', 'psychologist', 'speech_therapist', 'rehabilitator', 'class_teacher', 'teacher', 'educator', 'admin', 'zdud', 'director'] },
      { href: '/development', label: 'Развитие', icon: <Sprout size={14} />, roles: ['psychologist'] },
      // двигателна оценка (ФВС) — групова карта; индивидуалната е в досието → Развитие
      { href: '/development/motor', label: 'Двигателна оценка', icon: <Activity size={14} />, roles: ['class_teacher', 'teacher', 'educator', 'rehabilitator', 'psychologist', 'speech_therapist', 'admin', 'zdud', 'director'] },
      { href: '/surveys', label: 'Анкети на новите деца', icon: <ClipboardList size={14} />, roles: ['psychologist', 'speech_therapist', 'rehabilitator'] },
    ],
  },
  // За часа: инструментите и материалите за работа с децата
  {
    href: '#lesson',
    label: 'За часа',
    icon: <Lightbulb size={16} />,
    children: [
      // обща библиотека: работни листове, табла, игри — търсене и печат
      { href: '/materials', label: 'Материали', icon: <Library size={14} />, roles: ['coordinator', 'psychologist', 'speech_therapist', 'rehabilitator', 'class_teacher', 'teacher', 'educator', 'admin', 'zdud', 'director'] },
      // готови уроци от колегите — анонимно, по предмет и възраст
      { href: '/lesson-bank', label: 'Банка с уроци', icon: <Lightbulb size={14} />, roles: ['coordinator', 'psychologist', 'speech_therapist', 'rehabilitator', 'class_teacher', 'teacher', 'educator', 'admin', 'zdud', 'director'] },
      { href: '/pecs', label: 'PECS', icon: <MessagesSquare size={14} />, roles: ['coordinator', 'psychologist', 'speech_therapist', 'rehabilitator', 'class_teacher', 'teacher', 'educator', 'admin', 'zdud', 'director'] },
      { href: '/remelka', label: 'РЕМЕЛКА', icon: <Calculator size={14} />, roles: ['coordinator', 'psychologist', 'speech_therapist', 'rehabilitator', 'class_teacher', 'teacher', 'educator', 'admin', 'zdud', 'director'] },
      { href: '/visual-schedule', label: 'Визуален график', icon: <Images size={14} />, roles: ['class_teacher', 'teacher', 'educator', 'admin', 'zdud', 'director'] },
      // стаите на паралелките (грипна ваканция) — материали за родителите по личен линк
    ],
  },
  // Моята работа: разписание, ИУП, терапии
  {
    href: '#mywork',
    label: 'Моята работа',
    icon: <CalendarDays size={16} />,
    defaultOpen: true,   // най-ползваното — отворено по подразбиране (за управата групата я няма)
    children: [
      { href: '/my-schedule', label: 'Разписание', icon: <CalendarDays size={14} />, roles: ['class_teacher', 'teacher', 'educator'] },
      { href: '/absences', label: 'Реализация на ИУП', icon: <Calendar size={14} />, roles: ['class_teacher'] },
      { href: '/my-activities', label: 'Списък за терапия', icon: <HeartPulse size={14} />, roles: ['psychologist', 'speech_therapist', 'rehabilitator'] },
      { href: '/reports', label: 'Справки', icon: <BarChart3 size={14} />, roles: ['psychologist', 'speech_therapist', 'rehabilitator'] },
    ],
  },
  // Атестиране и развитие — професионалното портфолио (трупа се през годините) и атестирането (моите карти,
  // кога ми предстои). Управата ги има в „Управление“ (портфолиата на всички, регистър, кампании).
  {
    href: '#growth',
    label: 'Атестиране и развитие',
    icon: <BookUser size={16} />,
    children: [
      { href: '/pro-portfolio', label: 'Професионално портфолио', icon: <BookUser size={14} />, roles: ['coordinator', 'psychologist', 'speech_therapist', 'rehabilitator', 'class_teacher', 'teacher', 'educator'] },
      { href: '/attestation', label: 'Атестиране', icon: <BookMarked size={14} />, roles: ['coordinator', 'psychologist', 'speech_therapist', 'rehabilitator', 'class_teacher', 'teacher', 'educator'] },
    ],
  },
  // Лекторски: всичко за заплащането — замествания, над норматив и отпуск по НП (както при управата)
  {
    href: '#lecturer',
    label: 'Лекторски',
    icon: <GraduationCap size={16} />,
    children: [
      // едно място: бутонът за декларациите (един файл с всички видове) + моите замествания и часове над норматив
      // логопедите също имат лекторски над норматив (своя декларация „По Образец 1“)
      { href: '/my-lecturer', label: 'Моите лекторски', icon: <GraduationCap size={14} />, roles: ['class_teacher', 'teacher', 'educator', 'speech_therapist'] },
      // водещите по заповедта (психолози и др.) — по 8,18 € на астрономически час
      { href: '/my-workshops', label: 'Работилници за родители', icon: <HeartHandshake size={14} />, workshopLeader: true },
    ],
  },
  // Документи — за всички (Портфолио — без помощния персонал)
  {
    href: '#documents',
    label: 'Документи',
    icon: <FileText size={16} />,
    children: [
      { href: '/templates', label: 'Образци', icon: <FileText size={14} /> },
      { href: '/normative-docs', label: 'Документи в ЦСОП', icon: <ScrollText size={14} /> },
      { href: '/council', label: 'За съгласуване', icon: <ClipboardCheck size={14} /> },
      // дневен ред на предстоящите заседания, протоколите и моите решения за изпълнение
      { href: '/meetings', label: 'ПС и Общо събрание', icon: <Landmark size={14} />, roles: ['coordinator', 'psychologist', 'speech_therapist', 'rehabilitator', 'class_teacher', 'teacher', 'educator', 'secretary'] },
      // Констативните протоколи, Оценяването (ДТВ, атестиране) и Професионалното портфолио на колегите са в „Моят профил“
      // кабинети, проекти, събития и материали със снимки (бившето „Портфолио“; професионалното е в „Атестиране и развитие“)
      { href: '/portfolio', label: 'Кабинети и дейности', icon: <Images size={14} />, roles: ['coordinator', 'psychologist', 'speech_therapist', 'rehabilitator', 'class_teacher', 'teacher', 'educator', 'admin', 'zdud', 'director'] },
    ],
  },
  // Сграда — физкултурен салон и сигнали за помещенията (управата има салона в „Учебен процес“, базата — отделен ред)
  {
    href: '#building',
    label: 'Сграда',
    icon: <Building2 size={16} />,
    children: [
      { href: '/gym-schedule', label: 'Физк. салон', icon: <Dumbbell size={14} />, roles: ['coordinator', 'psychologist', 'speech_therapist', 'rehabilitator', 'class_teacher', 'teacher', 'educator', 'support'] },
      { href: '/facilities', label: 'Материална база', icon: <Wrench size={14} />, roles: ['coordinator', 'psychologist', 'speech_therapist', 'rehabilitator', 'class_teacher', 'teacher', 'educator', 'support'] },
    ],
  },
  {
    href: '#process',
    label: 'Учебен процес',
    icon: <Calendar size={16} />,
    roles: ['admin', 'zdud', 'director'],
    children: [
      { href: '/schedules', label: 'Разписания', icon: <CalendarClock size={14} />, roles: ['admin', 'zdud', 'director'] },
      // ИФО децата днес — какво имат, при кого, кой замества (само преглед)
      { href: '/ifo-today', label: 'ИФО днес', icon: <CalendarClock size={14} />, roles: ['admin', 'zdud', 'director'] },
      // нареждане по учебния план (НЕИСПУО): по паралелки, колко остава, утвърждаване, копиране I → II срок
      { href: '/schedule-plan', label: 'Разписание по план', icon: <CalendarClock size={14} />, roles: ['admin', 'zdud', 'director'] },
      // „Моето разписание“ на управата е в „Моят профил“ → Бърз достъп
      { href: '/absences', label: 'Реализация на ИУП', icon: <Calendar size={14} />, roles: ['admin', 'director', 'zdud'] },
      { href: '/admin/tasks', label: 'График срокове', icon: <CalendarClock size={14} />, roles: ['admin', 'zdud', 'director'] },
      { href: '/school-calendar', label: 'Учебен календар', icon: <CalendarDays size={14} />, roles: ['admin', 'zdud', 'director'] },
      { href: '/duties', label: 'Дежурства', icon: <CalendarDays size={14} />, roles: ['admin', 'director', 'zdud'] },
      { href: '/gym-schedule', label: 'Физк. салон', icon: <Dumbbell size={14} />, roles: ['admin', 'zdud', 'director'] },
    ],
  },
  { href: '/bullying-council', label: 'К. Съвет', icon: <Shield size={16} />, councilOnly: true },
  // дневник на случаите (тормоз и поведение) — Координационният съвет, координиращият екип, управата и класните ръководители
  { href: '/incidents', label: 'Дневник случаи', icon: <ShieldAlert size={16} />, incidentsTeam: true, notMgmt: true },
  // ежедневна работа — на първо ниво (досега беше скрито в „Лекторски“)
  { href: '/substitutions', label: 'Отсъствия и замествания', icon: <UserX size={16} />, roles: ['admin', 'zdud', 'director'] },
  {
    href: '#lecturer-mgmt',
    label: 'Лекторски',
    icon: <GraduationCap size={16} />,
    roles: ['admin', 'zdud', 'director'],
    children: [
      // два екрана с табове: планиране (разпределение · график · по учебен план) и отчитане (декларации · МОН)
      { href: '/lecturer', label: 'Над норматив', icon: <GraduationCap size={14} />, roles: ['admin', 'zdud', 'director'], also: ['/lecturer-schedule', '/reports/lecturer-plan'] },
      { href: '/lecturer-check', label: 'Отчитане лекторски', icon: <ListChecks size={14} />, roles: ['admin', 'zdud', 'director'], also: ['/mon-export'] },
    ],
  },
  {
    href: '#coordinating',
    label: 'Координиращ екип',
    icon: <Star size={16} />,
    roles: ['admin', 'zdud', 'director'],
    coordinatorOnly: true,
    children: [
      { href: '/admin/coordinating-team', label: 'Заседания и документи', icon: <ClipboardList size={14} />, roles: ['admin', 'zdud', 'director'], coordinatorOnly: true },
      { href: '/admin/eplr-assignment', label: 'Разпределение ЕПЛР', icon: <GitBranch size={14} />, roles: ['admin', 'zdud'], coordinatorOnly: true },
      { href: '/admin/therapists', label: 'Терапевти', icon: <HeartPulse size={14} />, roles: ['admin', 'zdud', 'director'], coordinatorOnly: true },
      { href: '/admin/coud', label: 'ЦОУД групи', icon: <Users size={14} />, roles: ['admin', 'zdud', 'director'], coordinatorOnly: true },
      { href: '/reports/hub', label: 'Справки и писма', icon: <BarChart3 size={14} />, roles: [], coordinatorOnly: true },
      { href: '/surveys', label: 'Анкети на новите деца', icon: <ClipboardList size={14} />, roles: ['admin', 'zdud', 'director'], coordinatorOnly: true },
      { href: '/admin/eplr-schedule', label: 'График ЕПЛР', icon: <CalendarClock size={14} />, roles: ['admin', 'zdud', 'director'], coordinatorOnly: true },
      { href: '/development', label: 'Развитие на децата', icon: <Sprout size={14} />, roles: ['admin', 'zdud', 'director'], coordinatorOnly: true },
    ],
  },
  // Администрация (рядко: структура, предмети, училища, съобщения, нова година…) — един ред най-долу
  { href: '/admin', label: 'Администрация', icon: <Settings size={16} />, roles: ['admin', 'zdud'] },
  { href: '/correspondence', label: 'Регистър', icon: <Inbox size={16} />, roles: ['admin', 'director', 'zdud', 'secretary'], section: 'delo' },
  { href: '/orders', label: 'Заповеди', icon: <ClipboardList size={16} />, roles: ['admin', 'director', 'zdud', 'secretary'], section: 'delo' },
  // деловодството: ежедневните — веднага под регистъра и заповедите (Ванина — отсъствията, Марина — отчитането)
  { href: '/substitutions', label: 'Отсъствия и замествания', icon: <UserX size={16} />, roles: ['secretary'], section: 'delo' },
  { href: '/lecturer-check', label: 'Отчитане лекторски', icon: <ListChecks size={16} />, roles: ['secretary'], section: 'delo' },
  { href: '/contracts', label: 'Договори', icon: <FileSignature size={16} />, roles: ['admin', 'director', 'zdud', 'secretary'], section: 'delo' },
  // „Обществени поръчки“ — скрито: поръчките се водят в АОП (страницата /procurements и данните остават)
  // { href: '/procurements', label: 'Обществени поръчки', icon: <Package size={16} />, roles: ['admin', 'director', 'zdud', 'secretary'], section: 'delo' },
  { href: '/site-docs', label: 'Сайт', icon: <Globe size={16} />, roles: ['admin', 'director', 'zdud', 'secretary'], section: 'delo' },
  // съобщения до колегите (изскачат веднъж като листче) — деловодството ги пише; управата ги има в „Администрация“
  { href: '/admin/announcements', label: 'Съобщения', icon: <Bell size={16} />, roles: ['secretary'], section: 'delo' },
  { href: '/portfolio', label: 'Кабинети и дейности', icon: <Images size={16} />, roles: ['secretary'], section: 'delo' },
  { href: '/facilities', label: 'Материална база', icon: <Wrench size={16} />, roles: ['secretary'], section: 'delo' },
  // документите от училищата (имейл) → кутия → училище или досие на дете
  { href: '/exchange', label: 'Обмен с училища', icon: <ArrowLeftRight size={16} />, roles: ['admin', 'director', 'zdud', 'secretary'], section: 'delo' },
  // Секретар: „Още“ (под Деловодство, свито по подразбиране) — подредено по смисъл
  { href: '/students', label: 'Ученици', icon: <Users size={16} />, roles: ['secretary'], section: 'settings' },
  { href: '/students/documents', label: 'Досиета', icon: <FileText size={16} />, roles: ['secretary'], section: 'settings' },
  { href: '/admin/schools', label: 'Училища', icon: <School size={16} />, roles: ['secretary'], section: 'settings' },
  { href: '/lecturer-schedule', label: 'График лекторски', icon: <CalendarDays size={16} />, roles: ['secretary'], section: 'settings' },
  { href: '/duties', label: 'Дежурства', icon: <CalendarDays size={16} />, roles: ['secretary'], section: 'settings' },
  { href: '/birthdays', label: 'Рождени и имени дни', icon: <Cake size={16} />, roles: ['secretary'], section: 'settings' },
  { href: '/templates', label: 'Образци на документи', icon: <FileText size={16} />, roles: ['secretary'], section: 'settings' },
  { href: '/reports/hub', label: 'Справки', icon: <BarChart3 size={16} />, roles: ['secretary'], section: 'settings' },
  { href: '/gym-schedule', label: 'Физк. салон', icon: <Dumbbell size={16} />, roles: ['secretary'], section: 'settings' },
]
interface SidebarProps {
  therapyRole?: string | null   // втора, терапевтична роля (ако не е подадена — зарежда се за влезлия)
  userRole: UserRole
  userName: string
  userEmail: string
    isCoordinator?: boolean
  hasClass?: boolean
  userPosition?: string
}
export function Sidebar({ userRole, userName, userEmail, isCoordinator = false, userPosition = '', hasClass: hasClassProp, therapyRole: therapyRoleProp }: SidebarProps) {
  const pathname = usePathname()
  // страницата принадлежи на по-точен ред от менюто (напр. /orders/generator, не /orders) → по-общият не свети
  const allHrefs = navItems.flatMap(i => [i.href, ...(i.children || []).map(k => k.href)]).filter(h => h.startsWith('/'))
  const moreSpecific = (h: string) => allHrefs.some(x => x.length > h.length && x.startsWith(h + '/') && (pathname === x || pathname.startsWith(x + '/')))
  const router = useRouter()
  const supabase = createClient()
   const [mobileOpen, setMobileOpen] = useState(false)
  // Акордеон: отворена е само една група наведнъж
  const [openKey, setOpenKey] = useState<string | null>(null)
  // Групите са свити за всички (акордеон): отворена е само тази на текущата страница, а на таблото — групата по подразбиране
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [topUserOpen, setTopUserOpen] = useState(false)   // профилът в горната лента (менюто горе)
  // Бързо търсене (Ctrl+K / ⌘K, или „/“ извън поле за писане)
  const [paletteOpen, setPaletteOpen] = useState(false)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null
      const typing = !!t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K' || e.key === 'л' || e.key === 'Л')) {
        e.preventDefault(); setPaletteOpen(o => !o)
      } else if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault(); setPaletteOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const { favorites, isFav, toggle: toggleFav } = useFavorites()
  // Свит сайдбар (само иконки) — помни се в браузъра
  const [mini, setMini] = useState(false)
  useEffect(() => { try { setMini(localStorage.getItem('sb-mini') === '1') } catch {} }, [])
  // На телефон менюто винаги е пълно
  const isMini = mini && !mobileOpen
  function toggleMini() { setMini(m => { try { localStorage.setItem('sb-mini', m ? '0' : '1') } catch {}; return !m }) }
  function toggleKey(key: string) {
    setOpenKey(k => {
      const next = k === key ? null : key
      // след разгъването (250ms) — да се вижда цялата група; без плавно превъртане при „намалено движение“
      const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      if (next) setTimeout(() => document.getElementById(`nav-${next}`)?.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' }), 260)
      return next
    })
  }
  const [isCouncil, setIsCouncil] = useState(false)
  const [hasClassNow, setHasClassNow] = useState(false)
  // водещ на „Работилници за родители“ за текущата година (без SQL файла — просто не)
  const [isWorkshopLeader, setIsWorkshopLeader] = useState(false)
  useEffect(() => {
    let active = true
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const [{ data: prof }, { data: cy }] = await Promise.all([
        supabase.from('staff_profiles').select('id').eq('user_id', user.id).maybeSingle(),
        supabase.from('academic_years').select('id').eq('is_current', true).maybeSingle(),
      ])
      if (!prof || !cy) return
      const { data, error } = await supabase.from('parent_workshop_leaders').select('staff_id')
        .eq('academic_year_id', (cy as any).id).eq('staff_id', (prof as any).id).limit(1)
      if (active && !error) setIsWorkshopLeader((data || []).length > 0)
    })()
    return () => { active = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let active = true
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const { data: prof } = await supabase.from('staff_profiles').select('id').eq('user_id', user.id).maybeSingle()
      if (!prof) return
      // само текущата година — както проверяват и самите страници (incident_is_council, класен с паралелка)
      const { data: cy } = await supabase.from('academic_years').select('id').eq('is_current', true).maybeSingle()
      if (!cy) return
      const [{ data }, { data: cls }] = await Promise.all([
        supabase.from('bullying_council_members').select('id').eq('staff_id', prof.id).eq('academic_year_id', cy.id).limit(1),
        // „по образец“: my_staff_ids() = аз + титулярите, на чието място съм днес (без SQL файла — само аз)
        supabase.rpc('my_staff_ids').then(({ data: ids }: any) =>
          supabase.from('class_teacher_assignments').select('class_id').in('staff_id', Array.isArray(ids) && ids.length ? ids : [prof.id]).eq('academic_year_id', cy.id).limit(1)),
      ])
      if (!active) return
      setIsCouncil((data || []).length > 0)
      setHasClassNow((cls || []).length > 0)
    })()
    return () => { active = false }
  }, [])
     
  useEffect(() => { setMobileOpen(false) }, [pathname])
  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => { document.body.style.overflow = '' }
  }, [mobileOpen])
  async function handleLogout() {
    // изход само от този браузър — сесиите на другите устройства остават
    await supabase.auth.signOut({ scope: 'local' })
    router.push('/auth/login')
  }
  const isSecretary = userRole === 'secretary'
  const isMgmt = ['admin', 'zdud', 'director'].includes(userRole)
  // Втора, терапевтична роля (напр. ЗДУД + логопед): добавят се само терапевтичните пунктове,
  // без да се дублира останалото меню на основната роля
  // therapyRoleProp — подаден от страницата (напр. при „Виж като…“ — на гледания служител); иначе — моята
  const [therapyRoleOwn, setTherapyRole] = useState<string | null>(null)
  const therapyRole = therapyRoleProp !== undefined ? therapyRoleProp : therapyRoleOwn
  useEffect(() => {
    if (therapyRoleProp !== undefined) return
    let off = false
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user || off) return
      supabase.from('staff_profiles').select('therapy_role').eq('user_id', user.id).maybeSingle()
        .then(({ data }) => { if (!off) setTherapyRole((data as any)?.therapy_role || null) })
    })
    return () => { off = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Класен без паралелка за годината не вижда пунктовете за класа. Таблото подава hasClass;
  // на другите страници се проверява тук, за да е менюто еднакво навсякъде.
  const [hasClassOwn, setHasClassOwn] = useState(true)
  const hasClass = hasClassProp !== undefined ? hasClassProp : hasClassOwn
  useEffect(() => {
    if (hasClassProp !== undefined || userRole !== 'class_teacher') return
    let off = false
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user || off) return
      const [{ data: prof }, { data: cy }] = await Promise.all([
        supabase.from('staff_profiles').select('id').eq('user_id', user.id).maybeSingle(),
        supabase.from('academic_years').select('id').eq('is_current', true).maybeSingle(),
      ])
      if (!prof || !cy || off) return
      const { data: ids } = await supabase.rpc('my_staff_ids')   // „по образец“ — и паралелката на титуляря
      const { count } = await supabase.from('class_teacher_assignments').select('*', { count: 'exact', head: true })
        .in('staff_id', Array.isArray(ids) && ids.length ? ids : [(prof as any).id]).eq('academic_year_id', (cy as any).id)
      if (!off) setHasClassOwn((count || 0) > 0)
    })()
    return () => { off = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const THERAPY_ITEMS = ['/my-activities', '/surveys']
  // Координаторът вижда СВОЕТО меню (по основната си роля) + групата „Координиращ екип“.
  // По-рано тук се добавяше и ролята 'zdud' → координаторът виждаше цялото меню на ЗДУД.
  const effectiveRoles: UserRole[] = [userRole]
    function canSee(item: NavItem): boolean {
    if (item.href === '/dashboard') return true
    if (item.workshopLeader) return isWorkshopLeader
    if (isSecretary) return item.section === 'delo' || item.section === 'settings'
     if (item.hideFromCoordinator && isCoordinator) return false
    if (item.notMgmt && isMgmt) return false
    if (item.requiresClass && !hasClass) return false
    if (item.coordinatorOnly && isCoordinator) return true
    // К. съвет: за админ/ЗДУД е в „Администрация“; в менюто остава за членовете на съвета и директора
    if (item.incidentsTeam) return isCouncil || isCoordinator || hasClassNow || ['admin', 'zdud', 'director'].includes(userRole)
    if (item.councilOnly) return (isCouncil || userRole === 'director') && !['admin', 'zdud'].includes(userRole)
    if (therapyRole && THERAPY_ITEMS.includes(item.href) && item.roles?.includes(therapyRole as UserRole)) return true
    if (!item.roles) return true
    return item.roles.some(r => effectiveRoles.includes(r))
  }
  const visibleItems = navItems
    .map(item => item.children
      ? { ...item, children: item.children.filter(canSee) }
      : item)
    .filter(item => item.children ? item.children.length > 0 : canSee(item))
  // Всички страници, които човекът вижда в менюто — за бързото търсене и „Последно отваряни“
  const pageEntries: NavEntry[] = (() => {
    const out: NavEntry[] = []
    const seen = new Set<string>()
    const add = (href: string, label: string, group?: string) => {
      if (href.startsWith('#') || seen.has(href)) return
      seen.add(href); out.push({ href, label, group })
    }
    for (const it of visibleItems) {
      if (it.children) it.children.forEach(k => add(k.href, k.label, it.label))
      else add(it.href, it.label, it.section === 'delo' ? 'Деловодство' : undefined)
    }
    // Календарът не е ред в менюто — иконка до профила долу; в търсенето остава
    add('/calendar', 'Календар')
    add('/profile', 'Моят профил'); add('/my-files', 'Моите документи'); add('/profile?tab=security', 'Вход и парола', 'Моят профил')
    return out
  })()
  useEffect(() => {
    const hit = pageEntries.find(p => p.href === pathname)
    if (hit && hit.href !== '/dashboard') rememberVisit({ href: hit.href, label: hit.label })
  }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps
  // Иконата на всяка страница — за „Любими“ (по-лесно се разпознават от еднаквите звездички)
  const iconByHref = new Map<string, React.ReactNode>()
  for (const it of visibleItems) {
    if (it.children) it.children.forEach(k => iconByHref.set(k.href, k.icon))
    else iconByHref.set(it.href, it.icon)
  }
  const smallIcon = (n: React.ReactNode) => isValidElement(n) ? cloneElement(n as React.ReactElement<any>, { size: 14 }) : n
  // Звездичка до реда — добавя/маха от „Любими“ направо от менюто (досега — само от търсенето)
  function FavStar({ href, label }: { href: string; label: string }) {
    if (isMini || href.startsWith('#')) return null
    const on = isFav(href)
    return (
      <button type="button" onClick={e => { e.preventDefault(); e.stopPropagation(); toggleFav({ href, label }) }}
        aria-label={on ? `Махни „${label}“ от Любими` : `Добави „${label}“ в Любими`} title={on ? 'Махни от Любими' : 'Добави в Любими'}
        className={cn('absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 grid place-items-center rounded-full transition-opacity hover:bg-[rgba(15,34,64,0.06)]',
          on ? 'text-amber-500 opacity-100' : 'text-[#6b8db0] opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100')}>
        <Star size={13} fill={on ? 'currentColor' : 'none'} />
      </button>
    )
  }
  // Общ вид на пункт: активният е с лек тъмносин фон и черта отляво; посочване — лек овал под реда (.sb-pill)
  // Шрифтът е като в цялата система (Inter), обикновени букви — четимо и на по-малък екран.
  // Редовете са ленти от край до край; активният е бяла лента с черта отляво — веднага се вижда къде си.
  // main — горно ниво · sub — в група (с отстъп до линията) · fav — любими (без отстъп)
  const itemCls = (active: boolean, size: 'main' | 'sub' | 'fav' = 'main') => cn(
    'sb-font flex items-center gap-2.5 transition-colors leading-snug',
    isMini
      ? 'justify-center px-0 py-2 rounded-xl border text-[14px]'
      : size === 'main' ? 'px-5 py-2 text-[14px]' : size === 'sub' ? 'pl-11 pr-5 py-1.5 text-[13.5px]' : 'px-5 py-1.5 text-[13.5px]',
    active
      ? cn('sb-active bg-white text-[#0f2240]', isMini ? 'border-[rgba(15,34,64,0.28)]' : 'shadow-[inset_3px_0_0_#1e4070,0_1px_2px_rgba(15,34,64,0.08)]')
      : cn('text-[#1f3d63] hover:text-[#0f2240]', isMini ? 'border-transparent hover:bg-[rgba(15,34,64,0.06)]' : cn('sb-pill', size === 'sub' && 'sb-pill-sub'))
  )
  const iconCls = (active: boolean) => cn('sb-ico flex-shrink-0', active ? 'text-[#0f2240]' : 'text-[#4a7fa8]')

  // Вика се като функция (NavGroup({ item })), не като <NavGroup/>: дефинирана е вътре в Sidebar и като компонент
  // се монтираше наново при всяко рендериране — тогава разгъването не може да е плавно. Без hooks вътре!
  function NavGroup({ item }: { item: NavItem }) {
    const kids = item.children || []
    const kidActive = (k: NavItem) => [k.href, ...(k.also || [])].some(h => pathname === h || (pathname.startsWith(h + '/') && !moreSpecific(h)))
    const hasActiveChild = kids.some(kidActive)
    const open = openKey === item.href && !isMini
    return (
      <div id={`nav-${item.href}`}>
        <button
          type="button"
          title={isMini ? item.label : undefined}
          onClick={() => {
            if (isMini) { toggleMini(); setOpenKey(item.href) }
            else toggleKey(item.href)
          }}
          className={cn(itemCls(hasActiveChild && !open), 'w-full text-left')}
        >
          <span className={iconCls(hasActiveChild)}>{item.icon}</span>
          {!isMini && <span className="flex-1">{item.label}</span>}
          {!isMini && <ChevronDown size={14} className="text-[#4a7fa8] transition-transform" style={{ transform: open ? 'rotate(180deg)' : 'none' }} />}
        </button>
        {/* плавно разгъване (решетка 0fr → 1fr); затворената група е inert — не се стига с Tab */}
        <div className="fold" data-open={open ? 'true' : 'false'}>
          <div inert={!open}>
          <div className="relative my-0.5 space-y-0.5">
            <div className="absolute left-[28px] top-1 bottom-1 w-px bg-[rgba(15,34,64,0.14)] pointer-events-none" />
            {kids.map(kid => {
              const active = kidActive(kid)
              return (
                <div key={kid.href} className="relative group/row">
                  <Link href={kid.href} onClick={() => setMobileOpen(false)} className={cn(itemCls(active, 'sub'), 'pr-9')}>
                    <span className={iconCls(active)}>{kid.icon}</span>
                    <span className="flex-1">{kid.label}</span>
                  </Link>
                  <FavStar href={kid.href} label={kid.label} />
                </div>
              )
            })}
          </div>
          </div>
        </div>
      </div>
    )
  }
  const mainItems = visibleItems.filter(item => !item.section)
  const deloItems = visibleItems.filter(item => item.section === 'delo')
  // управата: деловодството е една група „Деловодство“ (секретарят го има плоско)
  const deloGroup: NavItem | null = isMgmt && deloItems.length
    ? { href: '#delo', label: 'Деловодство', icon: <Inbox size={16} />,
        children: deloItems.map(i => ({ ...i, icon: isValidElement(i.icon) ? cloneElement(i.icon as React.ReactElement<any>, { size: 14 }) : i.icon })) }
    : null
  const settingsItems = visibleItems.filter(item => item.section === 'settings')
  const settingsActive = settingsItems.some(i => pathname === i.href || pathname.startsWith(i.href + '/'))
  const isActive = (h: string) => pathname === h || (pathname.startsWith(h + '/') && !moreSpecific(h))
  // Менюто горе: същите групи; логото води към Начало, „Моят профил“ е в профила вдясно
  const toTop = (i: NavItem): TopEntry => ({
    key: i.href, label: i.label, icon: i.icon,
    ...(i.children ? { children: i.children.map(k => ({ href: k.href, label: k.label, icon: smallIcon(k.icon) })) } : { href: i.href }),
  })
  const topEntries: TopEntry[] = [
    ...(favorites.length ? [{ key: '#fav', label: 'Любими', icon: <Star size={16} className="text-amber-500" fill="currentColor" />,
      children: favorites.map(f => ({ href: f.href, label: f.label, icon: iconByHref.has(f.href) ? smallIcon(iconByHref.get(f.href)) : <Star size={14} /> })) }] : []),
    ...mainItems.filter(i => i.href !== '/dashboard' && i.href !== '/profile').map(toTop),
    ...(deloGroup ? [toTop(deloGroup)]
      : deloItems.length ? [{ key: '#delo', label: 'Деловодство', icon: <Inbox size={16} />, children: deloItems.map(i => ({ href: i.href, label: i.label, icon: smallIcon(i.icon) })) }] : []),
    ...(settingsItems.length ? [{ key: '#other', label: 'Други', icon: <ListChecks size={16} />, children: settingsItems.map(i => ({ href: i.href, label: i.label, icon: smallIcon(i.icon) })) }] : []),
  ]
  // При смяна на страницата — отвори групата/секцията, в която е тя (останалите се свиват)
  useEffect(() => {
    const grp = [...mainItems, ...(deloGroup ? [deloGroup] : [])].find(i => i.children?.some(k => isActive(k.href)))
    if (grp) setOpenKey(grp.href)
    else if (deloItems.some(i => isActive(i.href)) || settingsActive) setOpenKey(null)
    else setOpenKey(k => k ?? (mainItems.find(i => i.defaultOpen && i.children)?.href ?? null))
    setUserMenuOpen(false); setTopUserOpen(false)
  }, [pathname])
  function NavLink({ item }: { item: NavItem }) {
    const also = item.also || []
    const active = [item.href, ...also].some(h => pathname === h || (pathname.startsWith(h + '/') && !moreSpecific(h)))
    return (
      <div className="relative group/row">
        <Link href={item.href} onClick={() => setMobileOpen(false)} title={isMini ? item.label : undefined} className={cn(itemCls(active), !isMini && item.href !== '/dashboard' && 'pr-9')}>
          <span className={iconCls(active)}>{item.icon}</span>
          {!isMini && <span className="flex-1">{item.label}</span>}
        </Link>
        {item.href !== '/dashboard' && <FavStar href={item.href} label={item.label} />}
      </div>
    )
  }
  const iconBtn = 'flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-xl border border-transparent text-[#4a7fa8] hover:border-[rgba(15,34,64,0.30)] hover:text-[#0f2240] transition-colors'
  const divider = <div className="my-3 mx-5 border-t border-[rgba(15,34,64,0.10)]" />
  // Менюто на профила — едно и също отляво (отваря се нагоре) и в горната лента (отваря се надолу)
  const closeMenus = () => { setUserMenuOpen(false); setTopUserOpen(false); setMobileOpen(false) }
  // ── Мобилният изглед: 4 раздела според ролята (+ „Още“) и всичко останало по групи ──
  const { on: mnav } = useMobileNav()
  const canOpen = (h: string) => h === '/dashboard' || pageEntries.some(p => p.href === h)
  const TABS: Record<string, MobileTab[]> = {
    teacher: [
      { href: '/dashboard', label: 'Начало', icon: <LayoutDashboard /> }, { href: '/my-schedule', label: 'Разписание', icon: <CalendarDays /> },
      { href: '/students', label: 'Ученици', icon: <Users /> }, { href: '/rooms', label: 'Онлайн', icon: <MonitorSmartphone /> },
    ],
    therapist: [
      { href: '/dashboard', label: 'Начало', icon: <LayoutDashboard /> }, { href: '/my-activities', label: 'Терапии', icon: <HeartPulse /> },
      { href: '/students', label: 'Ученици', icon: <Users /> }, { href: '/rooms', label: 'Онлайн', icon: <MonitorSmartphone /> },
    ],
    mgmt: [
      { href: '/dashboard', label: 'Начало', icon: <LayoutDashboard /> }, { href: '/substitutions', label: 'Замествания', icon: <UserX /> },
      { href: '/students', label: 'Ученици', icon: <Users /> }, { href: '/correspondence', label: 'Регистър', icon: <Inbox /> },
    ],
    secretary: [
      { href: '/dashboard', label: 'Начало', icon: <LayoutDashboard /> }, { href: '/correspondence', label: 'Регистър', icon: <Inbox /> },
      { href: '/orders', label: 'Заповеди', icon: <ClipboardList /> }, { href: '/substitutions', label: 'Замествания', icon: <UserX /> },
    ],
    other: [
      { href: '/dashboard', label: 'Начало', icon: <LayoutDashboard /> }, { href: '/students', label: 'Ученици', icon: <Users /> },
      { href: '/rooms', label: 'Онлайн', icon: <MonitorSmartphone /> }, { href: '/materials', label: 'Материали', icon: <Library /> },
    ],
  }
  const tabKind = isSecretary ? 'secretary' : isMgmt ? 'mgmt'
    : ['class_teacher', 'teacher', 'educator'].includes(userRole) ? 'teacher'
    : ['psychologist', 'speech_therapist', 'rehabilitator'].includes(userRole) ? 'therapist' : 'other'
  // само това, което човекът вижда; празните места — от любимите
  const mTabs: MobileTab[] = (() => {
    const base = TABS[tabKind].filter(t => canOpen(t.href))
    for (const f of favorites) {
      if (base.length >= 4) break
      if (!base.some(t => t.href === f.href)) base.push({ href: f.href, label: f.label.split(' ')[0], icon: iconByHref.get(f.href) || <Star /> })
    }
    return base.slice(0, 4)
  })()
  const mGroups: MobileGroup[] = (() => {
    const out: MobileGroup[] = []
    const loose = (it: NavItem) => ({ href: it.href, label: it.label, icon: it.icon })
    for (const it of visibleItems) {
      if (it.href === '/dashboard' || it.href === '/profile' || it.section) continue
      // група с една страница — направо страницата
      if (it.children && it.children.length === 1) out.push({ label: it.children[0].label, icon: it.children[0].icon, items: [loose(it.children[0])] })
      else if (it.children) out.push({ label: it.label, icon: it.icon, items: it.children.map(loose) })
      else out.push({ label: it.label, icon: it.icon, items: [loose(it)] })
    }
    if (deloItems.length) out.push({ label: 'Деловодство', icon: <Inbox />, items: deloItems.map(loose) })
    if (settingsItems.length) out.push({ label: 'Други', icon: <ListChecks />, items: settingsItems.map(loose) })
    out.push({ label: 'Календар', icon: <CalendarDays />, items: [{ href: '/calendar', label: 'Календар', icon: <CalendarDays /> }] })
    return out
  })()

  const userMenuBody = (<>
    <div className="px-3 py-2 border-b border-slate-100 mb-1">
      <div className="text-xs font-semibold truncate" style={{ color: TEXT_PRIMARY }}>{userName}</div>
      <div className="text-[12px] truncate" style={{ color: TEXT_MUTED }}>
        {userPosition || ROLE_LABELS[userRole]}
        {isCoordinator && <span style={{ color: '#2563a8' }}> · Координатор</span>}
      </div>
    </div>
    <Link href="/profile" onClick={closeMenus}
      className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs hover:bg-slate-50" style={{ color: TEXT_SECONDARY }}>
      <IdCard size={14} /> Моят профил
    </Link>
    <Link href="/my-files" onClick={closeMenus}
      className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs hover:bg-slate-50" style={{ color: TEXT_SECONDARY }}>
      <FolderOpen size={14} /> Моите документи
    </Link>
    <Link href="/profile?tab=security" onClick={closeMenus}
      className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs hover:bg-slate-50" style={{ color: TEXT_SECONDARY }}>
      <Settings size={14} /> Вход и парола
    </Link>
    <MobileNavSwitchOn className="md:hidden w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs hover:bg-slate-50 text-[#0f2240]" />
    <InstallApp onDone={() => { setUserMenuOpen(false); setTopUserOpen(false) }}
      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs hover:bg-slate-50" style={{ color: TEXT_SECONDARY }} />
    <button onClick={handleLogout}
      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs hover:bg-rose-50 hover:text-rose-700" style={{ color: TEXT_SECONDARY }}>
      <LogOut size={14} /> Изход
    </button>
  </>)
  const sidebarContent = (
    <aside className={cn('eis-sidebar h-full flex flex-col transition-[width] duration-200', isMini ? 'w-16' : 'w-64')} style={{ backgroundColor: SIDEBAR_BG }}>
      <div className={cn('flex items-center gap-2.5 py-4', isMini ? 'px-3 flex-col' : 'px-4')} style={{ borderBottom: '1px solid var(--sb-line)' }}>
        <Link href="/dashboard" onClick={() => setMobileOpen(false)} className="flex-shrink-0">
          <img src="/csop-varna-logo.jpg" alt="ЦСОП Варна" className="w-8 h-8 rounded-lg object-cover" />
        </Link>
        {!isMini && (
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-medium leading-tight" style={{ color: TEXT_PRIMARY }}>ЦСОП Варна</div>
            <div className="text-[12px] leading-tight" style={{ color: "var(--sb-muted)" }}>{isSecretary ? 'Деловодство' : 'ЕПЛР'}</div>
          </div>
        )}
        {/* Свий / разгъни — кръгъл бутон до логото (само на компютър) */}
        <button type="button" onClick={toggleMini} title={isMini ? 'Разгъни менюто' : 'Свий менюто до иконки'} aria-label={isMini ? 'Разгъни менюто' : 'Свий менюто'}
          className="hidden md:flex flex-shrink-0 w-8 h-8 items-center justify-center rounded-full border border-[rgba(15,34,64,0.18)] bg-white/80 text-[#4a7fa8] hover:border-[rgba(15,34,64,0.40)] hover:text-[#0f2240] transition-colors">
          <ChevronDown size={15} className={isMini ? '-rotate-90' : 'rotate-90'} />
        </button>
      </div>
      {/* Бързо търсене */}
      <div className={cn('pt-3 flex items-center gap-1.5', isMini ? 'px-2 flex-col' : 'px-2.5')}>
        <button type="button" onClick={() => { setMobileOpen(false); setPaletteOpen(true) }} title="Търсене (Ctrl+K)"
          className={cn('flex-1 min-w-0 flex items-center gap-2 rounded-full border border-[rgba(15,34,64,0.18)] bg-white/80 text-[12.5px] text-[#4a7fa8] hover:border-[rgba(15,34,64,0.40)] hover:text-[#0f2240] transition-colors shadow-[0_1px_2px_rgba(15,34,64,0.06)]',
            isMini ? 'justify-center py-2' : 'px-3 py-[7px]')}>
          <Search size={15} className="flex-shrink-0" />
          {!isMini && <><span className="flex-1 text-left">Търси…</span>
            <kbd className="text-[10px] font-sans px-1.5 py-px rounded border border-[rgba(15,34,64,0.18)] bg-[#f0f7ff]">Ctrl K</kbd></>}
        </button>
        {/* камбанката е в горната лента на телефона; тук — само на компютър */}
        <div className="hidden md:block"><NotificationBell mini={isMini} /></div>
      </div>
      <nav className={cn('flex-1 py-3 overflow-y-auto', isMini ? 'px-2' : 'px-0')}>
        {/* Любими — добавят се със звездичката в търсенето */}
        {favorites.length > 0 && (<>
          <div className="space-y-0.5">
            {!isMini && <div className="sb-font uppercase px-5 pb-1 text-[11px] font-semibold tracking-[0.06em] text-[#4a7fa8] flex items-center gap-1.5"><Star size={11} className="text-amber-500" fill="currentColor" /> Любими</div>}
            {favorites.map(f => {
              const active = pathname === f.href
              return (
                <div key={f.href} className="relative group/row">
                  <Link href={f.href} onClick={() => setMobileOpen(false)} title={isMini ? f.label : undefined} className={cn(itemCls(active, isMini ? 'main' : 'fav'), !isMini && 'pr-9')}>
                    {/* иконата на самата страница, ако я има в менюто; иначе — звездичка */}
                    <span className={iconCls(active)}>{iconByHref.has(f.href) ? smallIcon(iconByHref.get(f.href)) : <Star size={14} />}</span>
                    {!isMini && <span className="flex-1 truncate">{f.label}</span>}
                  </Link>
                  <FavStar href={f.href} label={f.label} />
                </div>
              )
            })}
          </div>
          {divider}
        </>)}
        <div className="space-y-0.5">
          {mainItems.map(item =>
            item.children
              ? <Fragment key={item.href}>{NavGroup({ item })}</Fragment>
              : <NavLink key={item.href} item={item} />
          )}
        </div>
        {/* Деловодство и „Още“ — без надписи, само тънка черта */}
        {deloItems.length > 0 && (<>
          {mainItems.length > 0 && divider}
          <div className="space-y-0.5">{deloGroup ? NavGroup({ item: deloGroup }) : deloItems.map(item => <NavLink key={item.href} item={item} />)}</div>
        </>)}
        {settingsItems.length > 0 && (<>
          {divider}
          <div className="space-y-0.5">{settingsItems.map(item => <NavLink key={item.href} item={item} />)}</div>
        </>)}
      </nav>
      <div className="relative px-3 py-2.5" style={{ borderTop: '1px solid var(--sb-line)' }}>
        {/* Меню на профила — отваря се нагоре при клик */}
        {userMenuOpen && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setUserMenuOpen(false)} />
            <div className="absolute left-2 bottom-full mb-1 z-20 w-52 rounded-2xl border border-slate-200 bg-white shadow-[0_8px_24px_rgba(15,34,64,0.14)] p-1.5">
              {userMenuBody}
            </div>
          </>
        )}
        {/* иконки: календар · тема · менюто горе */}
        <div className={cn('flex items-center gap-0.5 mb-1.5', isMini && 'flex-col')}>
          <Link href="/calendar" onClick={() => setMobileOpen(false)} title="Календар" aria-label="Календар"
            className={cn(iconBtn, '!w-8 !h-8', pathname.startsWith('/calendar') && 'bg-white border-[rgba(15,34,64,0.28)] text-[#0f2240]')}>
            <CalendarDays size={16} />
          </Link>
          <ThemeToggle size={16} className={cn(iconBtn, '!w-8 !h-8')} />
          <NavModeToggle to="top" size={16} className={cn(iconBtn, '!w-8 !h-8', 'hidden md:flex')} />
        </div>
        {/* профил (отваря менюто) · изход — винаги на видно място */}
        <div className={cn('flex items-center gap-1', isMini && 'flex-col-reverse')}>
        <button type="button" onClick={() => setUserMenuOpen(o => !o)}
          className={cn('flex-1 min-w-0 flex items-center gap-2.5 rounded-xl px-1.5 py-1.5 transition-colors hover:bg-[rgba(15,34,64,0.05)]', isMini && 'w-full justify-center')}
          title={isMini ? userName : 'Профил, документи, изход'}>
          <div className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold flex-shrink-0"
            style={{ backgroundColor: 'var(--sb-avatar)', color: TEXT_PRIMARY }}>
            {userName.charAt(0)}
          </div>
          {!isMini && <span className="flex-1 min-w-0 text-left text-xs font-medium truncate" style={{ color: TEXT_PRIMARY }}>{userName}</span>}
          {!isMini && <ChevronDown size={13} style={{ color: TEXT_MUTED, transform: userMenuOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />}
        </button>
        <button type="button" onClick={handleLogout} title="Изход" aria-label="Изход"
          className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-xl border border-transparent text-[#4a7fa8] hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 transition-colors">
          <LogOut size={16} />
        </button>
        </div>
      </div>
    </aside>
  )
  return (
    <>
      <div className={cn('eis-side-desk hidden md:flex h-screen sticky top-0 overflow-y-auto flex-shrink-0 transition-[width] duration-200', isMini ? 'w-16' : 'w-64')}>
        {sidebarContent}
      </div>
      {/* Менюто горе (по избор) — показва се вместо колоната отляво, когато <html data-nav="top"> (globals.css) */}
      <TopNav entries={topEntries} pathname={pathname}
        logo={
          <Link href="/dashboard" className="flex items-center gap-2 flex-shrink-0 mr-1" title="Начало">
            <img src="/csop-varna-logo.jpg" alt="ЦСОП Варна" className="w-8 h-8 rounded-lg object-cover" />
            <span className="hidden xl:block text-[13.5px] font-medium leading-tight" style={{ color: TEXT_PRIMARY }}>ЦСОП Варна</span>
          </Link>
        }
        right={<>
          <button type="button" onClick={() => setPaletteOpen(true)} title="Търсене (Ctrl+K)"
            className="flex items-center gap-2 rounded-full border border-[rgba(15,34,64,0.18)] bg-white/80 text-[12.5px] text-[#4a7fa8] px-3 py-[6px] hover:border-[rgba(15,34,64,0.40)] hover:text-[#0f2240] transition-colors">
            <Search size={15} /><span className="hidden 2xl:inline">Търси…</span>
            <kbd className="hidden lg:inline text-[10px] font-sans px-1.5 py-px rounded border border-[rgba(15,34,64,0.18)] bg-[#f0f7ff]">Ctrl K</kbd>
          </button>
          <NotificationBell variant="mobile" />
          <Link href="/calendar" title="Календар" aria-label="Календар"
            className={cn(iconBtn, pathname.startsWith('/calendar') && 'bg-[rgba(15,34,64,0.08)] border-[rgba(15,34,64,0.28)] text-[#0f2240]')}>
            <CalendarDays size={17} />
          </Link>
          <ThemeToggle className={iconBtn} />
          <NavModeToggle to="side" className={iconBtn} />
          <div className="relative ml-1">
            {topUserOpen && <div className="fixed inset-0 z-40" onClick={() => setTopUserOpen(false)} />}
            <button type="button" onClick={() => setTopUserOpen(o => !o)} title="Профил, документи, изход"
              className="relative z-50 w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-semibold"
              style={{ backgroundColor: 'var(--sb-avatar)', color: TEXT_PRIMARY }}>
              {userName.charAt(0)}
            </button>
            {topUserOpen && (
              <div className="absolute right-0 top-full mt-1.5 z-50 w-56 rounded-2xl border border-slate-200 bg-white shadow-[0_8px_24px_rgba(15,34,64,0.14)] p-1.5">
                {userMenuBody}
              </div>
            )}
          </div>
        </>}
      />
      <div className="md:hidden fixed top-0 left-0 right-0 z-50 flex items-center justify-between px-4 h-14"
           style={{ backgroundColor: SIDEBAR_BG, borderBottom: '1px solid var(--sb-line)' }}>
        <div className="flex items-center gap-3">
          <Link href="/dashboard">
            <img src="/csop-varna-logo.jpg" alt="ЦСОП Варна" className="w-8 h-8 rounded-lg object-cover" />
          </Link>
          <div>
            <div className="text-sm font-semibold" style={{ color: TEXT_PRIMARY }}>ЦСОП Варна</div>
            <div className="text-xs" style={{ color: TEXT_MUTED }}>{isSecretary ? 'Деловодство' : 'ЕПЛР'}</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
        <NotificationBell variant="mobile" />
        <ThemeToggle size={20} className="p-1.5 rounded-lg text-[#4a7fa8]" />
        <button onClick={() => setPaletteOpen(true)} className="p-1.5 rounded-lg" style={{ color: TEXT_SECONDARY }} aria-label="Търсене">
          <Search size={20} />
        </button>
        {!mnav && <button onClick={() => setMobileOpen(prev => !prev)}
          className="p-1.5 rounded-lg transition-colors"
          style={{ color: TEXT_SECONDARY }} aria-label="Меню">
          {mobileOpen ? <X size={22} /> : <Menu size={22} />}
        </button>}
        </div>
      </div>
      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/50" onClick={() => setMobileOpen(false)} />
      )}
      <div className={cn(
        'md:hidden fixed top-14 left-0 bottom-0 z-40 w-64 transition-transform duration-300',
        mobileOpen ? 'translate-x-0' : '-translate-x-full'
      )}>
        {sidebarContent}
      </div>
      <div className="md:hidden h-14 flex-shrink-0" />
      <MobileNav tabs={mTabs} groups={mGroups} favorites={favorites} iconOf={h => iconByHref.get(h) || <Star />} pathname={pathname}
        userName={userName} userSub={`${userPosition || ROLE_LABELS[userRole]}${isCoordinator ? ' · Координатор' : ''}`}
        onSearch={() => setPaletteOpen(true)} onLogout={handleLogout}
        extra={<>
          <Link href="/my-files" className="flex items-center gap-3 px-4 py-3 text-[14.5px] text-slate-800"><FolderOpen size={18} className="text-slate-500" /> Моите документи</Link>
          <div className="flex items-center gap-3 px-4 py-3 text-[14.5px] text-slate-800">
            <span className="flex-1">Светла / тъмна тема</span>
            <ThemeToggle size={18} className="p-2 rounded-xl border border-slate-300 text-[#0f2240]" />
          </div>
        </>} />
      <WhatsNewModal />
      <NavProgress />
      <CommandPalette pages={pageEntries} canSearchStaff={isMgmt} open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </>
  )
}
