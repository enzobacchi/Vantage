/**
 * Scout's summary line on the Trends tab (giving.md "Scout's words"). No AI
 * model: up to three sentences filled in from database numbers. Pure.
 */

import { aboutMoney, numberWord, wholeMoney } from "./format"
import { monthNameAt, monthRows, type MonthRow } from "./trends"
import type { TrendsPacing, TrendsPeriod } from "./types"

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/** The first sentence, and whether anything may follow it. */
function firstSentence(tp: TrendsPacing, period: TrendsPeriod): { text: string; more: boolean } {
  const { value, previous } = tp.pacing.metrics.raised
  const { thisYear, lastYear } = period.labels
  const current = period.current

  if (value <= 0 && previous <= 0) {
    return { text: current ? "No gifts have arrived yet this year." : `No gifts arrived in ${thisYear}.`, more: false }
  }
  if (previous <= 0) {
    return {
      text: current
        ? `${wholeMoney(value)} has arrived so far this year. There is nothing at this date last year to compare it with.`
        : `${thisYear} brought in ${wholeMoney(value)}. There is nothing in ${lastYear} to compare it with.`,
      more: false,
    }
  }

  const diff = Math.round(value - previous)
  const against = current ? "this date last year" : lastYear
  if (diff === 0) {
    return {
      text: current
        ? `You are level with ${against}, at ${wholeMoney(value)}.`
        : `${thisYear} finished level with ${lastYear}, at ${wholeMoney(value)}.`,
      more: true,
    }
  }
  const ahead = diff > 0
  const pct = Math.round((Math.abs(value - previous) / previous) * 100)
  const tail = pct > 0 ? `, ${ahead ? "up" : "down"} ${pct}%` : ""
  const amount = wholeMoney(Math.abs(diff))
  const direction = ahead ? "ahead of" : "behind"
  return {
    text: current
      ? `You are ${amount} ${direction} ${against}${tail}.`
      : `${thisYear} finished ${amount} ${direction} ${lastYear}${tail}.`,
    more: true,
  }
}

function secondSentence(finished: MonthRow[], beat: number, period: TrendsPeriod): string {
  const total = numberWord(finished.length)
  const against = period.current ? "last year" : period.labels.lastYear
  const months = period.current ? "finished months" : "months"
  if (beat === finished.length) return `All ${total} ${months} beat ${against}.`
  if (beat === 0) return `None of the ${total} ${months} beat ${against}.`
  return `${capitalise(numberWord(beat))} of the ${total} ${months} beat ${against}.`
}

function thirdSentence(finished: MonthRow[], beat: number, period: TrendsPeriod, startMonth: number): string | null {
  if (beat === 0 || beat === finished.length) return null
  const under = finished.filter((r) => (r.gap ?? 0) < 0)
  if (under.length === 0) return null
  const didNotBeat = finished.length - beat
  // The earliest month wins a tie for the largest shortfall.
  const worst = under.reduce((a, b) => ((b.gap ?? 0) < (a.gap ?? 0) ? b : a))
  const month = monthNameAt(worst.index, startMonth)
  const by = aboutMoney(-(worst.gap ?? 0))
  if (didNotBeat === 1) return `${month} ${period.current ? "is" : "was"} the one that came in under, by ${by}.`
  return `${month} was furthest under, by ${by}.`
}

export function trendsSummary(tp: TrendsPacing, period: TrendsPeriod, startMonth: number): string {
  const first = firstSentence(tp, period)
  if (!first.more) return first.text
  const sentences = [first.text]

  const finished = monthRows(tp.pacing, period).filter((r) => r.gap !== null)
  const lastYearHadGifts = finished.reduce((sum, r) => sum + r.lastYear, 0) > 0
  if (finished.length >= 2 && lastYearHadGifts) {
    const beat = finished.filter((r) => (r.gap ?? 0) > 0).length
    sentences.push(secondSentence(finished, beat, period))
    const third = thirdSentence(finished, beat, period, startMonth)
    if (third) sentences.push(third)
  }
  return sentences.join(" ")
}
