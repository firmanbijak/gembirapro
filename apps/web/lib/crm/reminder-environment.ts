import { getPool } from '../member-api/postgres.ts';
import { createSmtpMessageAdapter, SmtpDeliveryError, type SmtpMessage } from '../verification/smtp.ts';
import { createSmartReminders } from './reminders.ts';
import { CrmError } from './primitives.ts';
export function getSmartReminderRuntime(env: Readonly<Record<string, string | undefined>> = process.env) {
  const required = (key: string) => { const value = env[key]; if (!value) throw new CrmError('UNAVAILABLE'); return value; };
  return createSmartReminders({ pool: getPool(), origin: required('HEPIPRO_AUTH_ORIGIN'), fingerprintSecret: required('HEPIPRO_VERIFICATION_FINGERPRINT_SECRET'),
    email: { channel: 'email', async send(message: SmtpMessage) {
      let transport: ReturnType<typeof createSmtpMessageAdapter>;
      try {
        const mode = required('HEPIPRO_SMTP_MODE'); if (mode !== 'tls' && mode !== 'starttls') throw new Error();
        transport = createSmtpMessageAdapter({ host: required('HEPIPRO_SMTP_HOST'), port: Number(required('HEPIPRO_SMTP_PORT')), mode,
          username: required('HEPIPRO_SMTP_USER'), password: required('HEPIPRO_SMTP_PASSWORD'), from: required('HEPIPRO_SMTP_FROM'), timeoutMs: Number(required('HEPIPRO_SMTP_TIMEOUT_MS')) });
      } catch { throw new SmtpDeliveryError('NOT_ACCEPTED'); }
      await transport.send(message);
    } },
  });
}
