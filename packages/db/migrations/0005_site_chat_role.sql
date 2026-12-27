-- Чат на сайте не имеет доступа к данным CRM (SPEC.md, раздел 8).
-- Его запросы идут под ролью site_chat: войти под ней нельзя, API включает её на время транзакции
-- (SET LOCAL ROLE). Всё, что не разрешено ниже, запрещает сама база.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'site_chat') THEN
    CREATE ROLE site_chat NOLOGIN;
  END IF;
END $$;--> statement-breakpoint
-- Владелец может переключаться на роль, но её права к нему не добавляются
GRANT site_chat TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO site_chat;--> statement-breakpoint
-- Из документов — только номер и название: кто загрузил и где лежит файл, чату знать не нужно
GRANT SELECT ("id", "title") ON "documents" TO site_chat;--> statement-breakpoint
GRANT SELECT ON "document_chunks" TO site_chat;--> statement-breakpoint
GRANT SELECT, INSERT ON "ai_messages" TO site_chat;--> statement-breakpoint
-- В ai_messages лежат и диалоги сотрудников: чат видит и пишет только сообщения сайта.
-- На владельца таблицы (под ним работает CRM) эти правила не действуют.
ALTER TABLE "ai_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "ai_messages_site_read" ON "ai_messages" FOR SELECT TO site_chat USING ("channel" = 'site');--> statement-breakpoint
CREATE POLICY "ai_messages_site_write" ON "ai_messages" FOR INSERT TO site_chat WITH CHECK ("channel" = 'site' AND "user_id" IS NULL);
