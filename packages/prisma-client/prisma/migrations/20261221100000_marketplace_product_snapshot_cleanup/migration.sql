ALTER TABLE "Project"
ADD COLUMN "marketplaceProduct" TEXT NOT NULL DEFAULT '{}';

COMMENT ON INDEX "Build_projectId_createdAt_idx" IS
  'Used to find the latest Build for a project';

UPDATE "Project" AS project
SET "marketplaceProduct" = COALESCE((
  SELECT build."marketplaceProduct"
  FROM "Build" AS build
  WHERE build."projectId" = project.id
    AND build.deployment IS NOT NULL
  ORDER BY build."createdAt" DESC, build.id
  LIMIT 1
), '{}');

CREATE OR REPLACE FUNCTION sync_project_marketplace_product()
RETURNS trigger
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  target_project_id text;
  target_product text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_project_id := OLD."projectId";
  ELSE
    target_project_id := NEW."projectId";
  END IF;

  IF TG_OP = 'INSERT' AND NEW.deployment IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.deployment IS NULL AND NEW.deployment IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."isCleaned" = FALSE AND NEW."isCleaned" = TRUE THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' AND OLD.deployment IS NULL THEN
    RETURN OLD;
  END IF;

  PERFORM 1 FROM "Project" WHERE id = target_project_id FOR UPDATE;
  IF NOT FOUND THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  SELECT build."marketplaceProduct"
  INTO target_product
  FROM "Build" AS build
  WHERE build."projectId" = target_project_id
    AND build.deployment IS NOT NULL
  ORDER BY build."createdAt" DESC, build.id
  LIMIT 1;

  UPDATE "Project"
  SET "marketplaceProduct" = COALESCE(target_product, '{}')
  WHERE id = target_project_id;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Build_sync_project_marketplace_product_insert_delete"
AFTER INSERT OR DELETE ON "Build"
FOR EACH ROW EXECUTE FUNCTION sync_project_marketplace_product();

CREATE TRIGGER "Build_sync_project_marketplace_product_update"
AFTER UPDATE OF deployment, "marketplaceProduct", "createdAt" ON "Build"
FOR EACH ROW EXECUTE FUNCTION sync_project_marketplace_product();

DROP VIEW "ApprovedMarketplaceProduct";
CREATE VIEW "ApprovedMarketplaceProduct" AS
SELECT
  project.id AS "projectId",
  project."marketplaceProduct",
  (
    SELECT auth.token
    FROM "AuthorizationToken" AS auth
    WHERE auth."projectId" = project.id
      AND auth.relation = 'viewers'
    ORDER BY auth.token
    LIMIT 1
  ) AS "authorizationToken"
FROM "Project" AS project
WHERE project."isDeleted" = FALSE
  AND project."marketplaceApprovalStatus" = CAST('APPROVED'::text AS "MarketplaceApprovalStatus");

COMMENT ON VIEW "ApprovedMarketplaceProduct" IS '
Get the latest published marketplace product cached on Project
for non-deleted projects with marketplaceApprovalStatus=APPROVED.
';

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
    "projectSettings" = '{"meta":{},"compiler":{}}',
    "snapshotId" = NULL,
    "snapshotKey" = NULL,
    "isCleaned" = true
  WHERE deployment IS NOT NULL
    AND id NOT IN (SELECT "buildId" FROM latest_builds)
    AND "isCleaned" = false
    AND "createdAt" BETWEEN from_date AND to_date;
END;
$$ LANGUAGE plpgsql;
