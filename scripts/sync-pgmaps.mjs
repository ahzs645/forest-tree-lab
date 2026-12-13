// Reproduce the small, MIT-licensed PGMaps source snapshot. Only maintainers
// updating this snapshot need a PGMaps checkout. No network access or build.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'

const revision = '729814eaec0c438f1727a5b273c470365a3ad420'
const checkout = process.argv[2]
if (!checkout) throw Error('Usage: npm run sync:pgmaps -- /path/to/PGMaps')
function source(file) {
  const path = file === 'solarPosition' ? 'src/lib/geo/solarPosition.ts' : 'src/pages/dev-forestry/' + file + '.ts'
  return execFileSync('git', ['show', revision + ':' + path], { cwd: resolve(checkout), encoding: 'utf8' })
}
function pick(file, names) {
  const input = ts.createSourceFile(file + '.ts', source(file), ts.ScriptTarget.Latest)
  const chunks = []
  const requested = new Set(names.split(/\s+/))
  for (const stmt of input.statements) {
    const name = ts.isVariableStatement(stmt)
      ? stmt.declarationList.declarations[0].name.getText(input)
      : stmt.name?.getText(input)
    if (requested.delete(name)) chunks.push(stmt.getFullText(input).trim())
  }
  if (requested.size) throw Error(file + ' missing ' + [...requested].join(', '))
  return chunks.join('\n\n') + '\n'
}
function save(file, text) {
  writeFileSync('src/pgmaps/' + file + '.ts', '// PGMaps ' + revision + ' · MIT · see NOTICE.md\n' + text)
}
for (const name of [
  'impostor',
  'impostorBake',
  'treeGeometry',
  'treeSprays',
  'treeLayer',
  'atlasMips',
  'sceneComponents',
  'sceneCamera',
  'scenePosting',
  'engineChannel',
  'solarPosition',
]) {
  const text = source(name)
  save(
    name,
    name === 'engineChannel'
      ? text.replace(
          'Run npm run engines:build.',
          'Import workers with npm run workers -- <folder> and restart the lab.',
        )
      : text,
  )
}
save(
  'forest',
  pick(
    'forest',
    `TreeSpeciesId TREE_SPECIES_IDS isBroadleaf PackageSpeciesId PACKAGE_SPECIES_IDS TreeForm
 ConiferSpeciesId TreeDrawingId TREE_DRAWING_IDS PINNED_DRAWING_SEEDS drawingSeedIndex treeDrawing drawingSpecies
 VARIANTS_PER_SPECIES SPECIES_CROWN_RATIO TreeInstance ForestMesh mulberry32 seedForCell LOWEST_TREE_SUN_DEGREES treeSunDirection
 stemTurn CONE_BASE_DIAMETER ViewingGap crownColor`,
  ),
)
save('forestConfiguration', pick('forestConfiguration', 'TreeLook TreeStyle'))
save(
  'externalRenderers',
  "import { sunPosition } from './solarPosition'\n\n" +
    pick(
      'externalRenderers',
      `EngineWeather EngineSun EngineEnvironmentChoice EngineLook NO_HAZE_KM DEFAULT_ENGINE_ENVIRONMENT
 ENGINE_WEATHER siteTimeZone EngineEnvironment pad localDate zoneOffsetMinutes knownZone engineEnvironment`,
    ),
)
save(
  'scenePackage',
  `import type { EngineEnvironment } from './externalRenderers'
import type { PackageSpeciesId } from './forest'
import type { SceneCamera } from './sceneCamera'

` +
    pick('sceneStand', 'SceneStandRecord SceneStandGrid') +
    '\n' +
    pick(
      'scenePackage',
      `SCENE_PACKAGE_FORMAT SCENE_PACKAGE_VERSION SCENE_DEBRIS_FIELDS SCENE_TREATED_FIELDS SCENE_TREATED_KINDS ScenePackage`,
    ),
)
