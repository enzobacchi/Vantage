/** Words for the donor map. Pure; the sentences are set in `design-system/vantage/pages/donor-map.md`. */

import { money } from "@/lib/donor-profile/format"
import { townOf } from "@/lib/donors-list/format"

import { parseLatLng } from "./geo"
import type { AtLeast, LeftOffReason, NotOnMap, Within } from "./types"

const count = (n: number): string => n.toLocaleString("en-US")
const plural = (n: number, one: string, many: string): string => `${count(n)} ${n === 1 ? one : many}`

/** "Winter Park, Florida, United States" -> "Winter Park". A typed position ("28.5900, -81.3500") stays whole. */
export function placeShortName(label: string): string {
  if (parseLatLng(label) !== null) return label.trim()
  return label.split(",")[0].trim()
}

/** What the place was understood as: "Near Winter Park, Florida" (the country is left off). */
export function nearLine(label: string): string {
  return `Near ${label.replace(/,\s*United States$/i, "").trim()}`
}

export function withinLabel(within: Within): string {
  return `${within} miles`
}

export function atLeastLabel(atLeast: AtLeast): string {
  if (atLeast === "anyone") return "Anyone"
  if (atLeast === "recent") return "Gave this year or last"
  return `${money(atLeast)} this year or last`
}

/** Under an hour: whole minutes (at least one). From an hour: the nearest five minutes. */
export function durationWords(minutes: number): string {
  if (Math.round(minutes) < 60) {
    const whole = Math.max(1, Math.round(minutes))
    return `${whole} ${whole === 1 ? "minute" : "minutes"}`
  }
  const total = Math.round(minutes / 5) * 5
  const hours = Math.floor(total / 60)
  const rest = total % 60
  const h = `${hours} ${hours === 1 ? "hour" : "hours"}`
  return rest === 0 ? h : `${h} ${rest} minutes`
}

export function drivingLine(a: { totalMinutes: number | null; stops: number; place: string }): string {
  if (a.totalMinutes === null) return "In straight-line order. Driving times aren't available right now."
  if (a.stops === 1) return `About ${durationWords(a.totalMinutes)} from ${a.place}`
  return `About ${durationWords(a.totalMinutes)} of driving from ${a.place}, in this order`
}

export function peopleLine(stops: number): string {
  return plural(stops, "person", "people")
}

export function overflowLine(a: { matched: number; stops: number; meterOn: boolean }): string | null {
  if (a.matched <= a.stops) return null
  const rule = a.meterOn ? "to see first: ready to ask, then the largest gifts" : "with the largest gifts"
  return `${count(a.matched)} people match. These are the ${a.stops} ${rule}.`
}

function milesWords(miles: number): string {
  const whole = Math.round(miles)
  if (whole <= 0) return "Under a mile"
  return `${count(whole)} ${whole === 1 ? "mile" : "miles"}`
}

export function legLine(a: { order: number; minutes: number | null; miles: number; place: string }): string {
  const from = a.order === 1 ? a.place : "the last stop"
  const how = a.minutes === null ? milesWords(a.miles) : durationWords(a.minutes)
  return `${how} from ${from}`
}

export function leftOffLine(n: number, within: Within): string | null {
  if (n <= 0) return null
  const who = n === 1 ? "1 more person is" : `${count(n)} more people are`
  return `${who} within ${withinLabel(within)} and not on this trip.`
}

export function reasonWords(reason: LeftOffReason | "outside", a: { atLeast: AtLeast; within: Within }): string {
  switch (reason) {
    case "under":
      return typeof a.atLeast === "number" ? `gives under ${money(a.atLeast)}` : "gives less than asked"
    case "no_recent_gift":
      return "no gift this year or last"
    case "full":
      return "the trip is full"
    case "outside":
      return `more than ${withinLabel(a.within)} away`
  }
}

export function noMatchLine(a: { place: string; within: Within; atLeast: AtLeast }): string {
  if (a.atLeast === "anyone") return `No one on the map is within ${withinLabel(a.within)} of ${a.place}.`
  const gave = a.atLeast === "recent" ? "gave this year or last" : `gave ${money(a.atLeast)} this year or last`
  return `No one within ${withinLabel(a.within)} of ${a.place} ${gave}.`
}

export function notOnMapLine(counts: NotOnMap, retrying: boolean): string | null {
  const { noAddress, unplaced } = counts
  const all = noAddress + unplaced
  if (all <= 0) return null
  const placing = retrying ? "we are still placing" : "we could not place"
  if (all === 1) {
    return noAddress === 1
      ? "1 person is not on the map: they have no address."
      : `1 person is not on the map: ${placing} their address.`
  }
  const parts: string[] = []
  if (noAddress > 0) parts.push(`${count(noAddress)} ${noAddress === 1 ? "has" : "have"} no address`)
  if (unplaced > 0) parts.push(`${count(unplaced)} ${unplaced === 1 ? "has" : "have"} an address ${placing}`)
  return `${count(all)} people are not on the map: ${parts.join(", ")}.`
}

export function retryResultLine(placed: number): string {
  return placed > 0 ? `Placed ${count(placed)} more.` : "None of them could be placed."
}

export function townLabel(p: { city: string | null; state: string | null }): string | null {
  return townOf(p)
}

export function pinLabel(a: {
  name: string
  town: string | null
  order: number | null
  tripPlanned: boolean
  ready: boolean
}): string {
  const parts = [a.name]
  if (a.town !== null) parts.push(a.town)
  if (a.ready) parts.push("ready to ask")
  const text = parts.join(", ")
  if (a.order !== null) return `Stop ${a.order}: ${text}`
  return a.tripPlanned ? `Not on this trip: ${text}` : text
}

export function mapLabel(place: string | null): string {
  return place === null ? "Map of donors" : `Map of donors near ${place}`
}
