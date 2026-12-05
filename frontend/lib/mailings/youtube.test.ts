import { describe, expect, it } from "vitest"

import { youtubeId, youtubeThumbnail, youtubeWatchUrl } from "./youtube"

const ID = "dQw4w9WgXcQ"

describe("youtubeId", () => {
  it("reads every supported shape", () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?v=${ID}&t=42s`,
      `http://m.youtube.com/watch?feature=share&v=${ID}`,
      `https://youtu.be/${ID}`,
      `https://youtu.be/${ID}?si=abc`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
      `https://youtube-nocookie.com/embed/${ID}`,
      `https://www.youtube.com/live/${ID}?feature=share`,
      `  https://youtu.be/${ID}  `,
    ]) {
      expect(youtubeId(url), url).toBe(ID)
    }
  })
  it("refuses look-alike hosts and other places", () => {
    for (const url of [
      `https://youtube.com.evil.test/watch?v=${ID}`,
      `https://notyoutube.com/watch?v=${ID}`,
      `https://evil.test/https://youtube.com/watch?v=${ID}`,
      `https://youtube.com@evil.test/watch?v=${ID}`,
      `https://youtu.be.evil.test/${ID}`,
      `https://vimeo.com/${ID}`,
    ]) {
      expect(youtubeId(url), url).toBeNull()
    }
  })
  it("refuses a bad id, a bad scheme or a bad path", () => {
    expect(youtubeId("https://www.youtube.com/watch?v=short")).toBeNull()
    expect(youtubeId(`https://www.youtube.com/watch?v=${ID}x`)).toBeNull()
    expect(youtubeId('https://www.youtube.com/watch?v=abc"><script>1</s')).toBeNull()
    expect(youtubeId("https://www.youtube.com/watch")).toBeNull()
    expect(youtubeId(`https://www.youtube.com/playlist?v=${ID}`)).toBeNull()
    expect(youtubeId(`javascript:alert(1)//youtube.com/watch?v=${ID}`)).toBeNull()
    expect(youtubeId(`ftp://youtu.be/${ID}`)).toBeNull()
    expect(youtubeId(`youtu.be/${ID}`)).toBeNull()
    expect(youtubeId("")).toBeNull()
  })
})

describe("youtube addresses", () => {
  it("builds the thumbnail and the watch link", () => {
    expect(youtubeThumbnail(ID)).toBe(`https://i.ytimg.com/vi/${ID}/hqdefault.jpg`)
    expect(youtubeWatchUrl(ID)).toBe(`https://www.youtube.com/watch?v=${ID}`)
  })
})
