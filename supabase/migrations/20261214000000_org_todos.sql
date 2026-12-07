-- To-dos that are not about a donor, for the Experience v2 Tasks screen.
-- Additive only, and safe to run twice. Follow-ups about a donor stay in
-- public.interactions (type 'task'). The older public.tasks table is
-- deliberately not used because the mobile app reads it.
-- Read and written through the service-role client in frontend/lib/tasks and
-- frontend/app/actions/tasks.ts; no direct access for signed-in users.

CREATE TABLE IF NOT EXISTS "public"."org_todos" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL PRIMARY KEY,
    "org_id" "uuid" NOT NULL REFERENCES "public"."organizations"("id") ON DELETE CASCADE,
    "title" "text" NOT NULL CHECK (char_length(btrim("title")) BETWEEN 1 AND 500),
    "due_on" "date" NOT NULL,
    "done_at" timestamp with time zone,
    "created_by" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

-- Open to-dos by due day; finished ones newest first.
CREATE INDEX IF NOT EXISTS "org_todos_org_open_idx"
    ON "public"."org_todos" ("org_id", "due_on") WHERE "done_at" IS NULL;
CREATE INDEX IF NOT EXISTS "org_todos_org_done_idx"
    ON "public"."org_todos" ("org_id", "done_at" DESC) WHERE "done_at" IS NOT NULL;

ALTER TABLE "public"."org_todos" ENABLE ROW LEVEL SECURITY;

-- Deny by default: no policies, and no table privileges for client roles.
REVOKE ALL ON TABLE "public"."org_todos" FROM "anon";
REVOKE ALL ON TABLE "public"."org_todos" FROM "authenticated";
GRANT ALL ON TABLE "public"."org_todos" TO "service_role";
