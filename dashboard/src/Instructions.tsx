import { getInstructions } from "./api";
import { Notice } from "./ui";
import { useData } from "./useData";

export function Instructions() {
  const { data: instructions, failed } = useData(getInstructions, "", false);
  if (!instructions) return <Notice failed={failed} />;
  return (
    <>
      <h1>Agent instructions</h1>
      <p>What the UnderCover Agent is told to do on every claim. Read only.</p>
      <section className="panel instructions" aria-label="Instructions">
        <pre>{instructions.text}</pre>
      </section>
    </>
  );
}
