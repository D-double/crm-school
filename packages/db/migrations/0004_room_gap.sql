-- Перерыв не меньше 15 минут между уроками разных групп в одной аудитории (SPEC.md, раздел 5).
-- Конец урока продлеваем на 15 минут; своя группа может заниматься подряд (group_id WITH <>).
-- AT TIME ZONE 'UTC' нужен, потому что timestamptz + interval не IMMUTABLE и в индекс не годится.
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_room_gap"
  EXCLUDE USING gist (
    "room_id" WITH =,
    "group_id" WITH <>,
    tsrange("starts_at" AT TIME ZONE 'UTC', ("ends_at" AT TIME ZONE 'UTC') + interval '15 minutes', '[)') WITH &&
  )
  WHERE ("status" <> 'cancelled');
