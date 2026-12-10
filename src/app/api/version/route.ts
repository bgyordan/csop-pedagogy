// Коя версия (build) на ЕИС върви на сървъра — за лентата „ЕИС е обновена — презаредете“.
// При обновяване (scripts/server/update-app.sh) .next се подменя → BUILD_ID е различен.
import { readFile } from 'fs/promises'
import path from 'path'

export const dynamic = 'force-dynamic'

export async function GET() {
  let id = ''
  try { id = (await readFile(path.join(process.cwd(), '.next', 'BUILD_ID'), 'utf8')).trim() } catch { id = '' }
  return Response.json({ id }, { headers: { 'Cache-Control': 'no-store' } })
}
