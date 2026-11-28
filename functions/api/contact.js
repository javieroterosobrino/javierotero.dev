// Cloudflare Pages Function: POST /api/contact
//
// Verifies the Turnstile token, validates the fields and forwards the message by email
// through Resend. The destination address lives only in an environment variable, so it
// never appears in the public repository or in the page.
//
// Required environment variables (Pages → Settings → Variables and secrets):
//   TURNSTILE_SECRET_KEY  secret  Turnstile widget secret key
//   RESEND_API_KEY        secret  Resend API key
//   CONTACT_TO            text    Address that receives the messages
// Optional:
//   CONTACT_FROM          text    Sender, default "Web javierotero.dev <onboarding@resend.dev>"

const LIMITS = { name: 100, email: 254, message: 5000 };
const MIN_MESSAGE = 10;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const MESSAGES = {
  es: {
    unavailable: 'El formulario no está disponible ahora mismo. Escríbeme por LinkedIn.',
    badRequest: 'Petición no válida.',
    missing: 'Rellena todos los campos.',
    tooLong: 'Algún campo es demasiado largo.',
    email: 'El email no parece válido.',
    short: 'El mensaje es demasiado corto.',
    robot: 'No se ha podido verificar que no eres un robot. Inténtalo de nuevo.',
    failed: 'No se ha podido enviar el mensaje. Inténtalo más tarde o escríbeme por LinkedIn.',
  },
  en: {
    unavailable: "The form isn't available right now. Please message me on LinkedIn.",
    badRequest: 'Invalid request.',
    missing: 'Please fill in every field.',
    tooLong: 'One of the fields is too long.',
    email: "That email address doesn't look right.",
    short: 'The message is too short.',
    robot: "We couldn't verify that you're not a robot. Please try again.",
    failed: "The message couldn't be sent. Please try again later or message me on LinkedIn.",
  },
};

export async function onRequestPost({ request, env }) {
  let form;
  try {
    form = await request.formData();
  } catch {
    return reply(400, MESSAGES.es.badRequest);
  }
  const lang = field(form, 'lang') === 'en' ? 'en' : 'es';
  const t = MESSAGES[lang];

  const missing = ['TURNSTILE_SECRET_KEY', 'RESEND_API_KEY', 'CONTACT_TO'].filter((k) => !env[k]);
  if (missing.length) {
    console.error('Contact form misconfigured, missing:', missing.join(', '));
    return reply(500, t.unavailable);
  }

  // Honeypot: real people never see or fill this field.
  if (field(form, 'website')) {
    return reply(200, null);
  }

  const name = oneLine(field(form, 'name'));
  const email = oneLine(field(form, 'email'));
  const message = field(form, 'message').trim();

  if (!name || !email || !message) return reply(400, t.missing);
  if (name.length > LIMITS.name || email.length > LIMITS.email || message.length > LIMITS.message) {
    return reply(400, t.tooLong);
  }
  if (!EMAIL_RE.test(email)) return reply(400, t.email);
  if (message.length < MIN_MESSAGE) return reply(400, t.short);

  const human = await verifyTurnstile(
    env.TURNSTILE_SECRET_KEY,
    field(form, 'cf-turnstile-response'),
    request.headers.get('CF-Connecting-IP'),
  );
  if (!human) return reply(403, t.robot);

  const sent = await sendEmail(env, { name, email, message, lang, ip: request.headers.get('CF-Connecting-IP') });
  if (!sent) return reply(502, t.failed);

  return reply(200, null);
}

async function verifyTurnstile(secret, token, ip) {
  if (!token) return false;
  const body = new FormData();
  body.append('secret', secret);
  body.append('response', token);
  if (ip) body.append('remoteip', ip);
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    const data = await res.json();
    if (!data.success) console.warn('Turnstile rejected token:', data['error-codes']);
    return data.success === true;
  } catch (e) {
    console.error('Turnstile verification failed:', e);
    return false;
  }
}

async function sendEmail(env, { name, email, message, lang, ip }) {
  const text = [
    `Nombre: ${name}`,
    `Email: ${email}`,
    '',
    message,
    '',
    '—',
    `Enviado desde el formulario de https://www.javierotero.dev${lang === 'en' ? '/en/' : '/'}${ip ? ` (IP ${ip})` : ''}`,
  ].join('\n');

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.CONTACT_FROM || 'Web javierotero.dev <onboarding@resend.dev>',
        to: [env.CONTACT_TO],
        reply_to: email,
        subject: `Contacto web: ${name}`,
        text,
      }),
    });
    if (!res.ok) {
      console.error('Resend error', res.status, await res.text());
      return false;
    }
    return true;
  } catch (e) {
    console.error('Resend request failed:', e);
    return false;
  }
}

function field(form, key) {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}

/** Collapses whitespace and strips line breaks so a value cannot inject extra headers or lines. */
function oneLine(value) {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function reply(status, error) {
  return new Response(JSON.stringify(error ? { ok: false, error } : { ok: true }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
