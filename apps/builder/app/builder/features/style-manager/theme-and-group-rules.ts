import type {
  StyleManagerGroup,
  StyleManagerTheme,
  StyleSource,
} from "@webstudio-is/sdk";

export type StyleManagerGroupRecord = Pick<StyleManagerGroup, "id" | "name"> & {
  tokenIds: ReadonlyArray<StyleSource["id"]>;
};

export type StyleManagerThemeRecord = Pick<StyleManagerTheme, "id" | "name"> & {
  tokenIds: ReadonlyArray<StyleSource["id"]>;
};

export const buildTokenMembershipMap = <
  RecordType extends { tokenIds: ReadonlyArray<StyleSource["id"]> },
>(
  records: ReadonlyArray<RecordType>
): Map<StyleSource["id"], RecordType[]> => {
  const map = new Map<StyleSource["id"], RecordType[]>();
  for (const record of records) {
    for (const tokenId of new Set(record.tokenIds)) {
      const list = map.get(tokenId) ?? [];
      list.push(record);
      map.set(tokenId, list);
    }
  }
  return map;
};

export const toggleTokenMembership = (
  tokenIds: readonly StyleSource["id"][],
  tokenId: StyleSource["id"]
) =>
  tokenIds.includes(tokenId)
    ? tokenIds.filter((id) => id !== tokenId)
    : [...tokenIds, tokenId];
