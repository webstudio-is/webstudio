const stringifyProxyMarker = Symbol.for("webstudio.stringify-proxy");

const isPromiseLikeObject = (value: object): boolean => {
  try {
    return typeof (value as { then?: unknown }).then === "function";
  } catch {
    return false;
  }
};

export const isStringifyProxy = (value: unknown): value is object =>
  typeof value === "object" &&
  value !== null &&
  Reflect.get(value, stringifyProxyMarker) === true;

export const createJsonStringifyProxy = <T extends object>(
  target: T,
  options?: {
    space?: number;
    excludeKeys?: readonly string[];
    fileMetadata?: boolean;
    stringifyAs?: string;
    readOnly?: boolean;
  }
): T => {
  const proxy = new Proxy(target, {
    // Ignore writes even in strict mode. The same options apply recursively.
    set: options?.readOnly ? () => true : undefined,
    deleteProperty: options?.readOnly ? () => true : undefined,
    get(target, prop, receiver) {
      if (prop === stringifyProxyMarker) {
        return true;
      }
      // Own fields named toString are data. Keep implicit JSON conversion
      // available through the standard primitive conversion hook in that case.
      if (
        (prop === "toString" && !Object.hasOwn(target, prop)) ||
        (prop === Symbol.toPrimitive && Object.hasOwn(target, "toString"))
      ) {
        return function () {
          if (options?.stringifyAs !== undefined) {
            return options.stringifyAs;
          }
          if (options === undefined) {
            return JSON.stringify(target);
          }
          return JSON.stringify(
            target,
            (key, value) => {
              if (options.excludeKeys?.includes(key)) {
                return undefined;
              }
              if (
                options.fileMetadata &&
                typeof File !== "undefined" &&
                value instanceof File
              ) {
                return { name: value.name, type: value.type, size: value.size };
              }
              return value;
            },
            options.space
          );
        };
      }

      const value = Reflect.get(target, prop, receiver);

      if (
        typeof value === "object" &&
        value !== null &&
        !(typeof File !== "undefined" && value instanceof File) &&
        !isPromiseLikeObject(value)
      ) {
        return createJsonStringifyProxy(value, options);
      }

      return value;
    },
  });
  return proxy;
};

export const isPlainObject = (value: unknown): value is object => {
  return (
    Object.prototype.toString.call(value) === "[object Object]" &&
    (Object.getPrototypeOf(value) === null ||
      Object.getPrototypeOf(value) === Object.prototype)
  );
};

export const serializeValue = (value: unknown) => {
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value);
};
