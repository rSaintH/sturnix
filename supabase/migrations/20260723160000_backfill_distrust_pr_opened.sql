-- Backfill: chaves já comprometidas antes da coluna distrust_pr_opened_at
-- existir. O distrust delas já foi tratado (keys sync/commit ou PR anterior),
-- então marca como "PRs abertos" para o frontend esconder o botão.
UPDATE public.user_signing_keys
SET distrust_pr_opened_at = coalesce(distrust_pr_opened_at, compromised_at, now())
WHERE compromised_at IS NOT NULL AND distrust_pr_opened_at IS NULL;
