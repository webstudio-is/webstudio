-- Reversible migration for gradual Build payload storage in object storage (R2/S3).
-- Rollback (only after ensuring no active readers require snapshotKey):
--   DROP FUNCTION IF EXISTS public.claim_build_snapshot_gc_sweep(text, timestamptz, integer, integer);
--   ALTER TABLE "Project" DROP COLUMN IF EXISTS "buildSnapshotGcCursor";
--   ALTER TABLE "Project" DROP COLUMN IF EXISTS "lastBuildSnapshotGcAt";
--   ALTER TABLE "Build" DROP COLUMN IF EXISTS "snapshotKey";
--   (and restore previous clone_project, create_production_build,
--    create_production_build_expected, and restore_development_build)

ALTER TABLE "Build" ADD COLUMN IF NOT EXISTS "snapshotKey" TEXT;
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "lastBuildSnapshotGcAt" TIMESTAMPTZ(3);
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "buildSnapshotGcCursor" TEXT;

DROP FUNCTION IF EXISTS public.clone_project(text, text, text, text);
DROP FUNCTION IF EXISTS public.clone_project(text, text, text, text, text, text, text, jsonb);

CREATE FUNCTION public.clone_project(
  project_id text,
  user_id text,
  title text,
  domain text,
  target_project_id text DEFAULT NULL,
  target_build_id text DEFAULT NULL,
  target_snapshot_key text DEFAULT NULL,
  target_payload jsonb DEFAULT NULL
) RETURNS public."Project"
LANGUAGE plpgsql
AS $$
DECLARE
  old_project "Project";
  new_project "Project";
  new_project_id text;
  new_build_id text;
BEGIN
  SELECT * FROM "Project" WHERE id = project_id INTO old_project;

  new_project_id := COALESCE(target_project_id, gen_random_uuid()::text);
  new_build_id := COALESCE(target_build_id, gen_random_uuid()::text);

  INSERT INTO "Project" (id, "userId", title, domain)
  VALUES (new_project_id, user_id, title, domain)
  RETURNING * INTO new_project;

  INSERT INTO "AssetFolder" (id, "projectId", name, "parentId", "createdAt")
  SELECT id, new_project.id, name, "parentId", "createdAt"
  FROM "AssetFolder"
  WHERE "projectId" = old_project.id;

  INSERT INTO "Asset" (
    id,
    name,
    "projectId",
    filename,
    description,
    "folderId"
  )
  SELECT
    asset.id,
    asset.name,
    new_project.id,
    asset.filename,
    asset.description,
    asset."folderId"
  FROM "Asset" AS asset, "File" AS file
  WHERE
    asset.name = file.name AND
    file.status = 'UPLOADED' AND
    asset."projectId" = old_project.id;

  UPDATE "Project"
  SET "previewImageAssetId" = old_project."previewImageAssetId"
  WHERE id = new_project.id;

  IF target_snapshot_key IS NOT NULL THEN
    INSERT INTO "Build" (
      id,
      "projectId",
      "snapshotKey",
      pages,
      "styleSources",
      "styleSourceSelections",
      styles,
      breakpoints,
      props,
      instances,
      "dataSources",
      resources,
      "marketplaceProduct",
      "projectSettings"
    )
    SELECT
      new_build_id,
      new_project.id,
      target_snapshot_key,
      '{}',
      '[]',
      '[]',
      '[]',
      '[]',
      '[]',
      '[]',
      '[]',
      '[]',
      COALESCE(target_payload->>'marketplaceProduct', "marketplaceProduct"),
      '{"meta":{},"compiler":{}}'
    FROM "Build"
    WHERE "projectId" = old_project.id AND deployment IS NULL
    FOR SHARE;
  ELSIF target_payload IS NOT NULL THEN
    INSERT INTO "Build" (
      id,
      "projectId",
      "snapshotKey",
      pages,
      "styleSources",
      "styleSourceSelections",
      styles,
      breakpoints,
      props,
      instances,
      "dataSources",
      resources,
      "marketplaceProduct",
      "projectSettings"
    )
    SELECT
      new_build_id,
      new_project.id,
      NULL,
      COALESCE(target_payload->>'pages', pages),
      COALESCE(target_payload->>'styleSources', "styleSources"),
      COALESCE(target_payload->>'styleSourceSelections', "styleSourceSelections"),
      COALESCE(target_payload->>'styles', styles),
      COALESCE(target_payload->>'breakpoints', breakpoints),
      COALESCE(target_payload->>'props', props),
      COALESCE(target_payload->>'instances', instances),
      COALESCE(target_payload->>'dataSources', "dataSources"),
      COALESCE(target_payload->>'resources', resources),
      COALESCE(target_payload->>'marketplaceProduct', "marketplaceProduct"),
      COALESCE(target_payload->>'projectSettings', "projectSettings")
    FROM "Build"
    WHERE "projectId" = old_project.id AND deployment IS NULL
    FOR SHARE;
  ELSE
    INSERT INTO "Build" (
      id,
      "projectId",
      pages,
      "styleSources",
      "styleSourceSelections",
      styles,
      breakpoints,
      props,
      instances,
      "dataSources",
      resources,
      "marketplaceProduct",
      "projectSettings"
    )
    SELECT
      new_build_id,
      new_project.id,
      pages,
      "styleSources",
      "styleSourceSelections",
      styles,
      breakpoints,
      props,
      instances,
      "dataSources",
      resources,
      "marketplaceProduct",
      "projectSettings"
    FROM "Build"
    WHERE "projectId" = old_project.id AND deployment IS NULL
    FOR SHARE;
  END IF;

  RETURN new_project;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_production_build(
  project_id text,
  deployment text
) RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  new_build_id text;
BEGIN
  INSERT INTO "Build" (
    version,
    "lastTransactionId",
    "snapshotKey",
    pages,
    breakpoints,
    styles,
    "styleSources",
    "styleSourceSelections",
    props,
    "dataSources",
    resources,
    instances,
    "marketplaceProduct",
    "projectSettings",
    "publishStatus",
    "projectId",
    id,
    deployment
  )
  SELECT
    version,
    "lastTransactionId",
    "snapshotKey",
    pages,
    breakpoints,
    styles,
    "styleSources",
    "styleSourceSelections",
    props,
    "dataSources",
    resources,
    instances,
    "marketplaceProduct",
    "projectSettings",
    "publishStatus",
    "projectId",
    extensions.uuid_generate_v4(),
    create_production_build.deployment
  FROM "Build"
  WHERE "projectId" = project_id AND "Build".deployment IS NULL
  FOR SHARE
  RETURNING id INTO new_build_id;

  RETURN new_build_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_production_build_expected(
  project_id text,
  deployment text,
  expected_version integer
) RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  new_build_id text;
BEGIN
  INSERT INTO "Build" (
    version, "lastTransactionId", "snapshotKey", pages, breakpoints, styles,
    "styleSources", "styleSourceSelections", props, "dataSources", resources,
    instances, "marketplaceProduct", "projectSettings", "publishStatus",
    "projectId", id, deployment
  )
  SELECT
    version, "lastTransactionId", "snapshotKey", pages, breakpoints, styles,
    "styleSources", "styleSourceSelections", props, "dataSources", resources,
    instances, "marketplaceProduct", "projectSettings", "publishStatus",
    "projectId", extensions.uuid_generate_v4(),
    create_production_build_expected.deployment
  FROM "Build"
  WHERE "projectId" = project_id
    AND "Build".deployment IS NULL
    AND version = expected_version
  FOR SHARE
  RETURNING id INTO new_build_id;

  RETURN new_build_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.restore_development_build(
  project_id text,
  from_build_id text
) RETURNS text
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE "Build"
  SET
    version = GREATEST("Build".version, source.version) + 1,
    "lastTransactionId" = source."lastTransactionId",
    "snapshotKey" = source."snapshotKey",
    pages = source.pages,
    breakpoints = source.breakpoints,
    styles = source.styles,
    "styleSources" = source."styleSources",
    "styleSourceSelections" = source."styleSourceSelections",
    props = source.props,
    "dataSources" = source."dataSources",
    resources = source.resources,
    instances = source.instances,
    "marketplaceProduct" = source."marketplaceProduct",
    "projectSettings" = source."projectSettings"
  FROM (
    SELECT * FROM "Build"
    WHERE "projectId" = project_id AND id = from_build_id
    FOR SHARE
  ) AS source
  WHERE "Build"."projectId" = project_id AND "Build".deployment IS NULL;
  RETURN 'OK';
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_build_snapshot_gc_sweep(
  p_project_id text,
  p_now timestamptz DEFAULT now(),
  p_resume_interval_seconds integer DEFAULT 3600,
  p_full_pass_cooldown_seconds integer DEFAULT 86400
) RETURNS TABLE (
  claimed boolean,
  cursor text,
  claimed_at timestamptz
)
LANGUAGE plpgsql
AS $$
DECLARE
  v_now timestamptz(3) := date_trunc('milliseconds', COALESCE(p_now, now()));
  v_resume_interval integer := GREATEST(COALESCE(p_resume_interval_seconds, 3600), 1);
  v_full_pass_cooldown integer := GREATEST(COALESCE(p_full_pass_cooldown_seconds, 86400), 1);
  v_cursor text;
  v_claimed_at timestamptz(3);
BEGIN
  UPDATE "Project"
  SET "lastBuildSnapshotGcAt" = v_now
  WHERE id = p_project_id
    AND (
      "lastBuildSnapshotGcAt" IS NULL
      OR (
        "buildSnapshotGcCursor" IS NOT NULL
        AND "lastBuildSnapshotGcAt" <= v_now - make_interval(secs => v_resume_interval)
      )
      OR (
        "buildSnapshotGcCursor" IS NULL
        AND "lastBuildSnapshotGcAt" <= v_now - make_interval(secs => v_full_pass_cooldown)
      )
    )
  RETURNING "buildSnapshotGcCursor", "lastBuildSnapshotGcAt"
  INTO v_cursor, v_claimed_at;

  IF FOUND THEN
    RETURN QUERY SELECT true, v_cursor, v_claimed_at::timestamptz;
  ELSE
    RETURN QUERY SELECT false, NULL::text, NULL::timestamptz;
  END IF;
END;
$$;

DO $$
DECLARE
  role_name TEXT;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION public.claim_build_snapshot_gc_sweep(text, timestamptz, integer, integer) TO %I',
        role_name
      );
    END IF;
  END LOOP;
END $$;
