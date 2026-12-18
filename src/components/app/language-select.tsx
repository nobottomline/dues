import { isLocale, LANGUAGES, LANGUAGE_IDS, type Locale } from "@shared/locales"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export function LanguageName({ locale }: { locale: Locale }) {
  return (
    <span lang={locale} dir={LANGUAGES[locale].dir}>
      {LANGUAGES[locale].label}
    </span>
  )
}

export function LanguageSelect({
  value,
  onChange,
  label,
  disabled,
  className,
}: {
  value: Locale
  onChange: (locale: Locale) => void
  label: string
  disabled?: boolean
  className?: string
}) {
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (isLocale(next)) onChange(next)
      }}
    >
      <SelectTrigger className={className} aria-label={label}>
        <SelectValue>
          <LanguageName locale={value} />
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {LANGUAGE_IDS.map((locale) => (
          <SelectItem key={locale} value={locale}>
            <LanguageName locale={locale} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
