/**
 * Role-to-capability rows - the frontend mirror of the backend abilities map.
 *
 * Every control on the widget and dashboard reads these rows; a role string is
 * compared only inside the domain tables (`role.ts`, `status.ts`, this file).
 */
import type { Role } from '@/domain/role'

/** Who a role may act on: every report, only its own, or none. */
export type Reach = 'any' | 'own' | 'none'

export interface RoleCapabilities {
    /** List and view reports. `own` is scoped by the API, never a client filter. */
    view: Reach
    create: boolean
    /** Change status, assign members, set priority or due date. */
    update: Reach
    delete: Reach
    /** Read and write comments; screenshot/video reads ride the report view. */
    comment: Reach
    /** @-mention autocomplete in report and comment bodies. */
    mention: boolean
}

export const ROLE_CAPABILITIES: Record<Role, RoleCapabilities> = {
    guest:     { view: 'own',  create: true, update: 'none', delete: 'own', comment: 'own', mention: false },
    reporter:  { view: 'any',  create: true, update: 'own',  delete: 'own', comment: 'any', mention: true },
    developer: { view: 'any',  create: true, update: 'any',  delete: 'own', comment: 'any', mention: true },
    admin:     { view: 'any',  create: true, update: 'any',  delete: 'any', comment: 'any', mention: true },
}

/** Signed-out visitors hold nothing; `create` waits for a session. */
const SIGNED_OUT: RoleCapabilities = {
    view: 'none', create: false, update: 'none', delete: 'none', comment: 'none', mention: false,
}

export function capabilitiesFor(role: Role | string | null | undefined): RoleCapabilities {
    return (role && ROLE_CAPABILITIES[role as Role]) || SIGNED_OUT
}

/** Whether a reach permits acting on `isOwn` work. */
export function allows(reach: Reach, isOwn: boolean): boolean {
    return reach === 'any' || (reach === 'own' && isOwn)
}
