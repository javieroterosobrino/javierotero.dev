// Contact form: lazy-loads Cloudflare Turnstile when the form gets close to the viewport
// (so it costs nothing on first paint) and submits to /api/contact without a page reload.
(() => {
  const form = document.getElementById('contact-form');
  if (!form) return;
  const status = document.getElementById('form-status');
  const button = form.querySelector('button[type="submit"]');
  const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
  const T = {
    es: {
      missing: 'Rellena todos los campos.',
      email: 'El email no parece válido.',
      short: 'El mensaje es demasiado corto.',
      check: 'Revisa los campos marcados.',
      turnstile: 'Espera un momento a que termine la verificación antispam.',
      sending: 'Enviando…',
      sent: '¡Mensaje enviado! Te responderé lo antes posible.',
      failed: 'No se ha podido enviar el mensaje. Inténtalo más tarde.',
      network: 'Error de conexión. Revisa tu conexión e inténtalo de nuevo.',
    },
    en: {
      missing: 'Please fill in every field.',
      email: "That email address doesn't look right.",
      short: 'The message is too short.',
      check: 'Please check the highlighted fields.',
      turnstile: 'Give the anti-spam check a moment to finish.',
      sending: 'Sending…',
      sent: "Message sent! I'll get back to you as soon as I can.",
      failed: "The message couldn't be sent. Please try again later.",
      network: 'Connection error. Check your connection and try again.',
    },
  }[document.documentElement.lang === 'en' ? 'en' : 'es'];

  let turnstileRequested = false;
  const loadTurnstile = () => {
    if (turnstileRequested) return;
    turnstileRequested = true;
    // Match the widget to the page theme (which may differ from the OS setting via the toggle).
    const widget = form.querySelector('.cf-turnstile');
    const pageTheme = document.documentElement.dataset.theme;
    if (widget && pageTheme) widget.dataset.theme = pageTheme;
    const s = document.createElement('script');
    s.src = TURNSTILE_SRC;
    s.async = true;
    s.defer = true;
    document.head.appendChild(s);
  };

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        loadTurnstile();
        io.disconnect();
      }
    }, { rootMargin: '400px' });
    io.observe(form);
  } else {
    loadTurnstile();
  }
  form.addEventListener('focusin', loadTurnstile, { once: true });

  const setStatus = (text, kind) => {
    status.textContent = text;
    status.className = 'form-status' + (kind ? ' is-' + kind : '');
  };

  const validate = () => {
    for (const el of form.querySelectorAll('input[required], textarea[required]')) {
      if (!el.checkValidity()) {
        el.focus();
        if (el.validity.valueMissing) return T.missing;
        if (el.type === 'email') return T.email;
        if (el.validity.tooShort) return T.short;
        return T.check;
      }
    }
    if (!form.querySelector('[name="cf-turnstile-response"]')?.value) {
      return T.turnstile;
    }
    return null;
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const problem = validate();
    if (problem) {
      setStatus(problem, 'error');
      return;
    }

    button.disabled = true;
    setStatus(T.sending);
    try {
      const res = await fetch(form.action, {
        method: 'POST',
        body: new FormData(form),
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        form.reset();
        setStatus(T.sent, 'ok');
      } else {
        setStatus(data.error || T.failed, 'error');
      }
    } catch {
      setStatus(T.network, 'error');
    } finally {
      button.disabled = false;
      // Turnstile tokens are single-use: get a fresh one for the next attempt.
      if (window.turnstile) window.turnstile.reset();
    }
  });
})();
