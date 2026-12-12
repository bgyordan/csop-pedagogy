import { redirect } from 'next/navigation'

// Формите на стария генератор са махнати — старите линкове водят към досието на детето.
export default async function OldDocumentFormPage({ params }: { params: Promise<{ studentId: string }> }) {
  const { studentId } = await params
  redirect(`/students/${studentId}`)
}
