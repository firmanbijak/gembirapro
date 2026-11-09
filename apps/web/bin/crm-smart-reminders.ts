import { getSmartReminderRuntime } from '../lib/crm/reminder-environment.ts';
import { getPool } from '../lib/member-api/postgres.ts';

// Internal bounded worker. Load the private runtime environment externally; never print secrets/contacts.
// Does not install a timer, cron or public service.
try {
  const result = await getSmartReminderRuntime().dispatch();
  process.stdout.write(JSON.stringify(result) + '\n');
} catch {
  process.stderr.write('SMART_REMINDER_UNAVAILABLE\n'); process.exitCode = 1;
} finally { try { await getPool().end(); } catch { process.exitCode = 1; } }
