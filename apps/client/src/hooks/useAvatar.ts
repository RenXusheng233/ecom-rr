'use client'

import { useSyncExternalStore } from 'react'

export const avatarChoices = [
  { id: 'cat', label: 'Cat in a hoodie' },
  { id: 'bear', label: 'Bear in a cap' },
  { id: 'rabbit', label: 'Rabbit in a scarf' },
  { id: 'dog', label: 'Dog in sunglasses' },
  { id: 'panda', label: 'Panda in stripes' },
] as const

type Avatar = (typeof avatarChoices)[number]['id']
const defaultAvatar = avatarChoices[0].id
const changed = 'trendrr:avatar-changed'

export function resolveAvatar(value: string | null) {
  return avatarChoices.find(({ id }) => id === value)?.id ?? defaultAvatar
}

function subscribe(refresh: () => void) {
  // The storage event only reaches other tabs.
  window.addEventListener('storage', refresh)
  window.addEventListener(changed, refresh)
  return () => {
    window.removeEventListener('storage', refresh)
    window.removeEventListener(changed, refresh)
  }
}

export function useAvatar(accountId: string) {
  const key = `trendrr:avatar:${accountId}`
  const avatar = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return resolveAvatar(window.localStorage.getItem(key))
      } catch {
        return defaultAvatar
      }
    },
    () => defaultAvatar,
  )

  function saveAvatar(id: Avatar) {
    try {
      window.localStorage.setItem(key, id)
    } catch {
      return false
    }
    window.dispatchEvent(new Event(changed))
    return true
  }

  return { avatar, saveAvatar }
}
