import { useSyncExternalStore } from "react";
import { ClaimPage } from "./ClaimPage";
import { Instructions } from "./Instructions";
import { Queue } from "./Queue";
import { ThemeToggle } from "./ThemeToggle";

function onHashChange(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => {
    window.removeEventListener("hashchange", notify);
  };
}

function Page({ hash }: Readonly<{ hash: string }>) {
  if (hash.startsWith("#/claims/")) {
    const claimId = hash.slice("#/claims/".length);
    return <ClaimPage key={claimId} claimId={claimId} />;
  }
  return hash === "#/instructions" ? <Instructions /> : <Queue />;
}

export function App() {
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash);
  return (
    <>
      <nav>
        <a className="brand" href="#/">
          UnderCover
        </a>
        <a href="#/">Queue</a>
        <a href="#/instructions">Agent instructions</a>
        <ThemeToggle />
      </nav>
      <main>
        <Page hash={hash} />
      </main>
    </>
  );
}
