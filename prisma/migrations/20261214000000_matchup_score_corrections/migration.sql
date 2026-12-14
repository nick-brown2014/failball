ALTER TABLE "matchups" ADD COLUMN "scoreCorrectedAt" TIMESTAMP(3);

CREATE FUNCTION record_matchup_score_correction() RETURNS trigger AS $$
BEGIN
    IF OLD."isComplete" AND
       (OLD."homeScore" IS DISTINCT FROM NEW."homeScore" OR
        OLD."awayScore" IS DISTINCT FROM NEW."awayScore") THEN
        NEW."scoreCorrectedAt" := statement_timestamp() AT TIME ZONE 'UTC';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER matchup_score_correction
BEFORE UPDATE OF "homeScore", "awayScore" ON "matchups"
FOR EACH ROW EXECUTE FUNCTION record_matchup_score_correction();
