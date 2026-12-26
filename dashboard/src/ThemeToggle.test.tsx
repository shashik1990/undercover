import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ThemeToggle } from "./ThemeToggle";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("switches the theme and remembers the choice", () => {
  const { unmount } = render(<ThemeToggle />);
  const { style } = document.documentElement;
  expect(style.colorScheme).toBe("light");
  fireEvent.click(screen.getByLabelText("Dark mode"));
  expect(style.colorScheme).toBe("dark");

  unmount();
  render(<ThemeToggle />);
  expect(screen.getByRole("checkbox", { checked: true })).toBeDefined();
});
