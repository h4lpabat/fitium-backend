export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
}

export type EmailConfig =
  | { kind: 'smtp'; smtp: SmtpConfig; appPublicUrl: string }
  | { kind: 'console'; appPublicUrl: string };

const SMTP_VARIABLES = [
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'MAIL_FROM',
] as const;

const DEFAULT_APP_PUBLIC_URL = 'http://localhost:5173';
const MAX_PORT = 65535;

/**
 * Resolves the email settings from the environment. Blank variables count as
 * unset. The SMTP variables go all together: none selects the console outside
 * production, a partial set is rejected so that a typo never goes unnoticed.
 * Errors name the offending variable and never include its value.
 */
export function resolveEmailConfig(
  env: Record<string, string | undefined>,
): EmailConfig {
  const read = (name: string): string | undefined =>
    env[name]?.trim() || undefined;

  const missingSmtp = SMTP_VARIABLES.filter((name) => !read(name));

  const isProduction = env.NODE_ENV === 'production';
  const hasSmtpSettings = missingSmtp.length < SMTP_VARIABLES.length;
  const missing: string[] =
    isProduction || hasSmtpSettings ? [...missingSmtp] : [];
  if (isProduction && !read('APP_PUBLIC_URL')) missing.push('APP_PUBLIC_URL');
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}`,
    );
  }

  const appPublicUrl = parseAppPublicUrl(read('APP_PUBLIC_URL'));
  const port = parseSmtpPort(read('SMTP_PORT'));

  if (!hasSmtpSettings) {
    return { kind: 'console', appPublicUrl };
  }

  return {
    kind: 'smtp',
    smtp: {
      host: read('SMTP_HOST'),
      port,
      user: read('SMTP_USER'),
      password: read('SMTP_PASSWORD'),
      from: read('MAIL_FROM'),
    },
    appPublicUrl,
  };
}

function parseAppPublicUrl(value: string | undefined): string {
  if (!value) return DEFAULT_APP_PUBLIC_URL;
  if (!/^https?:\/\//i.test(value) || !isParsableUrl(value)) {
    throw new Error('APP_PUBLIC_URL must be an absolute http(s) URL');
  }
  // The reset link appends its own "#/..." route, which a hash or query breaks.
  if (/[?#]/.test(value)) {
    throw new Error('APP_PUBLIC_URL must not contain "?" or "#"');
  }
  return value;
}

function isParsableUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function parseSmtpPort(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > MAX_PORT) {
    throw new Error(`SMTP_PORT must be an integer between 1 and ${MAX_PORT}`);
  }
  return port;
}
