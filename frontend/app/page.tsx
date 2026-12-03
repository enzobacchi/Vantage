import { redirect } from "next/navigation"

// In production the bare `/` goes to the marketing site; users reach the app
// via /login or /dashboard. Locally and on Vercel previews there is no
// marketing site to send them to, so stay on this host and open the app.
export default function RootPage() {
  if (process.env.VERCEL_ENV !== "production") {
    redirect("/dashboard")
  }
  redirect("https://vantagedonorai.com/")
}
