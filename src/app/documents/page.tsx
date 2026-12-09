import { redirect } from 'next/navigation'

// Старият документен матрикс (П1–ПР) е изведен от употреба — старите линкове водят към образците.
// (Генераторите на отделни документи са в ./[studentId]/[docType].)
export default function DocumentsPage() {
  redirect('/templates')
}
