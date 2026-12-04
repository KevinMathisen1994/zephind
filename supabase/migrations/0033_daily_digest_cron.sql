-- 08:00 JST daily digest trigger. GitHub's own `schedule` trigger is best-effort and skipped
-- 2026-12-04 entirely, so pg_cron dispatches daily-digest.yml instead (the PDF needs Puppeteer,
-- which the Edge Function cannot run). The workflow's own cron stays as a backup: a second run
-- sends nothing because each user/order is marked as sent for the JST day.
-- Needs one Vault secret, created once by hand (fine-grained PAT, this repo, Actions: read & write):
--   select vault.create_secret('<github_pat>', 'github_token');
select cron.schedule(
  'daily-digest',
  '0 23 * * *',
  $$
  select net.http_post(
    url := 'https://api.github.com/repos/KevinMathisen1994/zephind/actions/workflows/daily-digest.yml/dispatches',
    headers := jsonb_build_object(
      'Accept', 'application/vnd.github+json',
      'User-Agent', 'zephind-pg-cron',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'github_token')
    ),
    body := '{"ref":"main"}'::jsonb
  );
  $$
);
