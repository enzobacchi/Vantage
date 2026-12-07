import { describe, expect, it } from "vitest"

import { buildNameIndex, nameWordsOf, spotNames } from "./names"
import type { IndexPerson } from "./types"

function people(...names: string[]): IndexPerson[] {
  return names.map((displayName, i) => ({ id: `p${i + 1}`, displayName }))
}

function spot(text: string, ...names: string[]) {
  const index = buildNameIndex(people(...names))
  return spotNames(text, index).map((h) => ({ typed: h.typed, ids: h.personIds }))
}

describe("spotNames: people", () => {
  it("finds full, first and last names in any case", () => {
    expect(spot("coffee with vanessa hart", "Vanessa Hart")).toEqual([{ typed: "vanessa hart", ids: ["p1"] }])
    expect(spot("Coffee with Vanessa", "Vanessa Hart")).toEqual([{ typed: "Vanessa", ids: ["p1"] }])
    expect(spot("Met with Hart today", "Vanessa Hart")[0].ids).toEqual(["p1"])
  })

  it("leaves the possessive out of the hit", () => {
    const text = "Vanessa's dog is sick"
    const index = buildNameIndex(people("Vanessa Hart"))
    const [hit] = spotNames(text, index)
    expect(text.slice(hit.start, hit.end)).toBe("Vanessa")
    expect(hit.typed).toBe("Vanessa")
  })

  it("returns every person a shared name could be", () => {
    expect(spot("Lunch with Ruth", "Ruth Miller", "Ruth Adams")[0].ids).toEqual(["p1", "p2"])
    expect(spot("Lunch with Ruth Adams", "Ruth Miller", "Ruth Adams")[0].ids).toEqual(["p2"])
  })

  it("prefers the longest phrase and never overlaps", () => {
    const hits = spot("Saw Mary Ann Jones and Mary Jones", "Mary Ann Jones", "Mary Jones")
    expect(hits.map((h) => h.typed)).toEqual(["Mary Ann Jones", "Mary Jones"])
    expect(hits[0].ids).toEqual(["p1"])
    expect(hits[1].ids).toEqual(["p1", "p2"])
  })

  it("matches accents typed plain and apostrophes", () => {
    expect(spot("Called Jose Nunez", "José Núñez")[0].ids).toEqual(["p1"])
    expect(spot("Called José", "José Núñez")[0].typed).toBe("José")
    expect(spot("Lunch with O'Neil", "Pat O'Neil")[0].ids).toEqual(["p1"])
    expect(spot("Lunch with Oneil", "Pat O'Neil")[0].ids).toEqual(["p1"])
    expect(spot("Visited maryann", "Mary-Ann Lee")[0].ids).toEqual(["p1"])
    expect(spot("Visited Mary Ann Lee", "Mary-Ann Lee")[0].ids).toEqual(["p1"])
  })

  it("strips titles and suffixes from the record, not from the note", () => {
    expect(spot("Lunch with Dan", "Pastor Dan Lee Jr.")[0].ids).toEqual(["p1"])
    expect(spot("Lunch with Dan Lee", "Dan Lee, Jr")[0].typed).toBe("Dan Lee")
  })

  it("reads Last, First", () => {
    expect(spot("Coffee with Vanessa Hart", "Hart, Vanessa")[0].ids).toEqual(["p1"])
    expect(spot("Coffee with Vanessa", "Hart, Vanessa")[0].ids).toEqual(["p1"])
  })

  it("ignores middle initials for first plus last", () => {
    expect(spot("Met John Public", "John Q. Public")[0].typed).toBe("John Public")
  })

  it("never indexes one-letter or short words alone", () => {
    expect(spot("go to it", "Al Go", "Bo It")).toEqual([])
  })
})

describe("spotNames: couples, families, organisations", () => {
  it("indexes both halves of a couple and the joint phrase", () => {
    expect(spot("Dinner with Bob and Sue Smith", "Bob and Sue Smith")).toEqual([{ typed: "Bob and Sue Smith", ids: ["p1"] }])
    expect(spot("Dinner with Bob & Sue Smith", "Bob and Sue Smith")[0].typed).toBe("Bob & Sue Smith")
    expect(spot("Dinner with Sue", "Bob and Sue Smith")[0].ids).toEqual(["p1"])
    expect(spot("Dinner with Bob Smith", "Bob & Sue Smith")[0].typed).toBe("Bob Smith")
  })

  it("reads two full names joined by and", () => {
    const hits = spot("Saw Jones and Smith", "Bob Smith and Sue Jones")
    expect(hits.map((h) => h.typed)).toEqual(["Jones", "Smith"])
    expect(spot("Saw Sue Jones", "Bob Smith and Sue Jones")[0].ids).toEqual(["p1"])
  })

  it("indexes families and their plural", () => {
    expect(spot("Visit with the Smith Family", "The Smith Family")[0].typed).toBe("the Smith Family")
    expect(spot("Visit with Smith Family", "The Smith Family")[0].typed).toBe("Smith Family")
    expect(spot("Visit with the Smiths", "The Smith Family")).toEqual([{ typed: "Smiths", ids: ["p1"] }])
    expect(spot("Visit with Smith", "Smith Household")[0].ids).toEqual(["p1"])
  })

  it("matches an organisation by its whole name, or without its trailing organisation word", () => {
    const names = ["Grace Community Church"]
    expect(spot("Pitched Grace Community Church today", ...names)[0].typed).toBe("Grace Community Church")
    expect(spot("Pitched the grace community church", ...names)[0].typed).toBe("grace community church")
    expect(spot("Community and Church were there", ...names)).toEqual([])
    const hillcrest = ["The Hillcrest Foundation"]
    expect(spot("Hillcrest called", ...hillcrest)[0].typed).toBe("Hillcrest")
    expect(spot("Hillcrest Foundation called", ...hillcrest)[0].typed).toBe("Hillcrest Foundation")
  })
})

describe("spotNames: every name field", () => {
  it("finds a person by first name, last name or household greeting as well as the display name", () => {
    const index = buildNameIndex([
      { id: "a", displayName: "Smith, Timothy", otherNames: ["Tim", "Smith-Okoro", "Tim Smith-Okoro", "Timothy and Erin"] },
    ])
    const ids = (text: string) => [...new Set(spotNames(text, index).flatMap((h) => h.personIds))]
    expect(ids("Lunch with Tim")).toEqual(["a"])
    expect(ids("Saw the Smith-Okoros")).toEqual(["a"])
    expect(ids("Called Erin about the gala")).toEqual(["a"])
    expect(ids("Coffee with Timothy Smith")).toEqual(["a"])
  })
})

describe("spotNames: ordinary-word names", () => {
  it("is a sure name only when capitalised mid-sentence", () => {
    const index = buildNameIndex(people("Will Turner"))
    const hits = (text: string) => spotNames(text, index).map((h) => ({ typed: h.typed, maybeWord: h.maybeWord }))
    expect(hits("Coffee with Will")).toEqual([{ typed: "Will", maybeWord: false }])
    // Capitalised at a sentence start: hidden, marked as maybe an ordinary word.
    expect(hits("Will call Dan tomorrow")).toEqual([{ typed: "Will", maybeWord: true }])
    expect(hits("Great visit. Will came by")).toEqual([{ typed: "Will", maybeWord: true }])
    expect(hits("Great visit.\nWill came by")).toEqual([{ typed: "Will", maybeWord: true }])
    expect(hits("\"Will\" is next")).toEqual([{ typed: "Will", maybeWord: true }])
    // Lower case after a person word or a title, or before 's: hidden, maybe a word.
    expect(hits("coffee with will")).toEqual([{ typed: "will", maybeWord: true }])
    expect(hits("lunch with mr. will")).toEqual([{ typed: "will", maybeWord: true }])
    expect(hits("will's wife called")).toEqual([{ typed: "will", maybeWord: true }])
    // Lower case anywhere else is the ordinary word and is left alone.
    expect(hits("will call dan tomorrow")).toEqual([])
  })

  it("hides a month that is also a name as maybe a word when it reads as a date", () => {
    const index = buildNameIndex(people("May Okafor"))
    const hits = (text: string) => spotNames(text, index).map((h) => ({ typed: h.typed, maybeWord: h.maybeWord }))
    expect(hits("Follow up in May")).toEqual([{ typed: "May", maybeWord: true }])
    expect(hits("Lunch on May 3")).toEqual([{ typed: "May", maybeWord: true }])
    expect(hits("follow up in may")).toEqual([])
    expect(hits("Coffee with May")).toEqual([{ typed: "May", maybeWord: false }])
    expect(hits("they will visit, with luck")).toEqual([])
  })

  it("still matches the whole phrase at a sentence start", () => {
    expect(spot("Will Turner called", "Will Turner")[0].typed).toBe("Will Turner")
    expect(spot("will turner called", "Will Turner")[0].typed).toBe("will turner")
  })

  it("does not treat a title's full stop as a sentence end", () => {
    expect(spot("Lunch with Mr. Will", "Will Turner")[0].typed).toBe("Will")
  })

  it("matches ordinary-word last names written with a capital", () => {
    expect(spot("Called Mrs. Hope today", "Joan Hope")[0].ids).toEqual(["p1"])
    expect(spot("we hope it goes well", "Joan Hope")).toEqual([])
    expect(spot("we met with hope", "Joan Hope")[0].ids).toEqual(["p1"])
  })
})

describe("spotNames: performance", () => {
  it("indexes 5,000 people and spots a 2,000 character note in under 50ms", () => {
    const first = ["Anna", "Brian", "Carla", "Dmitri", "Elena", "Farid", "Gwen", "Hiro", "Ines", "Jamal"]
    const list: IndexPerson[] = []
    for (let i = 0; i < 5000; i++) {
      list.push({ id: `id${i}`, displayName: `${first[i % 10]} Surname${i}` })
    }
    const index = buildNameIndex(list)
    const sentence = "Had coffee with Anna Surname10 and then called Brian about the dinner plans for next week. "
    const text = sentence.repeat(Math.floor(2000 / sentence.length))
    spotNames(text, index) // warm up
    const t0 = performance.now()
    const hits = spotNames(text, index)
    const ms = performance.now() - t0
    expect(hits.length).toBeGreaterThan(10)
    expect(ms).toBeLessThan(50)
  })
})

describe("nameWordsOf", () => {
  it("lists the words of a person's name", () => {
    expect(nameWordsOf("Pastor Dan Lee Jr.").sort()).toEqual(["dan", "daniel", "lee"])
    expect(nameWordsOf("Hart, Vanessa").sort()).toEqual(["hart", "vanessa"])
    expect(nameWordsOf("Bob and Sue Smith").sort()).toEqual(["bob", "robert", "smith", "sue", "susan", "suzanne"])
    expect(nameWordsOf("Pat O'Neil").sort()).toEqual(["neil", "oneil", "pat", "patricia", "patrick"])
  })
})

describe("organisation and title words in names", () => {
  const index = buildNameIndex([
    { id: "org1", displayName: "First Baptist Church" },
    { id: "p1", displayName: "Sarah Church" },
    { id: "p2", displayName: "Tom Bishop" },
  ])
  it("spots an organisation by the words before its first organisation word", () => {
    const idx = buildNameIndex([{ id: "org2", displayName: "First Baptist Church of Franklin" }])
    expect(spotNames("Lunch with the board from First Baptist yesterday", idx).map((h) => h.typed)).toEqual(["First Baptist"])
  })
  it("spots an organisation without its trailing organisation word", () => {
    expect(spotNames("Lunch with First Baptist about the roof", index).map((h) => h.personIds)).toEqual([["org1"]])
  })
  it("reads a person whose surname is an organisation word as an organisation, found by the first name", () => {
    expect(spotNames("Called Sarah today", index).map((h) => h.personIds)).toEqual([["p1"]])
    expect(spotNames("Went to church on Sunday", index)).toEqual([])
  })
  it("spots a surname that is a title when capitalised mid-sentence", () => {
    expect(spotNames("Coffee with Tom and later Bishop again", index).flatMap((h) => h.personIds)).toEqual(["p2", "p2"])
  })
})

describe("nicknames", () => {
  const index = buildNameIndex([
    { id: "dan", displayName: "Pastor Daniel Kowalski" },
    { id: "bob", displayName: "Bob Okafor" },
  ])
  it("finds a formal first name by its nickname, alone or with the last name", () => {
    expect(spotNames("Lunch with Pastor Dan yesterday", index).map((h) => h.personIds)).toEqual([["dan"]])
    expect(spotNames("Saw Danny Kowalski", index).map((h) => h.typed)).toEqual(["Danny Kowalski"])
  })
  it("finds a nickname stored as the first name by its formal form", () => {
    expect(spotNames("Robert called", index).map((h) => h.personIds)).toEqual([["bob"]])
  })
})

