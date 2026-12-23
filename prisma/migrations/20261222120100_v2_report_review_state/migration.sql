-- Mingrove V2.0, step 1 of 2: the new report state. PostgreSQL cannot use a new
-- enum value in the transaction that adds it, so the partial index that refers to
-- IN_REVIEW is created by the next migration (design section 8, D-09).
ALTER TYPE "ReportState" ADD VALUE 'IN_REVIEW';
