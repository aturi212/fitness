// Solo en la prueba del simulador (DIAGNOSTICO=1): nunca va en la app real.
window.addEventListener('load', () => setTimeout(async () => {
  await document.fonts.ready;
  const visible = (id) => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== 'none'; };
  const red = await fetch('https://rffzgrpoffosqfkqutqq.supabase.co/auth/v1/health',
    { headers: { apikey: 'prueba' } }).then((r) => r.status, (e) => String(e));
  const data = JSON.stringify({
    seguro: isSecureContext, uuid: typeof crypto.randomUUID, nativo: window.Capacitor?.isNativePlatform?.(),
    supabase: !!window.__sb, descanso: typeof window.nativoDescanso, letra: document.fonts.check("16px 'Archivo Voz'"),
    ventana: [innerWidth, innerHeight], arriba: getComputedStyle(document.querySelector('.topbar')).paddingTop,
    red, app: visible('app'),
  });
  await Capacitor.Plugins.Filesystem.writeFile({ path: 'diagnostico.json', data, directory: 'DOCUMENTS', encoding: 'utf8' });
}, 4000));
