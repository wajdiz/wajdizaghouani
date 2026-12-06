/// <reference path="../pb_data/types.d.ts" />
// Applies settings from Coolify environment variables on every start,
// so nothing has to be set by hand in the admin panel.
onBootstrap((e) => {
  e.next();
  const env = (k, d) => { const v = $os.getenv(k); return v === "" ? d : v; };
  const s = e.app.settings();
  const step = (name, fn) => { try { fn(); } catch (err) { console.log("mind-atlas settings: skipped " + name + ": " + err); } };

  step("meta", () => {
    s.meta.appName = env("PB_APP_NAME", "Mind Atlas and Society Atlas");
    s.meta.appURL = env("PB_APP_URL", "https://atlas-api.wajdizaghouani.com");
    s.meta.senderName = env("SMTP_SENDER_NAME", "Mind Atlas");
    s.meta.senderAddress = env("SMTP_SENDER_ADDRESS", "no-reply@mail.marsadlab.com");
    s.meta.hideControls = true;
  });
  step("smtp", () => {
    const pass = env("SMTP_PASSWORD", "");
    s.smtp.enabled = pass !== "";
    s.smtp.host = env("SMTP_HOST", "smtp.resend.com");
    s.smtp.port = parseInt(env("SMTP_PORT", "465"), 10);
    s.smtp.username = env("SMTP_USERNAME", "resend");
    s.smtp.password = pass;
    s.smtp.tls = true;
  });
  step("rateLimits", () => { s.rateLimits.enabled = true; });
  step("trustedProxy", () => { s.trustedProxy.headers = ["X-Forwarded-For"]; s.trustedProxy.useLeftmostIP = true; });
  step("backups", () => { s.backups.cron = env("PB_BACKUP_CRON", "0 2 * * *"); s.backups.cronMaxKeep = 14; });

  e.app.save(s);
});
