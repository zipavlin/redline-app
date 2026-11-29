import { ApiResponseError, isUnauthenticatedBody } from '@/core/api/errors'

/**
 * A plain 403 is the member-policy denial; a 403 carrying the `unauthenticated`
 * marker is a dead session and must not hide the filter.
 */
export function isMemberFilterDenied(error: unknown): boolean {
    return error instanceof ApiResponseError
        && error.status === 403
        && !isUnauthenticatedBody(error.data)
}