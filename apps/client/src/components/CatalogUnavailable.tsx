'use client'

export default function CatalogUnavailable() {
  return (
    <div className="py-12 text-center">
      <p role="alert">We couldn’t load the latest product information.</p>
      <button
        type="button"
        className="mt-4 cursor-pointer underline underline-offset-4"
        onClick={() => window.location.reload()}
      >
        Try again
      </button>
    </div>
  )
}
