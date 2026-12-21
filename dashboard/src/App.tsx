import { useSyncExternalStore } from "react";
import { ClaimPage } from "./ClaimPage";
import { Queue } from "./Queue";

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
  return <Queue />;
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
      </nav>
      <main>
        <Page hash={hash} />
      </main>
    </>
  );
}
