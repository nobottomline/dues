import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"

export type Choice<T extends string> = { value: T; label: string; hint: string }

/**
 * One of a few choices that each need a short line of explanation, such as
 * a role, a token's access or what a budget counts. The field shows the
 * chosen label; the open list explains every choice side by side. The hint
 * is not repeated under the field: it would double the text and make the
 * form's height depend on which choice, and which language, is shown.
 */
export function ChoiceSelect<T extends string>({
  id,
  value,
  onChange,
  choices,
  disabled,
  describedBy,
  className,
}: {
  /** Pair it with a FieldLabel's htmlFor. */
  id: string
  value: T
  onChange: (value: T) => void
  choices: Choice<T>[]
  disabled?: boolean
  /** A note of the form's own about the field, such as why it is locked. */
  describedBy?: string
  /** For the field itself, such as a taller one in a form of tall fields. */
  className?: string
}) {
  return (
    <Select
      value={value}
      onValueChange={(next) => next != null && onChange(next as T)}
      items={choices.map((c) => ({ value: c.value, label: c.label }))}
      disabled={disabled}
    >
      <SelectTrigger
        id={id}
        aria-describedby={describedBy}
        className={cn("w-full", className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="w-(--anchor-width) max-w-(--available-width) min-w-0">
        {choices.map((c) => (
          <SelectItem
            key={c.value}
            value={c.value}
            label={c.label}
            description={c.hint}
          >
            {c.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
