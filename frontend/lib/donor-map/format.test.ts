import { describe, expect, it } from "vitest"

import {
  atLeastLabel,
  drivingLine,
  durationWords,
  leftOffLine,
  legLine,
  mapLabel,
  nearLine,
  noMatchLine,
  notOnMapLine,
  overflowLine,
  peopleLine,
  pinLabel,
  placeShortName,
  reasonWords,
  retryResultLine,
  townLabel,
  withinLabel,
} from "./format"

describe("placeShortName", () => {
  it("takes the text before the first comma", () => {
    expect(placeShortName("Winter Park, Florida, United States")).toBe("Winter Park")
    expect(placeShortName("  Orlando , FL")).toBe("Orlando")
  })
  it("keeps a label with no comma", () => {
    expect(placeShortName("Winter Park")).toBe("Winter Park")
  })
  it("keeps a typed position whole", () => {
    expect(placeShortName("28.5900, -81.3500")).toBe("28.5900, -81.3500")
  })
})

describe("nearLine", () => {
  it("says what the place was understood as, without the country", () => {
    expect(nearLine("Winter Park, Florida, United States")).toBe("Near Winter Park, Florida")
    expect(nearLine("Winter Park, Florida 32789, United States")).toBe("Near Winter Park, Florida 32789")
  })
  it("leaves other labels as they are", () => {
    expect(nearLine("Toronto, Ontario, Canada")).toBe("Near Toronto, Ontario, Canada")
    expect(nearLine("28.5900, -81.3500")).toBe("Near 28.5900, -81.3500")
  })
})

describe("labels", () => {
  it("withinLabel", () => {
    expect(withinLabel(25)).toBe("25 miles")
    expect(withinLabel(10)).toBe("10 miles")
  })
  it("atLeastLabel", () => {
    expect(atLeastLabel("anyone")).toBe("Anyone")
    expect(atLeastLabel("recent")).toBe("Gave this year or last")
    expect(atLeastLabel(500)).toBe("$500 this year or last")
    expect(atLeastLabel(1000)).toBe("$1,000 this year or last")
    expect(atLeastLabel(5000)).toBe("$5,000 this year or last")
  })
  it("mapLabel", () => {
    expect(mapLabel(null)).toBe("Map of donors")
    expect(mapLabel("Winter Park")).toBe("Map of donors near Winter Park")
  })
})

describe("durationWords", () => {
  const cases: Array<[number, string]> = [
    [0.4, "1 minute"],
    [1, "1 minute"],
    [45, "45 minutes"],
    [59, "59 minutes"],
    [59.6, "1 hour"],
    [60, "1 hour"],
    [62, "1 hour"],
    [63, "1 hour 5 minutes"],
    [130, "2 hours 10 minutes"],
    [177, "2 hours 55 minutes"],
  ]
  for (const [minutes, words] of cases) {
    it(`${minutes} is ${words}`, () => expect(durationWords(minutes)).toBe(words))
  }
})

describe("drivingLine and peopleLine", () => {
  it("says the time for several stops", () => {
    expect(drivingLine({ totalMinutes: 130, stops: 7, place: "Winter Park" })).toBe(
      "About 2 hours 10 minutes of driving from Winter Park, in this order"
    )
  })
  it("says the time for one stop", () => {
    expect(drivingLine({ totalMinutes: 25, stops: 1, place: "Winter Park" })).toBe("About 25 minutes from Winter Park")
  })
  it("says so when there is no driving time", () => {
    expect(drivingLine({ totalMinutes: null, stops: 7, place: "Winter Park" })).toBe(
      "In straight-line order. Driving times aren't available right now."
    )
  })
  it("counts people", () => {
    expect(peopleLine(1)).toBe("1 person")
    expect(peopleLine(7)).toBe("7 people")
  })
})

describe("overflowLine", () => {
  it("is null when everyone fits", () => {
    expect(overflowLine({ matched: 10, stops: 10, meterOn: true })).toBeNull()
    expect(overflowLine({ matched: 3, stops: 3, meterOn: false })).toBeNull()
  })
  it("explains the ten", () => {
    expect(overflowLine({ matched: 23, stops: 10, meterOn: true })).toBe(
      "23 people match. These are the 10 to see first: ready to ask, then the largest gifts."
    )
    expect(overflowLine({ matched: 23, stops: 10, meterOn: false })).toBe(
      "23 people match. These are the 10 with the largest gifts."
    )
  })
})

describe("legLine", () => {
  it("reads minutes from the place for the first stop and from the last stop after", () => {
    expect(legLine({ order: 1, minutes: 9, miles: 4, place: "Winter Park" })).toBe("9 minutes from Winter Park")
    expect(legLine({ order: 2, minutes: 12, miles: 4, place: "Winter Park" })).toBe("12 minutes from the last stop")
  })
  it("falls back to miles", () => {
    expect(legLine({ order: 1, minutes: null, miles: 3.2, place: "Winter Park" })).toBe("3 miles from Winter Park")
    expect(legLine({ order: 3, minutes: null, miles: 2.6, place: "Winter Park" })).toBe("3 miles from the last stop")
    expect(legLine({ order: 3, minutes: null, miles: 1.2, place: "Winter Park" })).toBe("1 mile from the last stop")
    expect(legLine({ order: 1, minutes: null, miles: 0.3, place: "Winter Park" })).toBe("Under a mile from Winter Park")
    expect(legLine({ order: 2, minutes: null, miles: 0.3, place: "Winter Park" })).toBe("Under a mile from the last stop")
  })
})

describe("leftOffLine", () => {
  it("is null for none", () => expect(leftOffLine(0, 25)).toBeNull())
  it("counts people", () => {
    expect(leftOffLine(1, 25)).toBe("1 more person is within 25 miles and not on this trip.")
    expect(leftOffLine(5, 25)).toBe("5 more people are within 25 miles and not on this trip.")
  })
})

describe("reasonWords", () => {
  const a = { atLeast: 1000 as const, within: 25 as const }
  it("covers every reason", () => {
    expect(reasonWords("under", a)).toBe("gives under $1,000")
    expect(reasonWords("no_recent_gift", { ...a, atLeast: "recent" })).toBe("no gift this year or last")
    expect(reasonWords("full", a)).toBe("the trip is full")
    expect(reasonWords("outside", a)).toBe("more than 25 miles away")
    expect(reasonWords("under", { ...a, atLeast: 500 })).toBe("gives under $500")
  })
})

describe("noMatchLine", () => {
  it("reads for each rule", () => {
    expect(noMatchLine({ place: "Winter Park", within: 25, atLeast: 1000 })).toBe(
      "No one within 25 miles of Winter Park gave $1,000 this year or last."
    )
    expect(noMatchLine({ place: "Winter Park", within: 25, atLeast: "recent" })).toBe(
      "No one within 25 miles of Winter Park gave this year or last."
    )
    expect(noMatchLine({ place: "Winter Park", within: 25, atLeast: "anyone" })).toBe(
      "No one on the map is within 25 miles of Winter Park."
    )
  })
})

describe("notOnMapLine", () => {
  it("is null when everyone is placed", () => {
    expect(notOnMapLine({ noAddress: 0, unplaced: 0 }, false)).toBeNull()
  })
  it("speaks of exactly one person", () => {
    expect(notOnMapLine({ noAddress: 1, unplaced: 0 }, false)).toBe("1 person is not on the map: they have no address.")
    expect(notOnMapLine({ noAddress: 0, unplaced: 1 }, false)).toBe(
      "1 person is not on the map: we could not place their address."
    )
    expect(notOnMapLine({ noAddress: 0, unplaced: 1 }, true)).toBe(
      "1 person is not on the map: we are still placing their address."
    )
  })
  it("gives both parts", () => {
    expect(notOnMapLine({ noAddress: 180, unplaced: 32 }, false)).toBe(
      "212 people are not on the map: 180 have no address, 32 have an address we could not place."
    )
    expect(notOnMapLine({ noAddress: 180, unplaced: 32 }, true)).toBe(
      "212 people are not on the map: 180 have no address, 32 have an address we are still placing."
    )
  })
  it("leaves out a part with no one and agrees has/have", () => {
    expect(notOnMapLine({ noAddress: 2, unplaced: 0 }, false)).toBe("2 people are not on the map: 2 have no address.")
    expect(notOnMapLine({ noAddress: 0, unplaced: 3 }, false)).toBe(
      "3 people are not on the map: 3 have an address we could not place."
    )
    expect(notOnMapLine({ noAddress: 1, unplaced: 31 }, false)).toBe(
      "32 people are not on the map: 1 has no address, 31 have an address we could not place."
    )
    expect(notOnMapLine({ noAddress: 30, unplaced: 1 }, false)).toBe(
      "31 people are not on the map: 30 have no address, 1 has an address we could not place."
    )
  })
  it("uses thousands separators", () => {
    expect(notOnMapLine({ noAddress: 1200, unplaced: 34 }, false)).toBe(
      "1,234 people are not on the map: 1,200 have no address, 34 have an address we could not place."
    )
  })
})

describe("retryResultLine", () => {
  it("says what happened", () => {
    expect(retryResultLine(12)).toBe("Placed 12 more.")
    expect(retryResultLine(1)).toBe("Placed 1 more.")
    expect(retryResultLine(0)).toBe("None of them could be placed.")
  })
})

describe("townLabel", () => {
  it("joins city and state", () => {
    expect(townLabel({ city: "Winter Park", state: "FL" })).toBe("Winter Park, FL")
    expect(townLabel({ city: "Sanford", state: null })).toBe("Sanford")
    expect(townLabel({ city: " ", state: null })).toBeNull()
  })
})

describe("pinLabel", () => {
  it("reads a stop", () => {
    expect(
      pinLabel({ name: "Vanessa Hart", town: "Winter Park, FL", order: 1, tripPlanned: true, ready: true })
    ).toBe("Stop 1: Vanessa Hart, Winter Park, FL, ready to ask")
    expect(pinLabel({ name: "Vanessa Hart", town: "Winter Park, FL", order: 2, tripPlanned: true, ready: false })).toBe(
      "Stop 2: Vanessa Hart, Winter Park, FL"
    )
  })
  it("reads someone not on the trip", () => {
    expect(pinLabel({ name: "Daniel Okoye", town: "Sanford, FL", order: null, tripPlanned: true, ready: false })).toBe(
      "Not on this trip: Daniel Okoye, Sanford, FL"
    )
  })
  it("reads a pin when no trip is planned", () => {
    expect(pinLabel({ name: "Daniel Okoye", town: "Sanford, FL", order: null, tripPlanned: false, ready: false })).toBe(
      "Daniel Okoye, Sanford, FL"
    )
    expect(pinLabel({ name: "Daniel Okoye", town: "Sanford, FL", order: null, tripPlanned: false, ready: true })).toBe(
      "Daniel Okoye, Sanford, FL, ready to ask"
    )
    expect(pinLabel({ name: "Daniel Okoye", town: null, order: null, tripPlanned: false, ready: false })).toBe(
      "Daniel Okoye"
    )
  })
})
