// PGMaps 729814eaec0c438f1727a5b273c470365a3ad420 · MIT · see NOTICE.md
import { sunPosition } from './solarPosition'

export type EngineWeather = 'clear' | 'overcast' | 'rain' | 'snow'

/** How the engine lights the scene: from the sun's true position, or kept to daylight (the engines' own look). */
export type EngineSun = 'true' | 'daylight'

/** The light and weather an engine draws, as chosen in View options. Display only, like the renderer itself. */
export type EngineEnvironmentChoice = {
  /** Local date at the site, `YYYY-MM-DD`; null for today there. */
  date: string | null
  /** Local time at the site, `HH:MM`. */
  time: string
  /** The site's IANA time zone; null takes it from the place (`siteTimeZone`). */
  timeZone: string | null
  /**
   * `true`: the light comes from where the sun is at that instant, below the horizon none. `daylight`: an engine
   * may lift a low sun or move a night clock to dusk so the picture stays lit; the engine reports what it drew.
   */
  sun: EngineSun
  /** Snow lying on the ground (more on open and flat ground), or bare ground. */
  ground: 'bare' | 'snow'
  weather: EngineWeather
  /** Share of the sky under cloud in clear weather, 0–1 (`ENGINE_CLOUDS`); overcast, rain and snow are 1. */
  cloudCover: number
  /** How far one can see, km (`ENGINE_VISIBILITY`): the haze every engine draws over distance. */
  visibilityKm: number
  /** Wind over water, m/s: 0 a mirror, 2–4 a ripple, 8+ whitecaps (Cox–Munk roughness). */
  windMs?: number
  /** Exposure compensation for the preview's lit image, in stops. */
  exposureStops?: number
  /** `via`: the consultants' convention (dark olive canopy, mirror lakes, little haze); `photo`: a photo's look. */
  look?: EngineLook
}

export type EngineLook = 'via' | 'photo'

/** A visibility this far or farther means no haze at all: engines draw no aerial perspective. */
export const NO_HAZE_KM = 1000

export const DEFAULT_ENGINE_ENVIRONMENT: EngineEnvironmentChoice = {
  date: null,
  time: '14:00',
  timeZone: null,
  sun: 'true',
  ground: 'bare',
  weather: 'clear',
  // A clear sky: clouds pull the eye from the blocks, and the VIAs' renders draw none (owner's choice, 2 December 2026).
  cloudCover: 0,
  // No haze for now: a far slope's colour is then the engine's own, as the VIAs' renders draw it.
  visibilityKm: NO_HAZE_KM,
  windMs: 0,
  look: 'via',
}

export const ENGINE_WEATHER: ReadonlyArray<{ id: EngineWeather; label: string }> = [
  { id: 'clear', label: 'Clear' },
  { id: 'overcast', label: 'Overcast' },
  { id: 'rain', label: 'Rain' },
  { id: 'snow', label: 'Snowing' },
]

/**
 * The clock a B.C. site keeps, from its place. A coarse screen of the boundaries, not a survey of them: the Peace and
 * Northern Rockies (Dawson Creek, Fort St. John, Chetwynd, Tumbler Ridge, Fort Nelson) and Creston keep Mountain
 * standard time all year, the East Kootenay (Golden, Invermere, Cranbrook, Fernie) keeps Mountain, and the rest
 * Pacific; Mackenzie, McBride, Kaslo and Nelson stay Pacific. View options can override it.
 */
export function siteTimeZone(place: { lng: number; lat: number }): string {
  const { lng, lat } = place
  if ((lat >= 54.8 && lng >= -122.2) || (lat >= 57 && lng >= -125)) return 'America/Dawson_Creek'
  if (lat < 49.35 && lng >= -116.75 && lng <= -116.3) return 'America/Dawson_Creek' // Creston
  if (lat < 52.5 && (lng >= -116.7 || (lat >= 50.8 && lng >= -117.6))) return 'America/Edmonton'
  return 'America/Vancouver'
}

export type EngineEnvironment = {
  type: 'pgmaps-environment'
  /** ISO 8601 at the site's offset, e.g. `2026-07-15T14:00:00-07:00`; the engine places the sun from it. */
  dateTime: string
  /** The same instant in UTC, e.g. `2026-07-15T21:00:00.000Z`. */
  utc: string
  /** The site's IANA time zone the date and time were read in. */
  timeZone: string
  latitude: number
  longitude: number
  sun: EngineSun
  /**
   * The sun at that instant and place (`sunPosition`, NOAA's equations), worked out once here so that every engine
   * lights the same moment from the same direction: threejs-sky's own ephemeris put it 0.25° lower and 0.7° round.
   */
  sunPosition: { elevationDegrees: number; azimuthDegrees: number }
  ground: EngineEnvironmentChoice['ground']
  weather: EngineWeather
  /**
   * Share of the sky under cloud, 0–1: the choice in clear weather, 1 in overcast, rain or snow. Engines draw this
   * much cloud whatever their own weather presets say, so two renderers can be compared under one sky.
   */
  cloudCover: number
  /**
   * Meteorological visibility, km: engines fade distance with Koschmieder's law (contrast 2% at this range,
   * extinction 3.912 / visibility), so the haze over a far slope is the same in every renderer. `NO_HAZE_KM` (1000)
   * or more: no haze at all.
   */
  visibilityKm: number
  /**
   * Wind over water, m/s. Engines shade water with Fresnel F0 ≈ 0.02 and Cox–Munk roughness
   * (σ² ≈ 0.003 + 0.00512 · wind): 0 a mirror, a few m/s a ripple.
   */
  windMs: number
  exposureStops?: number
  /**
   * `via`: the convention of the consultants' renders (dark olive canopy ≈ #2a3a2a, crisp mirror lakes, haze only
   * past 8–10 km, a cloudless gradient sky). `photo`: a photograph's look (haze from `visibilityKm`, blue-grey far
   * forest, wind-rippled water reflecting the sky). Display only.
   */
  look: EngineLook
}

const pad = (value: number) => String(Math.trunc(Math.abs(value))).padStart(2, '0')

/** `YYYY-MM-DD` of a date in this computer's time zone, or in `timeZone` when given. */
export function localDate(date: Date, timeZone?: string): string {
  if (!timeZone) return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}`
}

/** Minutes a time zone is ahead of UTC at an instant (negative west of Greenwich). */
function zoneOffsetMinutes(timeZone: string, instant: number): number {
  const name =
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
      .formatToParts(instant)
      .find((part) => part.type === 'timeZoneName')?.value ?? 'GMT'
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name)
  return match ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0
}

const knownZone = (timeZone: string | null | undefined): timeZone is string => {
  if (!timeZone) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return true
  } catch {
    return false
  }
}

/**
 * The environment message for a place. The date and time are the site's wall clock, read in the site's time zone
 * (the choice's, else `siteTimeZone`), never this computer's: the same entry on two computers is the same instant.
 * The message carries that day's offset and the UTC instant. A malformed date or time falls back to today at the
 * site and the default time; in a spring-forward gap the clock reads an hour on.
 */
export function engineEnvironment(
  choice: EngineEnvironmentChoice,
  place: { lng: number; lat: number },
  today: Date,
): EngineEnvironment {
  const timeZone = knownZone(choice.timeZone) ? choice.timeZone : siteTimeZone(place)
  const dateMatch =
    /^(\d{4})-(\d{2})-(\d{2})$/.exec(choice.date ?? '') ?? /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate(today, timeZone))!
  const timeMatch =
    /^(\d{1,2}):(\d{2})$/.exec(choice.time) ?? /^(\d{1,2}):(\d{2})$/.exec(DEFAULT_ENGINE_ENVIRONMENT.time)!
  const [year, month, day] = [Number(dateMatch[1]), Number(dateMatch[2]), Number(dateMatch[3])]
  const [hours, minutes] = [Math.min(23, Number(timeMatch[1])), Math.min(59, Number(timeMatch[2]))]
  // The wall clock as if it were UTC, less the zone's offset; checked again at the result for a change of offset.
  const wall = Date.UTC(year, month - 1, day, hours, minutes)
  let instant = wall - zoneOffsetMinutes(timeZone, wall) * 60_000
  instant = wall - zoneOffsetMinutes(timeZone, instant) * 60_000
  const offset = zoneOffsetMinutes(timeZone, instant)
  const shown = new Date(instant + offset * 60_000)
  const sign = offset < 0 ? '-' : '+'
  const latitude = Math.round(place.lat * 1e5) / 1e5
  const longitude = Math.round(place.lng * 1e5) / 1e5
  const sun = sunPosition(instant, { lng: longitude, lat: latitude })
  return {
    type: 'pgmaps-environment',
    dateTime: `${shown.getUTCFullYear()}-${pad(shown.getUTCMonth() + 1)}-${pad(shown.getUTCDate())}T${pad(shown.getUTCHours())}:${pad(shown.getUTCMinutes())}:00${sign}${pad(offset / 60)}:${pad(offset % 60)}`,
    utc: new Date(instant).toISOString(),
    timeZone,
    latitude,
    longitude,
    sun: choice.sun === 'daylight' ? 'daylight' : 'true',
    sunPosition: {
      elevationDegrees: Math.round(sun.elevationDegrees * 100) / 100,
      azimuthDegrees: Math.round(sun.azimuthDegrees * 100) / 100,
    },
    ground: choice.ground === 'snow' ? 'snow' : 'bare',
    weather: ENGINE_WEATHER.some((entry) => entry.id === choice.weather) ? choice.weather : 'clear',
    cloudCover:
      choice.weather !== 'clear' && ENGINE_WEATHER.some((entry) => entry.id === choice.weather)
        ? 1
        : Number.isFinite(choice.cloudCover)
          ? Math.min(1, Math.max(0, choice.cloudCover))
          : DEFAULT_ENGINE_ENVIRONMENT.cloudCover,
    windMs: Number.isFinite(choice.windMs) ? Math.min(20, Math.max(0, choice.windMs!)) : 0,
    ...(typeof choice.exposureStops === 'number' && Number.isFinite(choice.exposureStops)
      ? { exposureStops: Math.max(-1, Math.min(2, choice.exposureStops)) }
      : {}),
    look: choice.look === 'photo' ? 'photo' : 'via',
    visibilityKm:
      Number.isFinite(choice.visibilityKm) && choice.visibilityKm > 0
        ? choice.visibilityKm >= NO_HAZE_KM
          ? NO_HAZE_KM
          : Math.min(200, Math.max(0.5, choice.visibilityKm))
        : DEFAULT_ENGINE_ENVIRONMENT.visibilityKm,
  }
}
