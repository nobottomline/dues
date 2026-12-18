import { USERNAME } from "@shared/people"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useI18n } from "@/i18n"

/** A sign-in name: lowercase letters, digits, dots, dashes, underscores. */
export function UsernameField({
  value,
  onChange,
  required = false,
}: {
  value: string
  onChange: (value: string) => void
  required?: boolean
}) {
  const { t } = useI18n()
  const valid = !value || USERNAME.test(value.toLowerCase())
  return (
    <Field data-invalid={!valid}>
      <FieldLabel htmlFor="username">{t("auth.username")}</FieldLabel>
      <Input
        id="username"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\s/g, ""))}
        required={required}
        maxLength={30}
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder={required ? "" : "owner"}
        className="h-10 font-mono"
      />
      <FieldDescription>{t("auth.usernameHint")}</FieldDescription>
    </Field>
  )
}
