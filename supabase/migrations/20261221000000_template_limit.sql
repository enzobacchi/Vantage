-- Templates on Mailings (Settings release 3c, part A): as many saved email
-- templates as an organisation wants.
--
-- Until now `receipt_templates` allowed one row per organisation per category
-- (standard / daf / institutional), so three at most. Nothing reads the
-- category any more, and the Templates tab has no category choice, so the rule
-- only got in the way: a second new template was refused as a duplicate.
--
-- This removes that one rule and nothing else. No row, column, index or grant
-- changes; the category column and its check stay, and new templates are saved
-- as 'standard'. Safe to run twice: the second run finds nothing to remove.
--
-- The rule is found by what it covers (exactly org_id and category), not by its
-- name, so it is removed whatever it is called in the database it runs on.
--
-- Without this migration the app still works: making a template in a category
-- that already has one is refused, and the screen says adding more is not set
-- up yet.

set lock_timeout = '5s';

DO $$
DECLARE
    c record;
BEGIN
    FOR c IN
        SELECT con."conname"
        FROM pg_catalog.pg_constraint con
        WHERE con."conrelid" = 'public.receipt_templates'::pg_catalog.regclass
          AND con."contype" = 'u'
          AND (
              SELECT pg_catalog.array_agg(att."attname"::"text" ORDER BY att."attname"::"text")
              FROM pg_catalog.unnest(con."conkey") AS k("attnum")
              JOIN pg_catalog.pg_attribute att
                ON att."attrelid" = con."conrelid" AND att."attnum" = k."attnum"
          ) = ARRAY['category', 'org_id']
    LOOP
        EXECUTE pg_catalog.format('ALTER TABLE "public"."receipt_templates" DROP CONSTRAINT %I', c."conname");
    END LOOP;
END $$;
