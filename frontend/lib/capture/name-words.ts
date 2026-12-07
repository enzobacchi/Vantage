/**
 * Word lists and folding shared by the name index and the redactor.
 * `fold`, `foldWithMap`, `SHORT_WORDS` and `ORGANISATION_WORDS` are copied from
 * lib/reports-v2/ask.ts (private there, and that file does not change).
 */

/** Letters that decomposing does not reduce to a plain letter, as people type them without the mark. */
const PLAIN_LETTERS: Record<string, string> = {
  "ø": "o",
  "ł": "l",
  "ı": "i",
  "ß": "ss",
  "æ": "ae",
  "œ": "oe",
  "đ": "d",
  "ð": "d",
  "þ": "th",
  "ς": "σ",
}

/**
 * Lower case for comparing names: compatibility forms unfolded (full-width
 * letters, ligatures), accents and invisible characters (zero-width spaces,
 * soft hyphens) removed, and a few letters written as people type them.
 */
export function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\p{M}\p{Cf}]/gu, "")
    .toLowerCase()
    .replace(/[øłıßæœđðþς]/g, (ch) => PLAIN_LETTERS[ch] ?? ch)
}

/** The folded text, and for each folded character the span of the original character it came from. */
export function foldWithMap(text: string): { folded: string; starts: number[]; ends: number[] } {
  let folded = ""
  const starts: number[] = []
  const ends: number[] = []
  let i = 0
  for (const ch of text) {
    const f = fold(ch)
    for (let k = 0; k < f.length; k++) {
      starts.push(i)
      ends.push(i + ch.length)
    }
    folded += f
    i += ch.length
  }
  return { folded, starts, ends }
}

/** Common two-letter English words. Never indexed as a name on their own. */
export const SHORT_WORDS: ReadonlySet<string> = new Set([
  "an", "am", "as", "at", "be", "by", "do", "go", "he", "hi", "if", "in", "is", "it",
  "me", "my", "no", "of", "oh", "ok", "on", "or", "so", "to", "up", "us", "we",
])

/** Words for kinds of organisation: a name containing one is an organisation, not a person. */
export const ORGANISATION_WORDS: ReadonlySet<string> = new Set([
  "church", "chapel", "parish", "ministry", "ministries", "mission", "fellowship", "congregation",
  "temple", "synagogue", "mosque", "foundation", "trust", "estate", "family", "fund", "charity",
  "charitable", "community", "center", "centre", "council", "society", "association", "alliance",
  "network", "club", "school", "academy", "college", "university", "hospital", "company", "co",
  "inc", "llc", "ltd", "corp", "corporation", "group", "partners", "services", "bank", "household",
])

/**
 * First or last names that are also ordinary English words. On their own they
 * are hidden only where they could be a name: capitalised anywhere, or lower
 * case after a person word or before "'s" ("Coffee with Will", "coffee with
 * will"; not "we will call Dan"). See `commonWordUse` in names.ts.
 */
export const COMMON_WORD_NAMES: ReadonlySet<string> = new Set([
  "will", "may", "june", "april", "august", "march", "grace", "hope", "faith", "joy", "mark", "bill",
  "rose", "iris", "ivy", "lily", "dawn", "summer", "autumn", "winter", "rich", "king", "young", "white",
  "black", "brown", "green", "gray", "grey", "hill", "wood", "woods", "rock", "stone", "field", "fields",
  "bush", "rice", "price", "long", "short", "little", "small", "hall", "park", "lane", "ward", "page",
  "cook", "baker", "miller", "mason", "carter", "hunter", "fisher", "archer", "porter", "parker",
  "walker", "bishop", "dean", "pope", "major", "sterling", "frank", "earnest", "sunny", "chase", "drew",
  "gene", "jack", "jean", "love", "lucky", "max", "nick", "pat", "penny", "ray", "reed", "rob", "rusty",
  "sandy", "sue", "ted", "art", "bob", "chip", "dale", "glen", "guy", "hank", "holly", "heather",
  "jasmine", "olive", "pearl", "ruby", "amber", "crystal", "destiny", "honor", "justice", "liberty",
  "mercy", "patience", "prudence", "star", "storm", "sky", "rain", "snow", "forest", "river", "brook",
  "best", "good", "day", "wise", "strong", "power", "house", "church", "bell", "bond", "banks", "cross",
  "fox", "wolf", "lamb", "bird", "swan", "crane", "hawk", "robin", "wren", "dove", "finch", "nash",
  "case", "cash", "chance", "christian", "dash", "early", "gay", "golden", "hardy", "hart", "hale",
  "lord", "moody", "noble", "oakes", "poor", "prince", "quick", "rowe", "sharp", "speed", "sweet",
  "tall", "ware", "way", "west", "north", "south", "east", "weeks", "wells", "booker", "judge",
  "marshall", "mayor", "sargent", "abbott", "deacon", "parson", "pastor", "chaplain", "guest",
  "friend", "more", "bass", "bishop", "block", "bloom", "blue", "bright", "carr", "cliff", "cole",
  "constant", "diamond", "elder", "fair", "fall", "fish", "flowers", "ford", "freeman", "gold", "grant",
  "hay", "hood", "jolly", "joiner", "knight", "lake", "lamb", "light", "mills", "mint", "monday",
  "moon", "morning", "mount", "peace", "peach", "pitt", "plant", "rich", "sage", "salt", "sands",
  "sheep", "silver", "sparks", "spring", "steel", "stout", "strange", "sun", "tank", "tower", "trout",
  "wade", "wild", "wilde", "will", "wing", "wolfe", "wright", "bay", "bing", "brave", "brick", "cherry",
  "clay", "cloud", "colt", "copper", "dew", "drake", "eagle", "ever", "face", "fern", "flint", "frost",
  "garden", "glass", "hazel", "heart", "hobbs", "jay", "kite", "lark", "leaf", "lyon", "marsh",
  "mist", "pine", "poppy", "reeves", "ridge", "sail", "sharpe", "shaw", "sheen", "slate", "star",
  "swift", "thorn", "wake", "wall", "wolf", "yard",
])

/** Titles written before a name. "Pastor Dan" is about "Dan". */
export const TITLES: ReadonlySet<string> = new Set([
  "mr", "mrs", "ms", "miss", "dr", "rev", "reverend", "pastor", "father", "fr", "sister", "brother",
  "deacon", "bishop", "elder",
])

/**
 * Common nicknames for formal first names (folded). A donor stored as "Daniel" is also found, and
 * hidden, as "Dan" or "Danny"; one stored as "Bob" also as "Robert". Both directions are indexed.
 */
const NICKNAME_GROUPS: readonly (readonly string[])[] = [
  ["daniel", "dan", "danny"],
  ["robert", "rob", "bob", "bobby", "robbie"],
  ["william", "will", "bill", "billy", "liam"],
  ["james", "jim", "jimmy", "jamie"],
  ["michael", "mike", "mikey", "mick"],
  ["richard", "rick", "dick", "rich", "richie"],
  ["thomas", "tom", "tommy"],
  ["joseph", "joe", "joey"],
  ["charles", "charlie", "chuck"],
  ["christopher", "chris"],
  ["matthew", "matt"],
  ["anthony", "tony"],
  ["andrew", "andy", "drew"],
  ["edward", "ed", "eddie", "ted", "ned"],
  ["benjamin", "ben", "benny"],
  ["samuel", "sam", "sammy"],
  ["nicholas", "nick", "nicky"],
  ["jonathan", "jon"],
  ["john", "jack", "johnny"],
  ["stephen", "steve"],
  ["steven", "steve"],
  ["timothy", "tim", "timmy"],
  ["gregory", "greg"],
  ["patrick", "pat", "paddy"],
  ["peter", "pete"],
  ["douglas", "doug"],
  ["kenneth", "ken", "kenny"],
  ["ronald", "ron", "ronnie"],
  ["donald", "don", "donnie"],
  ["gerald", "gerry", "jerry"],
  ["lawrence", "larry"],
  ["raymond", "ray"],
  ["frederick", "fred", "freddie"],
  ["alexander", "alex", "al"],
  ["harold", "harry", "hal"],
  ["henry", "hank", "harry"],
  ["walter", "walt", "wally"],
  ["philip", "phil"],
  ["phillip", "phil"],
  ["zachary", "zach", "zack"],
  ["joshua", "josh"],
  ["jeffrey", "jeff"],
  ["elizabeth", "liz", "lizzie", "beth", "betty", "eliza", "libby"],
  ["katherine", "kate", "kathy", "katie", "kat"],
  ["catherine", "cathy", "kate", "katie", "cat"],
  ["kathleen", "kathy", "kate"],
  ["margaret", "maggie", "meg", "peggy", "marge"],
  ["patricia", "pat", "patty", "trish", "tricia"],
  ["jennifer", "jen", "jenny"],
  ["jessica", "jess", "jessie"],
  ["rebecca", "becky", "becca"],
  ["susan", "sue", "susie"],
  ["suzanne", "sue", "suzy"],
  ["deborah", "deb", "debbie"],
  ["debra", "deb", "debbie"],
  ["barbara", "barb", "barbie"],
  ["christine", "chris", "chrissy", "tina"],
  ["christina", "chris", "tina"],
  ["victoria", "vicky", "tori"],
  ["abigail", "abby"],
  ["samantha", "sam", "sammy"],
  ["alexandra", "alex", "lexi"],
  ["stephanie", "steph"],
  ["kimberly", "kim"],
  ["pamela", "pam"],
  ["cynthia", "cindy"],
  ["dorothy", "dot", "dottie"],
  ["judith", "judy"],
  ["theresa", "terri", "tess"],
  ["teresa", "terri", "tess"],
  ["virginia", "ginny", "ginger"],
  ["josephine", "jo", "josie"],
  ["madeline", "maddie"],
  ["melissa", "mel", "missy"],
  ["valerie", "val"],
  ["nancy", "nan"],
  ["allison", "ally", "allie"],
  ["gabriel", "gabe"],
  ["gabriella", "gabby"],
]

/** Folded nickname or formal name → the other forms it may stand for. */
export const NICKNAMES: ReadonlyMap<string, readonly string[]> = (() => {
  const map = new Map<string, Set<string>>()
  for (const group of NICKNAME_GROUPS) {
    const [formal, ...nicks] = group
    const add = (from: string, to: string) => {
      if (from === to) return
      const set = map.get(from) ?? new Set<string>()
      set.add(to)
      map.set(from, set)
    }
    for (const nick of nicks) {
      add(formal, nick)
      add(nick, formal)
    }
  }
  return new Map([...map].map(([k, v]) => [k, [...v]]))
})()
