-- Migración para instalaciones que ya tengan la tabla users.
-- En una base Neon completamente nueva, `npm run db:push` crea el esquema directamente.
ALTER TABLE users ADD COLUMN IF NOT EXISTS username text;

UPDATE users
SET username = lower(regexp_replace(
  split_part(coalesce(email, 'usuario'), '@', 1),
  '[^a-zA-Z0-9._-]', '', 'g'
)) || '_' || left(id::text, 8)
WHERE username IS NULL OR username = '';

ALTER TABLE users ALTER COLUMN username SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique ON users (username);
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
