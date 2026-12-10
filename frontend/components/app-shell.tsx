"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Bell, CircleUser, LogOut, MessageCircle } from "lucide-react"
import { toast } from "sonner"

import { FeedbackDialog } from "@/components/feedback-dialog"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useAuthUser, type AuthUserDisplay } from "@/hooks/use-auth-user"
import {
  getInitials,
  LOGIN_PATH,
  NOTIFICATION_SETTINGS_PATH,
  PROFILE_SETTINGS_PATH,
  type ShellUi,
} from "@/lib/app-shell"
import { createBrowserSupabaseClient } from "@/lib/supabase/client"

/**
 * What every menu around the app needs, held once: who is signed in, their
 * organisation, and the account actions (My Profile, Notifications,
 * Help & Feedback, Log out) with the two windows they open.
 *
 * `AppShellProvider` is mounted once in `DashboardShell`. A menu (the sidebar,
 * the header, any future one) reads `useAppShell()` and renders
 * `AccountMenuContent` inside its own dropdown trigger; it never looks up the
 * user or organisation itself and never mounts its own profile or feedback window.
 */

export type ShellOrganization = { name: string | null; logo_url: string | null }

type AppShellContextValue = {
  /** Which look the app wears (`experience_v2` switch), decided on the server. */
  ui: ShellUi
  /** The signed-in user; a placeholder named "User" until the lookup returns. */
  user: AuthUserDisplay
  userLoading: boolean
  initials: string
  /** From the layout; null only where a frame is mounted without it. */
  org: ShellOrganization | null
  /** Capture may offer the microphone: decided on the server (`captureVoiceOn`), passed by the layout. */
  captureVoice: boolean
  /** The signed-in person's role here, from the layout's session lookup; null where no layout passed it. */
  role: string | null
  openProfile: () => void
  openFeedback: () => void
  openNotifications: () => void
  logOut: () => Promise<void>
}

const PLACEHOLDER_USER: AuthUserDisplay = { name: "User", email: "", avatar: "" }

const AppShellContext = React.createContext<AppShellContextValue | undefined>(undefined)

export function useAppShell(): AppShellContextValue {
  const context = React.useContext(AppShellContext)
  if (context === undefined) {
    throw new Error("useAppShell must be used within an AppShellProvider")
  }
  return context
}

export function AppShellProvider({
  children,
  ui = "v1",
  org = null,
  captureVoice = false,
  role = null,
}: {
  children: React.ReactNode
  ui?: ShellUi
  /** The organisation's name and logo, read by the layout in its one session lookup. */
  org?: ShellOrganization | null
  captureVoice?: boolean
  role?: string | null
}) {
  const router = useRouter()
  const { user: authUser, loading: userLoading } = useAuthUser()
  const user = authUser ?? PLACEHOLDER_USER
  const [profileOpen, setProfileOpen] = React.useState(false)
  const [feedbackOpen, setFeedbackOpen] = React.useState(false)

  // v2: one place to change your name, Settings → Profile. v1 keeps its window.
  const openProfile = React.useCallback(() => {
    if (ui === "v2") router.push(PROFILE_SETTINGS_PATH)
    else setProfileOpen(true)
  }, [ui, router])
  const openFeedback = React.useCallback(() => setFeedbackOpen(true), [])
  const openNotifications = React.useCallback(() => router.push(NOTIFICATION_SETTINGS_PATH), [router])
  const logOut = React.useCallback(async () => {
    const supabase = createBrowserSupabaseClient()
    await supabase.auth.signOut()
    router.push(LOGIN_PATH)
    router.refresh()
  }, [router])

  const value = React.useMemo<AppShellContextValue>(
    () => ({
      ui,
      user,
      userLoading,
      initials: getInitials(user.name, user.email),
      org,
      captureVoice,
      role,
      openProfile,
      openFeedback,
      openNotifications,
      logOut,
    }),
    [ui, user, userLoading, org, captureVoice, role, openProfile, openFeedback, openNotifications, logOut]
  )

  return (
    <AppShellContext.Provider value={value}>
      {children}
      {ui !== "v2" && <ProfileDialog open={profileOpen} onOpenChange={setProfileOpen} user={user} role={role} />}
      <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
    </AppShellContext.Provider>
  )
}

/**
 * The body of the account menu. Wrap it in a `DropdownMenu` with the caller's
 * own trigger; placement and width come from the caller's props. The header
 * shows an icon beside each item (`icons`), the sidebar does not.
 */
export function AccountMenuContent({
  icons = false,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuContent> & { icons?: boolean }) {
  const { user, initials, openProfile, openNotifications, openFeedback, logOut } = useAppShell()
  return (
    <DropdownMenuContent {...props}>
      <DropdownMenuLabel className="p-0 font-normal">
        <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
          <Avatar className="h-8 w-8 rounded-lg">
            <AvatarImage src={user.avatar || "/placeholder.svg"} alt={user.name} />
            <AvatarFallback className="rounded-lg">{initials}</AvatarFallback>
          </Avatar>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-medium">{user.name}</span>
            <span className="truncate text-xs text-muted-foreground">{user.email}</span>
          </div>
        </div>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem onClick={openProfile}>
          {icons && <CircleUser />}
          My Profile
        </DropdownMenuItem>
        <DropdownMenuItem onClick={openNotifications}>
          {icons && <Bell />}
          Notifications
        </DropdownMenuItem>
        <DropdownMenuItem onClick={openFeedback}>
          {icons && <MessageCircle />}
          Help & Feedback
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={logOut}>
        {icons && <LogOut />}
        Log out
      </DropdownMenuItem>
      {children}
    </DropdownMenuContent>
  )
}

/** "Owner", "Admin" or "Member", as stored; the window used to say "Admin" to everyone. */
function roleName(role: string | null): string {
  if (!role) return ""
  return role.charAt(0).toUpperCase() + role.slice(1)
}

function ProfileDialog({
  open,
  onOpenChange,
  user,
  role,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  user: AuthUserDisplay
  role: string | null
}) {
  const [name, setName] = React.useState(user.name)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    setName(user.name)
  }, [user.name])

  const handleSave = async () => {
    const trimmedName = name.trim()
    if (!trimmedName) {
      toast.error("Name required", {
        description: "Please enter your full name.",
      })
      return
    }
    setSaving(true)
    try {
      const supabase = createBrowserSupabaseClient()
      const { error } = await supabase.auth.updateUser({
        data: { full_name: trimmedName },
      })
      if (error) {
        toast.error("Could not save profile", {
          description: error.message,
        })
        return
      }
      toast.success("Profile updated")
      onOpenChange(false)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Profile Settings</DialogTitle>
          <DialogDescription>Manage your account information</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-4">
          <div className="grid gap-2">
            <Label htmlFor="profile-name">Full Name</Label>
            <Input id="profile-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="profile-email">Email</Label>
            <Input id="profile-email" type="email" value={user.email} disabled className="bg-muted" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="profile-role">Role</Label>
            <Input id="profile-role" value={roleName(role)} disabled className="bg-muted" />
            <p className="text-xs text-muted-foreground">
              Role cannot be changed. Contact your administrator.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="bg-transparent"
            disabled={saving}
          >
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? "Saving…" : "Save Changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
