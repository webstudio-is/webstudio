const cache = new WeakMap<Element | Document, Map<string, ViewTimeline>>();

type ViewTimelineParams = NonNullable<
  ConstructorParameters<typeof ViewTimeline>[0]
>;

export const createMemoizedTimeline = ({
  subject,
  axis,
  inset,
}: ViewTimelineParams): ViewTimeline => {
  if (!subject) {
    return new ViewTimeline({
      subject,
      axis,
      inset,
    });
  }

  // Create a key for the inner Map based on axis and inset
  const paramsKey = `${axis}-${inset}`;

  if (!cache.has(subject)) {
    // If no cache exists for this subject, create a new inner Map
    cache.set(subject, new Map<string, ViewTimeline>());
  }

  const subjectCache = cache.get(subject)!; // Get the inner Map for this subject

  if (subjectCache.has(paramsKey)) {
    // If a ViewTimeline for these params exists, return the cached one
    return subjectCache.get(paramsKey)!;
  }

  // Create a new ViewTimeline instance
  const timeline = new ViewTimeline({
    subject,
    axis,
    inset,
  });

  // Cache the new instance
  subjectCache.set(paramsKey, timeline);

  return timeline;
};
