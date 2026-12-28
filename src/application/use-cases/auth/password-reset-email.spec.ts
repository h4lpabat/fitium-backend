import {
  buildPasswordResetEmail,
  buildPasswordResetLink,
} from './password-reset-email';

describe('buildPasswordResetLink', () => {
  const expected = 'https://gym.fitium.co/#/restablecer-contrasena?token=T';

  it.each([
    'https://gym.fitium.co',
    'https://gym.fitium.co/',
    'https://gym.fitium.co//',
  ])('builds the frontend link from %s', (appPublicUrl) => {
    expect(buildPasswordResetLink(appPublicUrl, 'T')).toBe(expected);
  });
});

describe('buildPasswordResetEmail', () => {
  const link = 'https://gym.fitium.co/#/restablecer-contrasena?token=T';

  it('addresses the recipient with the Spanish subject', () => {
    const email = buildPasswordResetEmail('ana@example.com', link);

    expect(email.to).toBe('ana@example.com');
    expect(email.subject).toBe('Restablece tu contraseña de Fierki');
  });

  it('includes the link and the expiry notice in both bodies', () => {
    const email = buildPasswordResetEmail('ana@example.com', link);

    expect(email.text).toContain(link);
    expect(email.text).toContain('vence en 30 minutos');
    expect(email.text).toContain('tu contraseña de Fierki.');
    expect(email.html).toContain(`href="${link}"`);
    expect(email.html).toContain('vence en 30 minutos');
    expect(email.html).toContain('tu contraseña de Fierki.');
  });

  it('escapes the link inside the html body', () => {
    const email = buildPasswordResetEmail(
      'ana@example.com',
      'https://x.co/?a=1&b="\'><script>alert(1)</script>',
    );

    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain(
      'https://x.co/?a=1&amp;b=&quot;&#39;&gt;&lt;script&gt;',
    );
  });
});
