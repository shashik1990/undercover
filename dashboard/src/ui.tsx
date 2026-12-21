import type { ReactNode } from "react";
import type { Outcome, Status } from "./api";
import { OUTCOME_LABELS, STATUS_LABELS, money } from "./format";

export function Panel({
  title,
  children,
}: Readonly<{
  title: string;
  children: ReactNode;
}>) {
  return (
    <section className="panel" aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function StatusChip({ status }: Readonly<{ status: Status }>) {
  return <span className={`chip ${status}`}>{STATUS_LABELS[status]}</span>;
}

export function OutcomeLabel({ outcome }: Readonly<{ outcome: Outcome }>) {
  return (
    <span className={outcome === "refer" ? "chip refer" : "outcome"}>
      {OUTCOME_LABELS[outcome]}
    </span>
  );
}

export function Money({ amount }: Readonly<{ amount: number }>) {
  return <span className="number">{money(amount)}</span>;
}

export function Facts({ facts }: Readonly<{ facts: [string, ReactNode][] }>) {
  return (
    <dl>
      {facts.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Notice({ failed }: Readonly<{ failed: boolean }>) {
  return (
    <p className="notice" role="status">
      {failed ? "This can't be loaded right now." : "Loading"}
    </p>
  );
}
