import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ImagePlus, Trash2 } from "lucide-react"
import { useRef, useState } from "react"
import { api, ApiError, newIdempotencyKey } from "@/lib/client/api"
import { useSession } from "@/lib/client/session"
import type { OwnProfile, StagedAssetDto } from "@/lib/client/types"
import { Avatar, Button, Dialog, ErrorNotice, fieldErrors, Notice, TextArea, TextField } from "./ui"

// Profile editing with optimistic concurrency (expectedUpdatedAt, D-20) and
// an avatar staged through the upload endpoint.
export function ProfileForm({ profile, onClose }: { profile: OwnProfile; onClose: () => void }) {
    const queryClient = useQueryClient()
    const { refresh } = useSession()
    const [username, setUsername] = useState(profile.username)
    const [displayName, setDisplayName] = useState(profile.displayName)
    const [bio, setBio] = useState(profile.bio)
    const [avatar, setAvatar] = useState<{ id: string | null; preview: string | null }>({ id: profile.avatar?.id ?? null, preview: profile.avatar?.smallUrl ?? null })
    const fileInput = useRef<HTMLInputElement>(null)
    const upload = useMutation({
        mutationFn: (file: File) => {
            const form = new FormData()
            form.append("purpose", "AVATAR")
            form.append("file", file)
            return api.upload<StagedAssetDto>("/api/uploads", form, newIdempotencyKey())
        },
        onSuccess: staged => setAvatar({ id: staged.id, preview: staged.smallUrl })
    })
    const save = useMutation({
        mutationFn: () => {
            const body: Record<string, unknown> = { expectedUpdatedAt: profile.updatedAt }
            if (username !== profile.username) body.username = username.trim().toLowerCase()
            if (displayName !== profile.displayName) body.displayName = displayName
            if (bio !== profile.bio) body.bio = bio
            if (avatar.id !== (profile.avatar?.id ?? null)) body.avatarAssetId = avatar.id
            return api.put<OwnProfile>(`/api/users/${profile.id}`, body)
        },
        onSuccess: updated => {
            queryClient.setQueryData(["profile", profile.id], updated)
            void queryClient.invalidateQueries({ queryKey: ["posts"] })
            void refresh()
            onClose()
        }
    })
    const errors = fieldErrors(save.error)
    const stale = save.error instanceof ApiError && save.error.code === "STALE_VERSION"
    const changed = username !== profile.username || displayName !== profile.displayName || bio !== profile.bio || avatar.id !== (profile.avatar?.id ?? null)
    return (
        <Dialog title="Edit profile" onClose={onClose} actions={(
            <>
                <Button kind="secondary" onClick={onClose}>Cancel</Button>
                <Button pending={save.isPending} disabled={!changed || !displayName.trim()} onClick={() => save.mutate()}>Save</Button>
            </>
        )}>
            <div className="row">
                <Avatar name={displayName || username} src={avatar.preview} size="large" self />
                <div className="stack-tight">
                    <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="visually-hidden" id="avatar-file" tabIndex={-1} aria-label="Photo file"
                        onChange={event => { const file = event.target.files?.[0]; if (file) upload.mutate(file); event.target.value = "" }} />
                    <Button kind="secondary" className="small-button" pending={upload.isPending} onClick={() => fileInput.current?.click()}><ImagePlus aria-hidden />Change photo</Button>
                    {avatar.id && <Button kind="ghost" className="small-button" onClick={() => setAvatar({ id: null, preview: null })}><Trash2 aria-hidden />Remove photo</Button>}
                </div>
            </div>
            <ErrorNotice error={upload.error} />
            <TextField label="Handle" name="username" value={username} onChange={setUsername} maxLength={30} error={errors.username}
                hint="Changing your handle changes the address others use to mention you." />
            <TextField label="Display name" name="displayName" value={displayName} onChange={setDisplayName} maxLength={60} error={errors.displayName} required />
            <TextArea label="Bio" name="bio" value={bio} onChange={setBio} max={200} error={errors.bio} />
            {stale ? <Notice kind="warning" title="Your profile changed in another tab.">Close this form and open it again to edit the latest version.</Notice> : <ErrorNotice error={save.error} />}
        </Dialog>
    )
}
