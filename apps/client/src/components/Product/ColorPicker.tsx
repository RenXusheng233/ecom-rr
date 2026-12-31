import { useId } from 'react'

type Props = {
  compact?: boolean
  productName: string
  colors: string[]
  selectedColor: string
  onChange: (color: string) => void
}

export default function ColorPicker({
  compact = false,
  productName,
  colors,
  selectedColor,
  onChange,
}: Props) {
  const group = useId()

  return (
    <fieldset className="min-w-0">
      <legend
        className={`mb-1 text-sm font-medium ${compact ? '' : 'lg:text-base'}`}
      >
        Color<span className="sr-only"> for {productName}</span>
        <span
          aria-hidden="true"
          className="ml-2 font-normal capitalize text-gray-600"
        >
          {selectedColor}
        </span>
      </legend>
      <div className="flex flex-wrap gap-1">
        {colors.map((color) => (
          <label
            key={color}
            className={`grid size-11 cursor-pointer place-items-center lg:w-9 ${compact ? 'lg:h-8' : 'lg:h-9'}`}
          >
            <input
              className="peer sr-only"
              type="radio"
              name={group}
              value={color}
              aria-label={color}
              checked={color === selectedColor}
              onChange={() => onChange(color)}
            />
            <span
              className={`size-7 rounded-full border border-black/20 peer-checked:ring-2 peer-checked:ring-gray-900 peer-checked:ring-offset-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-6 peer-focus-visible:outline-blue-700 ${compact ? 'lg:size-5' : 'lg:size-5.5'}`}
              style={{ backgroundColor: color }}
            />
          </label>
        ))}
      </div>
    </fieldset>
  )
}
