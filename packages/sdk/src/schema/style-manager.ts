import { z } from "zod";

export const styleManagerCollectionId = z.string().min(1);
export const styleManagerGroupId = z.string().min(1);

export const styleManagerCollection = z.object({
  id: styleManagerCollectionId,
  name: z.string().trim().min(1),
  tokenIds: z.array(z.string().min(1)),
});

export type StyleManagerCollection = z.infer<typeof styleManagerCollection>;

export const styleManagerGroup = z.object({
  id: styleManagerGroupId,
  name: z.string().trim().min(1),
  styleSourceId: z.string().min(1),
  // Group members use CSS spelling for both ordinary and custom properties.
  properties: z.array(
    z
      .string()
      .trim()
      .min(1)
      .refine((name) => name !== "--")
  ),
});

export type StyleManagerGroup = z.infer<typeof styleManagerGroup>;

const legacyMode = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1),
  value: z.string().trim().min(1),
});

export const styleManagerSettings = z
  .object({
    collections: z.array(styleManagerCollection).default([]),
    groups: z.array(styleManagerGroup).default([]),
    // Distinguish an intentionally empty layout from a source with no saved layout.
    emptyGroupSourceIds: z.array(z.string().min(1)).optional(),
    // Preserve earlier drafts without initializing mode settings on new projects.
    modes: z.array(legacyMode).optional(),
    siteModeIds: z.array(z.string().min(1)).optional(),
  })
  .superRefine((data, context) => {
    const collectionIds = new Set<string>();
    const collectionNames = new Set<string>();
    for (const [index, collection] of data.collections.entries()) {
      if (collectionIds.has(collection.id)) {
        context.addIssue({
          code: "custom",
          path: ["collections", index, "id"],
          message: "Duplicate collection id",
        });
      }
      collectionIds.add(collection.id);
      const normalizedName = collection.name.trim().toLowerCase();
      if (collectionNames.has(normalizedName)) {
        context.addIssue({
          code: "custom",
          path: ["collections", index, "name"],
          message: "Duplicate collection name",
        });
      }
      collectionNames.add(normalizedName);
    }

    const groupIds = new Set<string>();
    const groupNamesBySource = new Map<string, Set<string>>();
    const propertiesBySource = new Map<string, Set<string>>();
    for (const [index, group] of data.groups.entries()) {
      if (groupIds.has(group.id)) {
        context.addIssue({
          code: "custom",
          path: ["groups", index, "id"],
          message: "Duplicate variable group id",
        });
      }
      groupIds.add(group.id);
      let sourceNames = groupNamesBySource.get(group.styleSourceId);
      if (sourceNames === undefined) {
        sourceNames = new Set();
        groupNamesBySource.set(group.styleSourceId, sourceNames);
      }
      const normalizedName = group.name.trim().toLowerCase();
      if (sourceNames.has(normalizedName)) {
        context.addIssue({
          code: "custom",
          path: ["groups", index, "name"],
          message: "Duplicate variable group name in style source",
        });
      }
      sourceNames.add(normalizedName);

      let sourceVars = propertiesBySource.get(group.styleSourceId);
      if (sourceVars === undefined) {
        sourceVars = new Set();
        propertiesBySource.set(group.styleSourceId, sourceVars);
      }
      for (const [varIndex, variable] of group.properties.entries()) {
        if (sourceVars.has(variable)) {
          context.addIssue({
            code: "custom",
            path: ["groups", index, "properties", varIndex],
            message: `Variable ${variable} is assigned to multiple groups in the same style source`,
          });
        }
        sourceVars.add(variable);
      }
    }
  });

export type StyleManagerSettings = z.infer<typeof styleManagerSettings>;

export const createEmptyStyleManagerSettings = (): StyleManagerSettings => ({
  collections: [],
  groups: [],
});

export const parseStyleManagerSettings = (
  value: unknown
): StyleManagerSettings => {
  if (value === undefined || value === null) {
    return createEmptyStyleManagerSettings();
  }
  return styleManagerSettings.parse(value);
};
