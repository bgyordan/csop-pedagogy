import { redirect } from 'next/navigation'

// „Заявление за отпуск (НП)“ отпадна — за отпуск се ползва общата бланка от „Образци“,
// а НП се отбелязва на заместването („Отсъствия и замествания“). Старите линкове водят към таблото.
export default function LeaveNpPage() {
  redirect('/dashboard')
}
