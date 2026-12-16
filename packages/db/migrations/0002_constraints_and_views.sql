-- Одна аудитория — один урок в одно время (SPEC.md, раздел 5).
-- Диапазон [) : урок 10:00–11:00 и урок 11:00–12:00 не конфликтуют.
-- Отменённые уроки аудиторию не занимают.
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_room_no_overlap"
  EXCLUDE USING gist ("room_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&)
  WHERE ("status" <> 'cancelled');
--> statement-breakpoint
-- Долг = начислено − оплачено (SPEC.md, раздел 4). Суммы считаются до JOIN, чтобы не размножались.
CREATE OR REPLACE VIEW "v_student_balance" AS
SELECT s."id" AS "student_id",
       COALESCE(c."charged", 0)::numeric(12,2) AS "charged",
       COALESCE(p."paid", 0)::numeric(12,2) AS "paid",
       (COALESCE(c."charged", 0) - COALESCE(p."paid", 0))::numeric(12,2) AS "debt"
FROM "students" s
LEFT JOIN (
  SELECT gs."student_id", SUM(ch."amount") AS "charged"
  FROM "charges" ch
  JOIN "group_students" gs ON gs."id" = ch."enrollment_id"
  GROUP BY gs."student_id"
) c ON c."student_id" = s."id"
LEFT JOIN (
  SELECT "student_id", SUM("amount") AS "paid"
  FROM "payments"
  GROUP BY "student_id"
) p ON p."student_id" = s."id";
