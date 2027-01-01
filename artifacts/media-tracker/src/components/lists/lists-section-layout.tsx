interface ListsSectionLayoutProps {
  children: React.ReactNode;
  /** Optional row (status pills, create CTA, back link, etc.) */
  contextTabs?: React.ReactNode;
}

export function ListsSectionLayout({
  children,
  contextTabs,
}: ListsSectionLayoutProps) {
  return (
    <div className="space-y-6">
      {contextTabs ? (
        <div className="flex flex-wrap items-center gap-3">{contextTabs}</div>
      ) : null}
      {children}
    </div>
  );
}
