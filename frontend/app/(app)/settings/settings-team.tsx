"use client"

import * as React from "react"
import { UserPlus } from "lucide-react"
import { toast } from "sonner"

import {
  createInvitation,
  getCanManageTeam,
  getCurrentMemberInfo,
  getOrganizationMembers,
  getPendingInvitations,
  removeMember,
  revokeInvitation,
  sendInviteEmail,
  updateMemberRole,
  type Invitation,
  type OrgMember,
} from "@/app/actions/team"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
export function SettingsTeam() {
  const [members, setMembers] = React.useState<OrgMember[]>([])
  const [invitations, setInvitations] = React.useState<Invitation[]>([])
  const [canManage, setCanManage] = React.useState(false)
  const [currentUserId, setCurrentUserId] = React.useState<string | null>(null)
  const [currentRole, setCurrentRole] = React.useState<string>("")
  const [gmailByUser, setGmailByUser] = React.useState<
    Map<string, { email: string; needsReauth: boolean }>
  >(new Map())
  const [loading, setLoading] = React.useState(true)
  const [inviteOpen, setInviteOpen] = React.useState(false)
  const [inviteEmail, setInviteEmail] = React.useState("")
  const [inviterName, setInviterName] = React.useState("")
  const [inviteRole, setInviteRole] = React.useState<"admin" | "member">("member")
  const [generating, setGenerating] = React.useState(false)
  const [updatingRoleId, setUpdatingRoleId] = React.useState<string | null>(null)
  const [removeTarget, setRemoveTarget] = React.useState<OrgMember | null>(null)
  const [removing, setRemoving] = React.useState(false)

  const load = React.useCallback(async () => {
    try {
      setLoading(true)
      const [m, inv, can, me] = await Promise.all([
        getOrganizationMembers(),
        getPendingInvitations(),
        getCanManageTeam(),
        getCurrentMemberInfo(),
      ])
      setMembers(m)
      setInvitations(inv)
      setCanManage(can)
      setCurrentUserId(me?.userId ?? null)
      setCurrentRole(me?.role ?? "")

      if (can) {
        try {
          const res = await fetch("/api/gmail/team-status")
          if (res.ok) {
            const data = (await res.json()) as {
              members: { userId: string; gmailEmail: string | null; needsReauth: boolean }[]
            }
            const next = new Map<string, { email: string; needsReauth: boolean }>()
            for (const row of data.members ?? []) {
              if (row.gmailEmail) {
                next.set(row.userId, { email: row.gmailEmail, needsReauth: row.needsReauth })
              }
            }
            setGmailByUser(next)
          }
        } catch {
          // non-blocking
        }
      }
    } catch {
      toast.error("Failed to load team")
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    load()
  }, [load])

  const handleRoleChange = async (memberId: string, newRole: "owner" | "admin" | "member") => {
    setUpdatingRoleId(memberId)
    const result = await updateMemberRole(memberId, newRole)
    if (result.error) {
      toast.error(result.error)
    } else {
      toast.success("Role updated")
      await load()
    }
    setUpdatingRoleId(null)
  }

  const handleGenerateInvite = async () => {
    setGenerating(true)
    const result = await createInvitation(inviteEmail, inviteRole)
    if (result.error || !result.token) {
      toast.error(result.error ?? "Could not create invitation.")
      setGenerating(false)
      return
    }
    const emailResult = await sendInviteEmail(result.token, inviterName.trim() || undefined)
    setGenerating(false)
    if (emailResult.error) {
      toast.error(`Invite created, but email could not be sent: ${emailResult.error}`)
    } else {
      toast.success(`Invite sent to ${inviteEmail.trim()}`)
    }
    setInviteEmail("")
    setInviterName("")
    setInviteRole("member")
    setInviteOpen(false)
    await load()
  }

  const handleRevoke = async (id: string) => {
    const result = await revokeInvitation(id)
    if (result.error) toast.error(result.error)
    else {
      toast.success("Invitation revoked")
      await load()
    }
  }

  const handleRemove = async () => {
    if (!removeTarget) return
    setRemoving(true)
    let result: Awaited<ReturnType<typeof removeMember>>
    try {
      result = await removeMember(removeTarget.id)
    } catch {
      toast.error("Could not remove member. Please try again.")
      return
    } finally {
      setRemoving(false)
    }
    if (result.error) {
      toast.error(result.error)
      return
    }
    if (result.warning) toast.warning(result.warning)
    else toast.success(`${removeTarget.name} was removed from the team`)
    setRemoveTarget(null)
    await load()
  }

  const isOwner = currentRole === "owner"
  // Mirrors lib/team-members.ts; the server enforces it.
  const canRemove = (m: OrgMember) =>
    m.user_id !== currentUserId &&
    (isOwner || (currentRole === "admin" && m.role === "member"))
  const colCount = canManage ? 6 : 4

  return (
    <div className="space-y-6">
    <Card>
      <CardHeader>
        <CardTitle>Team</CardTitle>
        <CardDescription>
          Manage members and invite others to your organization.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogTrigger asChild>
          <Button size="default" className="h-9 rounded-md px-4 gap-2">
            <UserPlus className="size-4" strokeWidth={1.5} />
            Invite
          </Button>
        </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Invite to team</DialogTitle>
              <DialogDescription>
                We'll send an invite link to their email. They sign in or sign up, then join.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="inviter-name">Your name</Label>
                <Input
                  id="inviter-name"
                  type="text"
                  placeholder="Jane Smith"
                  value={inviterName}
                  onChange={(e) => setInviterName(e.target.value)}
                  className="h-9"
                />
                <p className="text-[0.8rem] text-muted-foreground">
                  Shown in the invite email so they know who it's from.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="invite-email">Email address</Label>
                <Input
                  id="invite-email"
                  type="email"
                  placeholder="colleague@example.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="h-9"
                />
              </div>
              <div className="space-y-2">
                <Label>Role</Label>
                <Select
                  value={inviteRole}
                  onValueChange={(v) => setInviteRole(v as "admin" | "member")}
                >
                  <SelectTrigger className="h-9 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="member">Member</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button
                type="button"
                onClick={handleGenerateInvite}
                disabled={!inviteEmail.trim() || generating}
                className="w-full"
              >
                {generating ? "Sending…" : "Send invite"}
              </Button>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      {!canManage && (
        <p className="text-[0.8rem] text-muted-foreground">
          Only owners and admins can invite new members.
        </p>
      )}

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead className="font-medium">Name</TableHead>
              <TableHead className="font-medium">Email</TableHead>
              <TableHead className="font-medium">Role</TableHead>
              {canManage && <TableHead className="font-medium">Gmail</TableHead>}
              <TableHead className="font-medium">Joined</TableHead>
              {canManage && (
                <TableHead className="w-0">
                  <span className="sr-only">Actions</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={colCount} className="text-muted-foreground text-sm py-8">
                  Loading…
                </TableCell>
              </TableRow>
            ) : members.length === 0 ? (
              <TableRow>
                <TableCell colSpan={colCount} className="text-muted-foreground text-sm py-8">
                  No members yet.
                </TableCell>
              </TableRow>
            ) : (
              members.map((m) => {
                const isSelf = m.user_id === currentUserId
                const canChangeRole = isOwner && !isSelf
                const gmail = gmailByUser.get(m.user_id)
                return (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">
                      {m.name}
                      {isSelf && <span className="ml-1.5 text-xs text-muted-foreground">(you)</span>}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{m.email}</TableCell>
                    <TableCell>
                      {canChangeRole ? (
                        <Select
                          value={m.role}
                          onValueChange={(v) => handleRoleChange(m.id, v as "owner" | "admin" | "member")}
                          disabled={updatingRoleId === m.id}
                        >
                          <SelectTrigger className="h-8 w-28 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="owner">Owner</SelectItem>
                            <SelectItem value="admin">Admin</SelectItem>
                            <SelectItem value="member">Member</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <span className="capitalize text-sm">{m.role}</span>
                      )}
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-sm">
                        {gmail ? (
                          gmail.needsReauth ? (
                            <span className="inline-flex items-center gap-1.5 text-warning-600 dark:text-warning-400">
                              <span className="size-2 rounded-full bg-warning-500" />
                              Reauth required
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-success-600 dark:text-success-400">
                              <span className="size-2 rounded-full bg-success-500" />
                              <span className="text-foreground">{gmail.email}</span>
                            </span>
                          )
                        ) : (
                          <span className="text-muted-foreground">Not connected</span>
                        )}
                      </TableCell>
                    )}
                    <TableCell className="text-muted-foreground text-sm">
                      {new Date(m.created_at).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        {canRemove(m) && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 text-destructive hover:text-destructive"
                            onClick={() => setRemoveTarget(m)}
                          >
                            Remove
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      {invitations.length > 0 && canManage && (
        <div>
          <h4 className="text-sm font-medium mb-2">Pending invitations</h4>
          <ul className="space-y-2 rounded-lg border p-3">
            {invitations.map((inv) => (
              <li key={inv.id} className="flex items-center justify-between gap-2 text-sm">
                <span>
                  {inv.email} <span className="text-muted-foreground">({inv.role})</span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-destructive hover:text-destructive"
                  onClick={() => handleRevoke(inv.id)}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      </CardContent>
    </Card>

    <AlertDialog
      open={removeTarget !== null}
      onOpenChange={(open) => {
        if (!open && !removing) setRemoveTarget(null)
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {removeTarget?.name ?? "member"}?</AlertDialogTitle>
          <AlertDialogDescription>
            {removeTarget?.email ? <><strong>{removeTarget.email}</strong> will </> : "They will "}
            lose access to this organization right away. Donors assigned to them become
            unassigned, API keys they created are revoked, and their Gmail connection is removed
            from Vantage. If they don&apos;t belong to another organization, their login is deleted
            too. Their past activity, notes and gifts stay. You can invite them again later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={removing} onClick={handleRemove}>
            {removing ? "Removing…" : "Remove member"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </div>
  )
}
