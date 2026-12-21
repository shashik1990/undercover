import { useState } from "react";
import { type Claim, listHandlers, signOff } from "./api";
import { money } from "./format";
import { Notice, Panel } from "./ui";
import { useData } from "./useData";

export function SignOffPanel({
  claim,
  onSignedOff,
}: Readonly<{ claim: Claim; onSignedOff: () => void }>) {
  const { data: handlers, failed } = useData(listHandlers, "", false);
  const [handlerId, setHandlerId] = useState("");
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState(false);
  if (!handlers) return <Notice failed={failed} />;

  const submit = async () => {
    setSending(true);
    setRefused(false);
    try {
      await signOff(claim.claim_id, handlerId);
      onSignedOff();
    } catch {
      setRefused(true);
      setSending(false);
    }
  };

  return (
    <Panel title="Sign-off">
      <p>
        This payout is over the amount the agent can pay on its own. Signing off
        releases the payment.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label>
          Handler
          <select
            value={handlerId}
            onChange={(event) => {
              setHandlerId(event.target.value);
            }}
          >
            <option value="">Choose your name</option>
            {handlers.map((handler) => (
              <option key={handler.handler_id} value={handler.handler_id}>
                {handler.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={!handlerId || sending}>
          Sign off and pay {money(claim.decision?.payout ?? 0)}
        </button>
      </form>
      {refused && (
        <p role="alert">The sign-off didn&apos;t go through. Try again.</p>
      )}
    </Panel>
  );
}
