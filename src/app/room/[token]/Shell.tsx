// Обвивката на страницата за родителя: знакът на ЦСОП, името на детето и съдържанието — тясно, за телефон.
// Също: състоянията, когато днес няма отворена стая (готов / предстои / приключи / невалиден линк).
import { CalendarClock, CircleCheck, Lock, Bookmark } from 'lucide-react'

const fmtLong = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('bg-BG', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#F3F6F9] text-[#0F2240]">
      <div className="max-w-xl mx-auto px-4 pt-5 pb-12 md:pt-10">
        <header className="flex items-center gap-2.5 mb-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/csop-varna-logo.jpg" alt="" width={34} height={34} className="w-[34px] h-[34px] rounded-[10px] object-cover ring-1 ring-black/5" />
          <div className="leading-tight">
            <div className="text-[14px] font-medium">ЦСОП Варна</div>
            <div className="text-[12.5px] text-slate-500">Онлайн стая</div>
          </div>
        </header>
        {children}
      </div>
    </div>
  )
}

function Notice({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <Shell>
      <div className="bg-white rounded-[22px] border border-[#E3E9F0] px-6 py-8 text-center">
        <div className="mx-auto mb-4 w-12 h-12 rounded-full bg-[#F3F6F9] flex items-center justify-center text-slate-400">{icon}</div>
        <h1 className="text-[19px] font-medium">{title}</h1>
        <p className="text-[15px] text-slate-600 mt-2 leading-relaxed">{text}</p>
      </div>
    </Shell>
  )
}

export function Closed() {
  return <Notice icon={<Lock size={22} />} title="Линкът не работи" text="Линкът е грешен или е заменен с нов. Обърнете се към класния ръководител." />
}

export function Upcoming({ firstName, from }: { firstName: string; from: string }) {
  return <Notice icon={<CalendarClock size={22} />} title={`Стаята на ${firstName} се отваря ${fmtLong(from)}`}
    text="Запазете този линк — от този ден с него ще виждате часовете и материалите. Регистрация не е нужна." />
}

export function Ended({ firstName, to }: { firstName: string; to: string }) {
  return <Notice icon={<CircleCheck size={22} />} title="Обучението от разстояние приключи"
    text={`Онлайн стаята на ${firstName} беше отворена до ${fmtLong(to)}. Ако отново се наложи, ще получите съобщение — линкът остава същият.`} />
}

// Линкът е пратен предварително — още не е имало обучение от разстояние
export function Idle({ firstName }: { firstName: string }) {
  return <Notice icon={<Bookmark size={22} />} title={`Това е личният линк на ${firstName}`}
    text="Запазете го. Ако ЦСОП Варна премине към обучение от разстояние, с него ще виждате часовете и материалите от учителите. Регистрация не е нужна — линкът остава същият." />
}
