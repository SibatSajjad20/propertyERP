import type { StepIssue } from "../buyer-validation";

export function StepIssueList({
  issues,
  id = "form-step-issues",
}: {
  issues: StepIssue[];
  id?: string;
}) {
  if (issues.length === 0) return null;
  return (
    <div
      id={id}
      role="alert"
      className="rounded-[12px] border border-bad/30 bg-bad-soft px-4 py-3"
    >
      <p className="text-[13px] font-semibold text-bad">Fix these before continuing</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] text-ink">
        {issues.map((item) => (
          <li key={`${item.key}-${item.message}`}>{item.message}</li>
        ))}
      </ul>
    </div>
  );
}
