import React, { useId } from 'react'

export type UploadFeedback = { name?: string; error?: string }

type Props = {
  color: string
  hasImage: boolean
  uploading: boolean
  disabled: boolean
  feedback?: UploadFeedback
  onUpload: (file: File) => void
}

export default function ProductImageField({
  color,
  hasImage,
  uploading,
  disabled,
  feedback,
  onUpload,
}: Props) {
  const statusId = useId()
  const { name, error } = feedback ?? {}

  return (
    <div className="grid min-w-0 grid-cols-[1fr_auto] items-center gap-2 py-3">
      <span className="flex items-center gap-2 text-sm font-medium capitalize">
        <span
          className="size-3 rounded-full border"
          style={{ backgroundColor: color }}
        />
        {color}
      </span>
      <label className="cursor-pointer rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted focus-within:ring-2 focus-within:ring-ring has-disabled:cursor-not-allowed has-disabled:opacity-50">
        <input
          className="sr-only"
          type="file"
          accept="image/*"
          aria-label={`Image for ${color}`}
          aria-describedby={statusId}
          disabled={disabled || uploading}
          onChange={(event) => {
            const file = event.target.files?.[0]
            // A retry can use the same file.
            event.target.value = ''
            if (file) onUpload(file)
          }}
        />
        {hasImage ? 'Replace image' : 'Choose image'}
      </label>
      <div
        id={statusId}
        role="status"
        aria-atomic="true"
        className="col-span-2 text-sm text-muted-foreground wrap-anywhere"
      >
        {uploading ? (
          'Uploading…'
        ) : error ? (
          <>
            <p className="text-destructive">{error}</p>
            {hasImage &&
              (name ? (
                <>
                  Keeping <bdi>{name}</bdi>
                </>
              ) : (
                'Current image kept.'
              ))}
          </>
        ) : name ? (
          <>
            <span className="text-green-700 dark:text-green-400">Uploaded</span>
            {' · '}
            <bdi>{name}</bdi>
          </>
        ) : hasImage ? (
          'Current image'
        ) : (
          'Required'
        )}
      </div>
    </div>
  )
}
