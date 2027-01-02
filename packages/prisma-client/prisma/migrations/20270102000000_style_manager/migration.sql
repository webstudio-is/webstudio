ALTER TABLE "Build" ADD COLUMN "styleManager" TEXT NOT NULL DEFAULT '{}';

-- Older drafts saved the manager together with the site settings.
UPDATE "Build"
SET "styleManager" = ("projectSettings"::jsonb -> 'styleManager')::text,
    "projectSettings" = ("projectSettings"::jsonb - 'styleManager')::text
WHERE "projectSettings" LIKE '%"styleManager"%'
  AND jsonb_typeof("projectSettings"::jsonb -> 'styleManager') = 'object';

CREATE OR REPLACE FUNCTION create_production_build(
  project_id text,
  deployment text
) RETURNS text AS $$
DECLARE
  new_build_id text;
BEGIN
  INSERT INTO "Build" (
    version,
    "lastTransactionId",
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
    "styleManager",
    "projectSettings",
    "publishStatus",
    "projectId",
    id,
    deployment
  )
  SELECT
    version,
    "lastTransactionId",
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
    "styleManager",
    "projectSettings",
    "publishStatus",
    "projectId",
    extensions.uuid_generate_v4(),
    create_production_build.deployment
  FROM "Build"
  WHERE "projectId" = project_id AND "Build".deployment IS NULL
  RETURNING id INTO new_build_id;

  RETURN new_build_id;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION database_cleanup(
  from_date timestamp DEFAULT '2020-01-01 00:00:00',
  to_date timestamp DEFAULT '2099-12-31 23:59:59'
) RETURNS void AS $$
BEGIN
  WITH latest_builds AS (
    SELECT "buildId" FROM "Project" p, LATERAL "latestProjectDomainBuildVirtual"(p)
    UNION
    SELECT "buildId" FROM "Project" p, LATERAL "latestBuildVirtual"(p)
    UNION
    SELECT lb."buildId"
    FROM "Project" p, LATERAL "domainsVirtual"(p) dv, LATERAL "latestBuildVirtual"(dv) lb
  )
  UPDATE "Build"
  SET
    "styleSources" = '[]',
    styles = '[]',
    breakpoints = '[]',
    "styleSourceSelections" = '[]',
    props = '[]',
    instances = '[]',
    "dataSources" = '[]',
    resources = '[]',
    "marketplaceProduct" = '{}',
    "styleManager" = '{}',
    "projectSettings" = '{"meta":{},"compiler":{}}',
    "isCleaned" = true
  WHERE deployment IS NOT NULL
    AND id NOT IN (SELECT "buildId" FROM latest_builds)
    AND "isCleaned" = false
    AND "createdAt" BETWEEN from_date AND to_date;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION restore_development_build(
  project_id text,
  from_build_id text
) RETURNS text AS $$
BEGIN
  UPDATE "Build"
  SET
    version = source.version,
    "lastTransactionId" = source."lastTransactionId",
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
    "styleManager" = source."styleManager",
    "projectSettings" = source."projectSettings"
  FROM (
    SELECT * FROM "Build"
    WHERE "projectId" = project_id AND id = from_build_id
  ) AS source
  WHERE "Build"."projectId" = project_id AND "Build".deployment IS NULL;
  RETURN 'OK';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION clone_project(
  project_id text,
  user_id text,
  title text,
  domain text
) RETURNS "Project" AS $$
DECLARE
  old_project "Project";
  new_project "Project";
BEGIN
  SELECT * FROM "Project" WHERE id = project_id INTO old_project;

  INSERT INTO "Project" (id, "userId", title, domain)
  VALUES (gen_random_uuid(), user_id, title, domain)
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
    "styleManager",
    "projectSettings"
  )
  SELECT
    gen_random_uuid(),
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
    "styleManager",
    "projectSettings"
  FROM "Build"
  WHERE "projectId" = old_project.id AND deployment IS NULL;

  RETURN new_project;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION create_production_build_expected(
  project_id text,
  deployment text,
  expected_version integer
) RETURNS text AS $$
DECLARE
  new_build_id text;
BEGIN
  INSERT INTO "Build" (
    version, "lastTransactionId", pages, breakpoints, styles, "styleSources",
    "styleSourceSelections", props, "dataSources", resources, instances,
    "marketplaceProduct", "styleManager", "projectSettings", "publishStatus", "projectId", id,
    deployment
  )
  SELECT
    version, "lastTransactionId", pages, breakpoints, styles, "styleSources",
    "styleSourceSelections", props, "dataSources", resources, instances,
    "marketplaceProduct", "styleManager", "projectSettings", "publishStatus", "projectId",
    extensions.uuid_generate_v4(), create_production_build_expected.deployment
  FROM "Build"
  WHERE "projectId" = project_id
    AND "Build".deployment IS NULL
    AND version = expected_version
  RETURNING id INTO new_build_id;

  RETURN new_build_id;
END;
$$ LANGUAGE plpgsql;
