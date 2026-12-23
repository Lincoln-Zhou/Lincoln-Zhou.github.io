export const maxGroupSize = 6

// Keep the reading order. For five frames put the wider pair on its own
// row so that the two rows end up as close in height as possible.
export function photoRows(photos) {
  if (photos.length <= 3) return [photos]
  const ratio = (p) => p.width / p.height
  const firstPair = ratio(photos[0]) + ratio(photos[1])
  const lastPair = ratio(photos.at(-2)) + ratio(photos.at(-1))
  const split = photos.length === 4 || (photos.length === 5 && firstPair > lastPair) ? 2 : 3
  return [photos.slice(0, split), photos.slice(split)]
}
