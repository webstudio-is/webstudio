type CompatibilityError = {
  instancePath: string;
  keyword: string;
  params: Record<string, unknown>;
};

export const getLottieCompatibilityReason = (
  data: unknown,
  errors: CompatibilityError[] | null
) => {
  for (const error of errors ?? []) {
    const path = error.instancePath.split("/").slice(1);
    const key =
      error.params.additionalProperty ?? error.params.unevaluatedProperty;
    if (
      (error.keyword === "additionalProperties" ||
        error.keyword === "unevaluatedProperties") &&
      key === "x"
    ) {
      let value = data;
      for (const part of path) {
        const name = part.replaceAll("~1", "/").replaceAll("~0", "~");
        if (!value || typeof value !== "object" || !(name in value)) {
          value = undefined;
          break;
        }
        value = Object.getOwnPropertyDescriptor(value, name)?.value;
      }
      if (
        value &&
        typeof value === "object" &&
        "x" in value &&
        typeof value.x === "string"
      ) {
        return "expression";
      }
    }
    if (path[0] === "layers") {
      if (path.includes("masksProperties")) {
        return "mask";
      }
      if (key === "ef" || path.includes("ef")) {
        return "effect";
      }
      if (
        path[2] === "ddd" ||
        (path[2] === "ks" &&
          (["rx", "ry", "rz", "or"].includes(path[3]) ||
            (error.keyword === "required" &&
              error.params.missingProperty === "rx")))
      ) {
        return "3d";
      }
    }
  }
  return "unknown";
};
