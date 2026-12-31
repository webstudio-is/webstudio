export const repeatUntil = <Item>(array: Item[], count: number) => {
  const repeatedArray: Item[] = [];
  for (let index = 0; index < Math.max(count, array.length); index += 1) {
    repeatedArray.push(array[index % array.length]);
  }
  return repeatedArray;
};

export const moveItem = <Item>(
  items: Item[],
  currentIndex: number,
  newIndex: number
): Item[] => {
  const next = [...items];
  const [item] = next.splice(currentIndex, 1);
  next.splice(newIndex, 0, item);
  return next;
};
