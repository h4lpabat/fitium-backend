import { OutgoingEmail } from 'src/application/ports/email-sender';
import { PASSWORD_RESET_TOKEN_TTL_MINUTES } from './password-reset-token';

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ENTITIES[character]);
}

export function buildPasswordResetLink(
  appPublicUrl: string,
  token: string,
): string {
  const baseUrl = appPublicUrl.replace(/\/+$/, '');
  return `${baseUrl}/#/restablecer-contrasena?token=${token}`;
}

export function buildPasswordResetEmail(
  to: string,
  link: string,
): OutgoingEmail {
  const intro =
    'Recibimos una solicitud para restablecer tu contraseña de Fitium.';
  const expiry = `El enlace vence en ${PASSWORD_RESET_TOKEN_TTL_MINUTES} minutos y solo se puede usar una vez.`;
  const ignore = 'Si no fuiste tú, puedes ignorar este correo.';
  const safeLink = escapeHtml(link);

  return {
    to,
    subject: 'Restablece tu contraseña de Fitium',
    text: [intro, link, expiry, ignore].join('\n\n'),
    html: [
      `<p>${intro}</p>`,
      `<p><a href="${safeLink}">Restablecer contraseña</a></p>`,
      `<p>Si el botón no funciona, copia este enlace en tu navegador:<br>${safeLink}</p>`,
      `<p>${expiry}</p>`,
      `<p>${ignore}</p>`,
    ].join('\n'),
  };
}
