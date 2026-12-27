-- One session per device: the same user can stay logged in on several devices
-- (desktop app, browser, phone) at once.
--
-- Only the sha256 (hex, 64 characters) of the current refresh token is stored.
-- `token_version` is the user's version when the session was opened: raising
-- `users.token_version` closes every session of that user.
--
-- New table, no backfill: users log in again once after this version is
-- deployed. `users.hashed_refresh_token` and `users.refresh_token_expires_at`
-- are kept but no longer decide whether a session is valid. Deleting a user
-- deletes its sessions. The index and constraint names match the ones Prisma
-- derives from the schema, so `prisma migrate diff` does not propose
-- recreating them.
--
-- Servers of this version need the table to log anyone in: run this migration
-- before starting them.

CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token_version" INTEGER NOT NULL,
    "refresh_token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "user_sessions_user_id_last_used_at_idx" ON "user_sessions"("user_id", "last_used_at");

ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
