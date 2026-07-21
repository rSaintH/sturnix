ALTER TABLE public.github_installations
  ADD COLUMN IF NOT EXISTS account_type text;

ALTER TABLE public.github_installations
  DROP CONSTRAINT IF EXISTS github_installations_account_type_check;

ALTER TABLE public.github_installations
  ADD CONSTRAINT github_installations_account_type_check
  CHECK (account_type IS NULL OR account_type IN ('Organization', 'User'));
