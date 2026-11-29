/**
 * Display-name initials, mirroring the backend `User::getInitialsAttribute`
 * accessor (first character of the first two words, uppercased).
 */
export function initialsFromName(name: string): string {
    return name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(word => word.charAt(0).toUpperCase())
        .join('')
}
