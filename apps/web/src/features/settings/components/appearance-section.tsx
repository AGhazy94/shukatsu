import { Section } from "@/components/layouts/page";
import { Choice } from "@/components/ui/choice";
import { setTheme, type Theme, useTheme } from "@/lib/theme";

const THEMES: { value: Theme; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function AppearanceSection() {
  const theme = useTheme();
  return (
    <Section title="Appearance">
      <fieldset>
        <legend className="sr-only">Theme</legend>
        <div className="flex flex-wrap gap-x-7">
          {THEMES.map(({ value, label }) => (
            <Choice
              key={value}
              name="theme"
              value={value}
              checked={theme === value}
              onChange={() => setTheme(value)}
              label={label}
            />
          ))}
        </div>
      </fieldset>
    </Section>
  );
}
