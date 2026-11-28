// Contact form: lazy-loads Cloudflare Turnstile when the form gets close to the viewport
// (so it costs nothing on first paint) and submits to /api/contact without a page reload.
(() => {
  const form = document.getElementById('contact-form');
  if (!form) return;
  const status = document.getElementById('form-status');
  const button = form.querySelector('button[type="submit"]');
  const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js';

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
        if (el.validity.valueMissing) return 'Rellena todos los campos.';
        if (el.type === 'email') return 'El email no parece válido.';
        if (el.validity.tooShort) return 'El mensaje es demasiado corto.';
        return 'Revisa los campos marcados.';
      }
    }
    if (!form.querySelector('[name="cf-turnstile-response"]')?.value) {
      return 'Espera un momento a que termine la verificación antispam.';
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
    setStatus('Enviando…');
    try {
      const res = await fetch(form.action, {
        method: 'POST',
        body: new FormData(form),
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        form.reset();
        setStatus('¡Mensaje enviado! Te responderé lo antes posible.', 'ok');
      } else {
        setStatus(data.error || 'No se ha podido enviar el mensaje. Inténtalo más tarde.', 'error');
      }
    } catch {
      setStatus('Error de conexión. Revisa tu conexión e inténtalo de nuevo.', 'error');
    } finally {
      button.disabled = false;
      // Turnstile tokens are single-use: get a fresh one for the next attempt.
      if (window.turnstile) window.turnstile.reset();
    }
  });
})();
