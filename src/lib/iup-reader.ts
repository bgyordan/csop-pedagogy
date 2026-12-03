// САМО за сървъра (server components, route handlers, server actions).
import { createAdminClient } from '@/lib/supabase/admin'

/** Клиент, който вижда всички деца — за да не изчезне от отчета за ИУП детето, преместено от паралелката
 *  (след преместването класният на старата паралелка вече няма права да го чете). Без ключа — обикновеният. */
export function iupReader(fallback: any) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return fallback
  try { return createAdminClient() } catch { return fallback }
}
