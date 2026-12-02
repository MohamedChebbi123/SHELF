// epub.js internal modules patched by src/components/reader/epubLeakFix.ts (no bundled typings for these paths).
declare module 'epubjs/src/managers/default/index' {
  const DefaultViewManager: { prototype: object }
  export default DefaultViewManager
}
declare module 'epubjs/src/managers/continuous/index' {
  const ContinuousViewManager: { prototype: object }
  export default ContinuousViewManager
}
declare module 'epubjs/src/managers/helpers/stage' {
  const Stage: { prototype: object }
  export default Stage
}
