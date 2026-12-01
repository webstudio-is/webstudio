import { computeExpressionWithinScope } from "@webstudio-is/project-build/runtime";

export const evaluateExpressionWithinScope = async (
  expression: string,
  scope: Record<string, unknown>
) => computeExpressionWithinScope(expression, scope);
