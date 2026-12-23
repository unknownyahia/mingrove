-- Apply to a separately recoverable logical PostgreSQL database, not to the
-- ordinary application database. The application role receives SELECT/INSERT
-- only. Retention administration and backup/restore credentials are separate.
CREATE TABLE privacy_intent (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operation_id uuid NOT NULL UNIQUE,
  kind varchar(60) NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz(3) NOT NULL DEFAULT now()
);

CREATE TABLE privacy_outcome (
  operation_id uuid PRIMARY KEY REFERENCES privacy_intent(operation_id) ON DELETE RESTRICT,
  status varchar(12) NOT NULL CHECK (status IN ('COMMITTED', 'ABORTED')),
  app_revision bigint UNIQUE,
  completed_at timestamptz(3) NOT NULL DEFAULT now(),
  CHECK (
    (status = 'COMMITTED' AND app_revision IS NOT NULL AND app_revision > 0)
    OR (status = 'ABORTED' AND app_revision IS NULL)
  )
);

CREATE INDEX privacy_intent_retention ON privacy_intent(created_at);
CREATE INDEX privacy_outcome_retention ON privacy_outcome(completed_at);

-- Recover confirmed application revisions, sorted by the transactional app
-- revision (not identity-sequence insertion order). The recovery tool checks
-- continuity and unresolved intents against the snapshot PrivacyClock value.
