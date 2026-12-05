/**
 * YouTube links: only the video id is ever taken from one, and the email is
 * built from that id, never from the pasted address. Pure.
 */

const HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com"])
const ID = /^[A-Za-z0-9_-]{11}$/
const ID_PATHS = new Set(["shorts", "embed", "live"])

/** The video id in a YouTube address, or null for anything else. */
export function youtubeId(url: string): string | null {
  if (typeof url !== "string") return null
  let u: URL
  try {
    u = new URL(url.trim())
  } catch {
    return null
  }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) return null
  const host = u.hostname.toLowerCase()
  if (!HOSTS.has(host)) return null
  const segments = u.pathname.split("/").filter(Boolean)
  let candidate: string | null = null
  if (host === "youtu.be") {
    if (segments.length === 1) candidate = segments[0]
  } else if (segments.length === 1 && segments[0] === "watch") {
    candidate = u.searchParams.get("v")
  } else if (segments.length === 2 && ID_PATHS.has(segments[0])) {
    candidate = segments[1]
  }
  return candidate !== null && ID.test(candidate) ? candidate : null
}

export function youtubeThumbnail(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
}

export function youtubeWatchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`
}
