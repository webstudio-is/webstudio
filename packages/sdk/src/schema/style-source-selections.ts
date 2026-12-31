import { z } from "zod";

const instanceId = z.string();

const styleSourceId = z.string();

export const styleSourceSelection = z.object({
  instanceId: instanceId,
  values: z.array(styleSourceId),
});

export type StyleSourceSelection = z.infer<typeof styleSourceSelection>;

export const styleSourceSelections = z.map(instanceId, styleSourceSelection);

export type StyleSourceSelections = z.infer<typeof styleSourceSelections>;

export const getStyleSourceAdditionIndex = (
  values: readonly string[],
  styleSourceId: string,
  index = values.length
): number | undefined => (values.includes(styleSourceId) ? undefined : index);

export const addStyleSourceId = (
  values: string[],
  styleSourceId: string,
  index = values.length
): void => {
  const insertionIndex = getStyleSourceAdditionIndex(
    values,
    styleSourceId,
    index
  );
  if (insertionIndex !== undefined) {
    values.splice(insertionIndex, 0, styleSourceId);
  }
};

export const uniqueStyleSourceIds = (ids: Iterable<string>): string[] =>
  [...new Set([...ids].reverse())].reverse();
