import { useLayoutEffect, useState } from "react";

function startsDark() {
  const saved = localStorage.getItem("theme");
  return saved
    ? saved === "dark"
    : window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function ThemeToggle() {
  const [dark, setDark] = useState(startsDark);

  useLayoutEffect(() => {
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  }, [dark]);

  return (
    <label className="theme">
      <input
        type="checkbox"
        checked={dark}
        onChange={(event) => {
          setDark(event.target.checked);
          localStorage.setItem(
            "theme",
            event.target.checked ? "dark" : "light",
          );
        }}
      />
      Dark mode
    </label>
  );
}
