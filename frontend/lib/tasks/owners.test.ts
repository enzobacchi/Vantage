import { describe, expect, it } from "vitest"

import {
  NO_OWNER,
  choiceFromOwner,
  defaultOwnerChoice,
  isForViewer,
  isMine,
  ownerFromChoice,
  ownerOptions,
  ownerWording,
  shouldNotifyOwner,
} from "./owners"

const ME = "me-id"
const SEHO = "seho-id"
const SAM = "sam-id"

describe("isMine", () => {
  it("is mine when assigned to me", () => {
    expect(isMine({ ownerId: ME, addedBy: SAM }, ME)).toBe(true)
  })
  it("is mine when assigned to me and I also added it", () => {
    expect(isMine({ ownerId: ME, addedBy: ME }, ME)).toBe(true)
  })
  it("is mine when I added it and it has no owner", () => {
    expect(isMine({ ownerId: null, addedBy: ME }, ME)).toBe(true)
  })
  it("is not mine when someone else owns it, even if I added it", () => {
    expect(isMine({ ownerId: SEHO, addedBy: ME }, ME)).toBe(false)
  })
  it("is not mine when nobody owns it and someone else added it", () => {
    expect(isMine({ ownerId: null, addedBy: SAM }, ME)).toBe(false)
    expect(isMine({ ownerId: null, addedBy: null }, ME)).toBe(false)
  })
})

describe("isForViewer", () => {
  it("shows a follow-up that is theirs or nobody's", () => {
    expect(isForViewer(ME, ME)).toBe(true)
    expect(isForViewer(null, ME)).toBe(true)
  })
  it("hides one that is someone else's", () => {
    expect(isForViewer(SEHO, ME)).toBe(false)
  })
})

describe("ownerWording", () => {
  const people = { [SEHO]: "Seho", [SAM]: "Sam", [ME]: "Me Myself" }
  it("says For you when the viewer owns it", () => {
    expect(ownerWording({ ownerId: ME, addedBy: SAM }, { userId: ME, people })).toBe("For you")
  })
  it("names a known owner", () => {
    expect(ownerWording({ ownerId: SEHO, addedBy: ME }, { userId: ME, people })).toBe("For Seho")
  })
  it("says nothing for an owner whose name is unknown", () => {
    expect(ownerWording({ ownerId: "ghost", addedBy: SAM }, { userId: ME, people })).toBeNull()
  })
  it("names the adder when there is no owner", () => {
    expect(ownerWording({ ownerId: null, addedBy: SAM }, { userId: ME, people })).toBe("Added by Sam")
  })
  it("says nothing when there is no owner and the adder is unknown or absent", () => {
    expect(ownerWording({ ownerId: null, addedBy: "ghost" }, { userId: ME, people })).toBeNull()
    expect(ownerWording({ ownerId: null, addedBy: null }, { userId: ME, people })).toBeNull()
  })
})

describe("ownerOptions", () => {
  it("lists Me, the others by name, then No one yet", () => {
    const team = [
      { userId: SEHO, name: "Seho" },
      { userId: ME, name: "Enzo" },
      { userId: SAM, name: "Adam" },
    ]
    expect(ownerOptions(team, ME)).toEqual([
      { value: ME, label: "Me" },
      { value: SAM, label: "Adam" },
      { value: SEHO, label: "Seho" },
      { value: NO_OWNER, label: "No one yet" },
    ])
  })
  it("lists the viewer once even if absent from the team", () => {
    expect(ownerOptions([], ME)).toEqual([
      { value: ME, label: "Me" },
      { value: NO_OWNER, label: "No one yet" },
    ])
  })
  it("drops duplicates", () => {
    const team = [
      { userId: SEHO, name: "Seho" },
      { userId: SEHO, name: "Seho" },
    ]
    expect(ownerOptions(team, ME).filter((o) => o.value === SEHO)).toHaveLength(1)
  })
})

describe("choices", () => {
  it("starts on the viewer", () => {
    expect(defaultOwnerChoice(ME)).toBe(ME)
  })
  it("maps owners to choices and back", () => {
    expect(choiceFromOwner(null)).toBe(NO_OWNER)
    expect(choiceFromOwner(SEHO)).toBe(SEHO)
    expect(ownerFromChoice(NO_OWNER)).toBeNull()
    expect(ownerFromChoice(SEHO)).toBe(SEHO)
  })
})

describe("shouldNotifyOwner", () => {
  it("emails a newly assigned teammate", () => {
    expect(shouldNotifyOwner({ actorId: ME, before: null, after: SEHO })).toBe(true)
  })
  it("emails when reassigned to a different teammate", () => {
    expect(shouldNotifyOwner({ actorId: ME, before: SAM, after: SEHO })).toBe(true)
  })
  it("does not email when the owner did not change", () => {
    expect(shouldNotifyOwner({ actorId: ME, before: SEHO, after: SEHO })).toBe(false)
  })
  it("does not email when assigning to yourself", () => {
    expect(shouldNotifyOwner({ actorId: ME, before: null, after: ME })).toBe(false)
  })
  it("does not email when the owner is cleared", () => {
    expect(shouldNotifyOwner({ actorId: ME, before: SEHO, after: null })).toBe(false)
  })
})
