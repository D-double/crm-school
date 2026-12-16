-- Расширения нужны до создания таблиц (тип vector, EXCLUDE на gist, gen_random_uuid)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS "vector";
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS "btree_gist";
