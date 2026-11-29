// Layering rules for src: dependencies point down only (components → store → resources → core → domain).
module.exports = {
    forbidden: [
        {
            name: 'domain-is-a-leaf',
            comment: 'domain/ is pure logic - it must not import from core/, resources/, store/, components/, or composables/.',
            severity: 'error',
            from: { path: '^src/domain/' },
            to: { path: '^src/(core|resources|store|components|composables)/' },
        },
        {
            name: 'core-above-domain',
            comment: 'core/ may import domain/ - but not resources/, store/, components/, composables/.',
            severity: 'error',
            from: { path: '^src/core/' },
            to: { path: '^src/(resources|store|components|composables)/' },
        },
        {
            name: 'resources-above-core',
            comment: 'resources/ may import core/, domain/, composables/ - but not store/ or components/. Cross-resource imports within resources/ are allowed.',
            severity: 'error',
            from: { path: '^src/resources/' },
            to: { path: '^src/(store|components)/' },
        },
    ],
    options: {
        doNotFollow: { path: 'node_modules' },
        tsConfig: { fileName: 'tsconfig.json' },
        tsPreCompilationDeps: true,
        enhancedResolveOptions: {
            extensions: ['.ts', '.js', '.vue'],
        },
    },
}
