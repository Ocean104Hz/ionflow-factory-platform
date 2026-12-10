-- Intentionally refuse destructive rollback when attachment metadata exists.
BEGIN;
LOCK TABLE foliar_fertilizer.sample_submission_log_attachments IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM foliar_fertilizer.sample_submission_log_attachments) THEN
    RAISE EXCEPTION 'Attachment records exist; use a forward fix or an approved archive plan';
  END IF;
END $$;
DROP TABLE foliar_fertilizer.sample_submission_log_attachments;
COMMIT;
