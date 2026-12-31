import { Check } from 'lucide-react'
import Image from 'next/image'
import React, { useState } from 'react'
import { avatarChoices, useAvatar } from '../../hooks/useAvatar'

export default function AvatarPicker({
  accountId,
  username,
}: {
  accountId: string
  username: string
}) {
  const { avatar, saveAvatar } = useAvatar(accountId)
  const [failed, setFailed] = useState(false)

  return (
    <section
      aria-label="Profile"
      className="min-w-0 rounded-2xl bg-slate-50 px-3 py-6 text-center md:py-9"
    >
      <Image
        src={`/avatars/${avatar}.svg`}
        alt=""
        width={112}
        height={112}
        className="mx-auto size-20 rounded-full md:size-28"
      />
      <h2 className="mt-3 text-xl font-semibold wrap-anywhere">{username}</h2>
      <fieldset className="mt-6 min-w-0" aria-describedby="avatar-storage">
        <legend className="mx-auto text-sm font-medium">
          Choose your avatar
        </legend>
        <div className="mx-auto mt-3 flex max-w-72 flex-wrap justify-center gap-2 sm:gap-3">
          {avatarChoices.map(({ id, label }) => (
            <label key={id} className="relative cursor-pointer" title={label}>
              <input
                type="radio"
                name="avatar"
                value={id}
                checked={id === avatar}
                onChange={() => setFailed(!saveAvatar(id))}
                className="peer sr-only"
              />
              <span className="sr-only">{label}</span>
              <Image
                src={`/avatars/${id}.svg`}
                alt=""
                width={44}
                height={44}
                className="rounded-full ring-offset-2 peer-checked:ring-2 peer-checked:ring-slate-900 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-blue-600 hover:ring-1"
              />
              {avatar === id && (
                <Check
                  aria-hidden="true"
                  strokeWidth={3}
                  className="absolute -right-1 -bottom-1 size-4 rounded-full bg-slate-900 p-0.5 text-white"
                />
              )}
            </label>
          ))}
        </div>
        {failed ? (
          <p
            id="avatar-storage"
            role="alert"
            className="mt-4 text-sm text-red-700"
          >
            Couldn’t save your avatar. Check your browser’s storage settings.
          </p>
        ) : (
          <p id="avatar-storage" className="mt-4 text-sm text-slate-600">
            Saved in this browser only.
          </p>
        )}
      </fieldset>
    </section>
  )
}
