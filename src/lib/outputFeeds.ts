// The two shapes of an output assignment's `feeds` (open-live#673): kept out of
// api.ts so the store can use the guard while tests mock the API client.
import type { OutputFeeds, ProgramFeeds } from '@/lib/api'

/** Whether `feeds` is a `tams` assignment's `OutputFeeds` (only that shape has `sources`). */
export function isOutputFeeds(feeds: OutputFeeds | ProgramFeeds | undefined): feeds is OutputFeeds {
  return !!feeds && Array.isArray((feeds as Partial<OutputFeeds>).sources)
}
