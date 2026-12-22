export const isCssWhitespace = (char: string): boolean =>
  char === " " ||
  char === "\t" ||
  char === "\n" ||
  char === "\r" ||
  char === "\f";

export const decodeCssEscape = (
  input: string,
  backslashIndex: number
): { char: string; nextIndex: number } | undefined => {
  if (backslashIndex + 1 >= input.length) {
    return undefined;
  }
  const next = input[backslashIndex + 1];
  if (next === "\n" || next === "\r" || next === "\f") {
    return undefined;
  }
  if (/^[0-9a-fA-F]$/.test(next)) {
    let index = backslashIndex + 2;
    let hexCount = 1;
    while (
      index < input.length &&
      hexCount < 6 &&
      /^[0-9a-fA-F]$/.test(input[index])
    ) {
      index += 1;
      hexCount += 1;
    }
    const codePoint = Number.parseInt(
      input.slice(backslashIndex + 1, index),
      16
    );
    if (index < input.length && isCssWhitespace(input[index])) {
      if (input[index] === "\r" && input[index + 1] === "\n") {
        index += 2;
      } else {
        index += 1;
      }
    }
    const char =
      codePoint === 0 ||
      codePoint > 0x10ffff ||
      (codePoint >= 0xd800 && codePoint <= 0xdfff)
        ? "\uFFFD"
        : String.fromCodePoint(codePoint);
    return { char, nextIndex: index };
  }
  return { char: next, nextIndex: backslashIndex + 2 };
};

export const readCssString = (
  input: string,
  startIndex: number
): { value: string; nextIndex: number } | undefined => {
  const quote = input[startIndex];
  if (quote !== '"' && quote !== "'") {
    return undefined;
  }
  let index = startIndex + 1;
  let value = "";
  while (index < input.length) {
    const current = input[index];
    if (current === "\\") {
      const next = input[index + 1];
      if (next === "\r" && input[index + 2] === "\n") {
        index += 3;
        continue;
      }
      if (next === "\n" || next === "\r" || next === "\f") {
        index += 2;
        continue;
      }
      const decoded = decodeCssEscape(input, index);
      if (decoded === undefined) {
        return undefined;
      }
      value += decoded.char;
      index = decoded.nextIndex;
      continue;
    }
    if (current === quote) {
      return { value, nextIndex: index + 1 };
    }
    if (current === "\n" || current === "\r" || current === "\f") {
      return undefined;
    }
    value += current;
    index += 1;
  }
  return undefined;
};
