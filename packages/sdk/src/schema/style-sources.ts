import { z } from "zod";

const styleSourceId = z.string();
const states = z
  .array(
    z.object({
      selector: z.string().min(1),
      label: z.string().optional(),
    })
  )
  .optional();

const styleSourceToken = z.object({
  type: z.literal("token"),
  id: styleSourceId,
  states,
  name: z.string(),
  locked: z.boolean().optional(),
});

export type StyleSourceToken = z.infer<typeof styleSourceToken>;

const styleSourceLocal = z.object({
  type: z.literal("local"),
  id: styleSourceId,
  states,
});

export const styleSource = z.union([styleSourceToken, styleSourceLocal]);

export type StyleSource = z.infer<typeof styleSource>;

export const styleSources = z.map(styleSourceId, styleSource);

export type StyleSources = z.infer<typeof styleSources>;
