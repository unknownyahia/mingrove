import { type QueryKey, useInfiniteQuery } from "@tanstack/react-query"
import { api, type Page, withCursor } from "./api"

// Cursor pagination for list endpoints ({items} with meta.nextCursor).
export function usePagedList<T>(queryKey: QueryKey, path: string | null) {
    const query = useInfiniteQuery({
        queryKey,
        enabled: path !== null,
        initialPageParam: null as string | null,
        queryFn: ({ pageParam, signal }) => api.page<T>(withCursor(path!, pageParam), signal),
        getNextPageParam: (last: Page<T>) => last.nextCursor ?? undefined
    })
    const items = query.data?.pages.flatMap(page => page.items) ?? []
    return { ...query, items }
}

// The browser's IANA time zone, used for analytics day boundaries.
export function browserTimeZone(): string {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
    } catch {
        return "UTC"
    }
}
