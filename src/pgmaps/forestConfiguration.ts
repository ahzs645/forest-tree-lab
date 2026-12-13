// PGMaps 729814eaec0c438f1727a5b273c470365a3ad420 · MIT · see NOTICE.md
export type TreeLook = 'flat' | 'lit'

/**
 * `baked` draws each stem as a card taken from its own detailed mesh, from the side the eye stands
 * on (`impostorBake.ts`); the others are the drawn silhouettes and the solid cones.
 */
export type TreeStyle = 'billboard' | 'solid' | 'hybrid' | 'baked'
