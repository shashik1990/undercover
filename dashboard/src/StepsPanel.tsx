import { type Step, listSteps } from "./api";
import { money, time } from "./format";
import { Notice, Panel } from "./ui";
import { useData } from "./useData";

const ACTIONS: Record<string, string> = {
  get_claim: "Read the claim",
  get_policy: "Read the policy",
  get_claim_history: "Read the claim history",
  get_policy_wording: "Read the policy wording",
  record_decision: "Record the decision",
  pay_claim: "Asked to pay",
};

/** Pairs each tool call with its result, since calls can finish in any order. */
function withResults(steps: Step[]) {
  const results = steps.filter((step) => step.kind === "tool_result");
  return steps
    .filter((step) => step.kind !== "tool_result")
    .map((step) => {
      const index =
        step.kind === "tool_call"
          ? results.findIndex((result) => result.name === step.name)
          : -1;
      const result = index < 0 ? undefined : results.splice(index, 1)[0];
      return { step, result };
    });
}

function action({ name, content }: Step) {
  const text = ACTIONS[name] ?? name;
  if (name !== "pay_claim") return text;
  const { amount } = JSON.parse(content) as { amount: number };
  return `${text} ${money(amount)}`;
}

function Result({ result }: Readonly<{ result: Step | undefined }>) {
  if (!result) return <p>Working</p>;
  const isRecord = result.name.startsWith("get_");
  if (!isRecord) return <p>{result.content}</p>;
  return (
    <details>
      <summary>What it read</summary>
      <pre>{result.content}</pre>
    </details>
  );
}

export function StepsPanel({ claimId }: Readonly<{ claimId: string }>) {
  const { data: steps, failed } = useData(listSteps, claimId, true);
  if (!steps) return <Notice failed={failed} />;
  return (
    <Panel title="What the agent did">
      {steps.length === 0 && <p>The agent is getting started.</p>}
      <ol className="steps">
        {withResults(steps).map(({ step, result }) => (
          <li key={step.step_id}>
            <time className="code" dateTime={step.created_at}>
              {time(step.created_at)}
            </time>
            <div>
              {step.kind === "message" ? (
                <p>{step.content}</p>
              ) : (
                <>
                  <strong>{action(step)}</strong>
                  <Result result={result} />
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
