import { cn } from "@/lib/utils";

interface StatusFilterPillsProps<T extends string> {
  options: { value: T; label: string }[];
  selected: T[];
  onChange: (statuses: T[]) => void;
  className?: string;
  label?: string;
}

export function StatusFilterPills<T extends string>({
  options,
  selected,
  onChange,
  className,
  label = "Status",
}: StatusFilterPillsProps<T>) {
  const toggle = (value: T) => {
    if (selected.includes(value)) {
      onChange(selected.filter((status) => status !== value));
      return;
    }
    onChange([...selected, value]);
  };

  return (
    <div aria-label={label} role="group" className={cn("flex flex-wrap items-center gap-2", className)}>
      {options.map((option) => {
        const active = selected.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => toggle(option.value)}
            className={cn(
              "rounded-full border px-4 py-2 text-sm transition-all",
              active
                ? "border-primary bg-primary/15 font-medium text-foreground"
                : "border-border/60 bg-muted/40 text-muted-foreground hover:bg-muted/70 hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
