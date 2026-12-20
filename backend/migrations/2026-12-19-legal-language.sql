-- legal_documents.language：协议文档的语言（zh / en），已有文档都是中文。
-- 这张表在迁移目录里没有建表 SQL，所以只在表存在时才改；可以重复执行。
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.legal_documents') IS NOT NULL THEN
    ALTER TABLE legal_documents ADD COLUMN IF NOT EXISTS language varchar(5) NOT NULL DEFAULT 'zh';
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_legal_documents_language') THEN
      ALTER TABLE legal_documents ADD CONSTRAINT chk_legal_documents_language CHECK (language IN ('zh', 'en'));
    END IF;
  END IF;
END $$;

COMMIT;
