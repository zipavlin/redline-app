// Role
export const ROLES = ['guest', 'reporter', 'developer', 'admin'] as const
export type Role = (typeof ROLES)[number]

/** Derive the isDeveloper/isAdmin booleans from a role. Single source of truth. */
export function roleFlags(role: Role | string): { isDeveloper: boolean; isAdmin: boolean } {
    return {
        isDeveloper: role === 'developer' || role === 'admin',
        isAdmin: role === 'admin',
    }
}

/** Display label for the users admin surface. */
export function roleLabel(role: Role | string | null | undefined): string {
    return ({ guest: 'Guest', reporter: 'Reporter', developer: 'Developer', admin: 'Admin' } as Record<string, string>)[role ?? ''] ?? '-'
}

/** Badge color for the users admin surface. */
export function roleColor(role: Role | string | null | undefined): string {
    return ({ guest: 'neutral', reporter: 'neutral', developer: 'info', admin: 'primary' } as Record<string, string>)[role ?? ''] ?? 'neutral'
}
