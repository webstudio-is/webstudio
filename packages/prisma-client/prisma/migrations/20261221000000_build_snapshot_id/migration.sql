-- Forward-compatible migration adding minimal opaque Build.snapshotId pointer
-- while preserving Build.snapshotKey read/publish/restore compatibility for
-- existing legacy full-key rows.
--
-- Rollback (only after ensuring no active Build rows rely on snapshotId):
--   ALTER TABLE "Build" DROP COLUMN IF EXISTS "snapshotId";
--   (and restore previous clone_project, create_production_build,
--    create_production_build_expected, and restore_development_build from
--    20261220000000_build_snapshot_key)

ALTER TABLE "Build" ADD COLUMN IF NOT EXISTS "snapshotId" TEXT;

DROP FUNCTION IF EXISTS public.clone_project(text, text, text, text, text, text, text, jsonb);
DROP FUNCTION IF EXISTS public.clone_project(text, text, text, text, text, text, text, jsonb, text);

CREATE FUNCTION public.clone_project(
  project_id text,
  user_id text,
  title text,
  domain text,
  target_project_id text DEFAULT NULL,
  target_build_id text DEFAULT NULL,
  target_snapshot_key text DEFAULT NULL,
  target_payload jsonb DEFAULT NULL,
  target_snapshot_id text DEFAULT NULL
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

  IF target_snapshot_id IS NOT NULL THEN
    INSERT INTO "Build" (
      id,
      "projectId",
      "snapshotId",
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
      target_snapshot_id,
      NULL,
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
  ELSIF target_snapshot_key IS NOT NULL THEN
    INSERT INTO "Build" (
      id,
      "projectId",
      "snapshotId",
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
      "snapshotId",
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
    "snapshotId",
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
    "snapshotId",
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
    version, "lastTransactionId", "snapshotId", "snapshotKey", pages,
    breakpoints, styles, "styleSources", "styleSourceSelections", props,
    "dataSources", resources, instances, "marketplaceProduct",
    "projectSettings", "publishStatus", "projectId", id, deployment
  )
  SELECT
    version, "lastTransactionId", "snapshotId", "snapshotKey", pages,
    breakpoints, styles, "styleSources", "styleSourceSelections", props,
    "dataSources", resources, instances, "marketplaceProduct",
    "projectSettings", "publishStatus", "projectId",
    extensions.uuid_generate_v4(),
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
    "snapshotId" = source."snapshotId",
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
