import { redirect } from 'next/navigation'

// Старият генератор на документи (формите за ЕПЛР) е махнат — документите на детето са в досието → „Документи“.
export default function OldGeneratorPage() {
  redirect('/students')
}
